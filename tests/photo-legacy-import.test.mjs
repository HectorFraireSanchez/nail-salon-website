import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLegacyPhotoImport } from '../scripts/build-legacy-photo-import.mjs';
import { LEGACY_FILES, LEGACY_JOB } from '../photo-studio/legacy-import.mjs';
import worker from '../photo-studio/worker.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const prefix = '/_photo-import';
const site = 'http://localhost:8788';

async function setup() {
  const dist = await mkdtemp(join(tmpdir(), 'utopian-legacy-test-'));
  try {
    await buildLegacyPhotoImport(root, dist);
    const sqlite = new DatabaseSync(':memory:');
    for (const name of ['0001_photos.sql','0002_legacy_imports.sql']) {
      sqlite.exec(await readFile(join(root, 'photo-studio/migrations', name), 'utf8'));
    }
    const objects = new Map();
    const env = {
      PHOTO_ENABLED: 'true', PHOTO_LOCAL_PREVIEW: 'true', PHOTO_LEGACY_IMPORT: 'true', PHOTO_LEGACY_CUTOVER: 'true',
      ASSETS: {
        async fetch(request) {
          const path = new URL(request.url).pathname;
          if (!path.startsWith(prefix + '/')) return new Response('existing site');
          try { return new Response(await readFile(join(dist, path))); }
          catch { return new Response(null, {status:404}); }
        }
      },
      PHOTO_DB: {
        prepare(sql) { return statement(sql, []); },
        async batch(statements) {
          sqlite.exec('BEGIN');
          try {
            const results = statements.map(stmt => stmt.syncRun());
            sqlite.exec('COMMIT');
            return results;
          } catch (e) { sqlite.exec('ROLLBACK'); throw e; }
        }
      },
      PHOTO_BUCKET: {
        async put(key, value) { objects.set(key, value.slice()); },
        async get(key) { const b = objects.get(key); return b && { body:b, size:b.byteLength }; },
        async head(key) { const b = objects.get(key); return b && { size:b.byteLength }; },
        async delete(keys) { keys.forEach(key => objects.delete(key)); }
      }
    };
    function statement(sql, args) {
      function syncRun() { return { meta: sqlite.prepare(sql).run(...args) }; }
      return { bind: (...args) => statement(sql, args), syncRun,
        run: async () => syncRun(), first: async () => sqlite.prepare(sql).get(...args),
        all: async () => ({ results: sqlite.prepare(sql).all(...args) }) };
    }
    const request = (route, init) => worker.fetch(new Request(site + route, init), env);
    const tick = () => {
      let promise;
      worker.scheduled({}, env, { waitUntil: p => { promise = p; } });
      return promise;
    };
    const clean = async () => { sqlite.close(); await rm(dist, {recursive:true,force:true}); };
    return { dist, sqlite, env, objects, request, tick, clean };
  } catch(e) {
    await rm(dist, { recursive:true, force:true });
    throw e;
  }
}

test('one-time approved archive retries partial writes, prevents job overlap and never resurrects an owner deletion', async () => {
  const { sqlite, env, objects, request, tick, clean } = await setup();
  try {
    const rows = () => sqlite.prepare('SELECT * FROM studio_photo_import_ledger ORDER BY completed_at,source_key').all();
    const job = () => sqlite.prepare('SELECT * FROM studio_photo_import_jobs WHERE job_id=?').get(LEGACY_JOB);
    const publicFeed = async () => (await (await request('/api/studio-photos')).json()).photos;
    const alias = '/assets/gallery/1.webp';
    // All internal resource requests fail closed regardless of auth or rollout.
    for (const ref of [prefix, prefix + '/manifest.json', '/%5Fphoto-import/1.webp/large.jpg']) {
      assert.equal((await request(ref)).status, 404);
    }
    assert.equal((await request(alias)).status, 410);
    assert.equal((await request(alias,{ method:'POST' })).status, 405);
    env.PHOTO_LEGACY_IMPORT = 'false';
    await tick();
    assert.equal(job(), undefined);
    assert.equal(objects.size, 0);
    env.PHOTO_LEGACY_IMPORT = 'true';
    const put = env.PHOTO_BUCKET.put;
    let fail = true;
    env.PHOTO_BUCKET.put = async (key, value) => {
      if (fail && key.endsWith('large.jpg')) { fail = false; throw new Error('transient'); }
      return put(key, value);
    };
    await assert.rejects(tick(), /Legacy image storage write failed/);
    assert.equal(rows().length, 1);
    assert.equal(rows()[0].state, 'pending');
    assert.equal(objects.size, 1);
    assert.equal((await publicFeed()).length, 0);
    assert.equal((await request(alias)).status, 410);
    await Promise.all([tick(), tick()]);
    assert.equal(rows().filter(x => x.state === 'complete').length, 4);
    for (let i = 0; i < 3; i++) await tick();
    assert.equal(job().state, 'complete');
    assert.ok(job().completed_at);
    assert.equal(rows().filter(x => x.state === 'complete').length, 16);
    assert.deepEqual(rows().map(r => r.source_key.slice(LEGACY_JOB.length+1)).sort(), Object.keys(LEGACY_FILES).sort());
    assert.equal(objects.size, 32);
    assert.equal((await publicFeed()).length, 16);
    const response = await request(alias);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('cache-control'),'no-store');
    const publicPhoto = (await publicFeed())[0];
    assert.equal(publicPhoto.alt, 'Pink and lavender almond nails with a flowing accent design');
    assert.equal(publicPhoto.category,'other');
    assert.equal(publicPhoto.createdAt,'2026-09-02T20:05:57.000Z');
    assert.equal(response.headers.get('location'), publicPhoto.large);
    assert.equal((await request(publicPhoto.large)).status, 200);
    assert.equal((await request('/assets/gallery/14.webp')).status, 410);
    assert.equal((await request('/assets/gallery/../gallery/14.webp')).status, 410);
    const idPath = '/photo-studio/api/photos/' + publicPhoto.id;
    assert.equal((await request(idPath, {method:'PATCH', headers:{origin:site,'content-type':'application/json'},body:'{"status":"hidden"}'})).status, 200);
    assert.equal((await request(alias,{method:'HEAD'})).status, 410);
    assert.equal((await request(publicPhoto.large)).status, 404);
    assert.equal((await request(idPath, {method:'DELETE', headers:{origin:site}})).status, 204);
    assert.equal(rows().filter(x => x.state === 'complete').length, 16);
    await tick();
    assert.equal((await request(alias)).status, 410);
    assert.equal((await request(publicPhoto.large)).status, 404);
    assert.equal(objects.size, 30);
    assert.equal((await publicFeed()).length, 15);
    assert.equal((await request('/')).status, 200);
  } finally { await clean(); }
});

test('a legacy duplicate cannot overwrite an existing photo or unhide it', async () => {
  const { sqlite, env, objects, request, tick, clean } = await setup();
  try {
    const { photos: [first] } = await (await env.ASSETS.fetch(new Request('https://photo-import.internal/_photo-import/manifest.json'))).json();
    const id = crypto.randomUUID();
    const date = '2026-12-03T05:00:00.000Z';
    sqlite.prepare(`INSERT INTO studio_photos
      (id,state,category,alt_text,width,height,image_hash,source_hash,created_at,updated_at,uploaded_by)
      VALUES (?,'hidden','manicure','Existing private description',10,10,?,?,?,?,?)
    `).run(id, 'e'.repeat(64), first.sourceHash, date, date, 'tech@example.test');
    await tick();
    assert.equal((await request('/assets/gallery/1.webp')).status, 410);
    const mapped = sqlite.prepare("SELECT photo_id,state FROM studio_photo_import_ledger WHERE source_key=?").get(LEGACY_JOB + '/1.webp');
    assert.equal(mapped.photo_id, id);
    assert.equal(mapped.state, 'complete');
    assert.equal(objects.size, 6);
    assert.equal(sqlite.prepare('SELECT state FROM studio_photos WHERE id=?').get(id).state, 'hidden');
    assert.equal(sqlite.prepare('SELECT alt_text FROM studio_photos WHERE id=?').get(id).alt_text, 'Existing private description');
  } finally { await clean(); }
});
