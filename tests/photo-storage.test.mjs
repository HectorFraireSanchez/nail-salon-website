import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../photo-studio/worker.mjs';
import { sanitizeJpeg } from '../photo-studio/jpeg.mjs';
import { verifiedUploader } from '../photo-studio/access.mjs';
import { baseline, progressive } from './photo-test-fixtures.mjs';

const migration = readFileSync(new URL('../photo-studio/migrations/0001_photos.sql', import.meta.url), 'utf8');
const PRIVATE = '/photo-studio';
const COLLECTION = PRIVATE + '/api/photos';
const base = 'http://localhost:8787';

function dependencies() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  const objects = new Map();
  const env = {
    PHOTO_ENABLED: 'true', PHOTO_LOCAL_PREVIEW: 'true',
    ASSETS: { fetch: () => new Response('original static route') },
    PHOTO_DB: { prepare(sql) { return { bind: (...args) => run(sql, args), ...run(sql, []) }; } },
    PHOTO_BUCKET: {
      async put(key, value) { objects.set(key, value.slice()); },
      async get(key) { const b = objects.get(key); return b && { body: b, size: b.length }; },
      async head(key) { const b = objects.get(key); return b && { size: b.length }; },
      async delete(keys) { for (const key of keys) objects.delete(key); }
    }
  };
  function run(sql, args) {
    return {
      all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
      first: async () => sqlite.prepare(sql).get(...args),
      run: async () => ({ meta: sqlite.prepare(sql).run(...args) })
    };
  }
  const request = (route, init) => worker.fetch(new Request(route.startsWith('http') ? route : base + route, init), env);
  return { env, request, objects, sqlite };
}

const image = (content) => new Blob([content], { type: 'image/jpeg' });
function form(content = baseline, { allow = true, sourceHash = 'a'.repeat(64) } = {}) {
  const form = new FormData();
  form.set('small', image(content), 'small.jpg');
  form.set('large', image(content), 'large.jpg');
  form.set('category', 'pedicure');
  form.set('alt', 'Cranberry pedicure');
  if (allow) form.set('consent', 'yes');
  if (sourceHash) form.set('sourceHash', sourceHash);
  return form;
}
const publish = (request, body = form(), origin = base) => request(COLLECTION, { method: 'POST', body, headers: { origin } });
const update = (request, id, updates) => request(COLLECTION + '/' + id, {
  method: 'PATCH', body: JSON.stringify(updates), headers: { origin: base, 'content-type': 'application/json' }
});

test('JPEG validation strips private metadata, supports progressive scans, rejects oversized or polyglot uploads', () => {
  const msg = Buffer.from('private-gps-32.7,-97.3');
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0, msg.length + 2]), msg]);
  const withMetadata = Buffer.concat([baseline.subarray(0, 2), exif, baseline.subarray(2, -2), exif, baseline.subarray(-2)]);
  const options = { maxEdge: 100, maxBytes: 1000 };
  const clean = sanitizeJpeg(baseline, options);
  const proof = sanitizeJpeg(withMetadata, options);
  assert.deepEqual(proof.bytes, clean.bytes);
  assert.equal(proof.width, 32);
  assert.equal(proof.height, 24);
  assert.equal(sanitizeJpeg(progressive, options).width, 32);
  assert.throws(() => sanitizeJpeg(baseline, { ...options, maxEdge: 20 }));
  assert.throws(() => sanitizeJpeg(Buffer.concat([baseline, Buffer.from('<svg/>')]), options));
  assert.throws(() => sanitizeJpeg(baseline.subarray(0, -2), options));
});

test('Access validates the real RSA signature, audience, issuer, expiry and email', async () => {
  const now = 1_798_000_000;
  const host = 'photo-unit-team.cloudflareaccess.com';
  const env = { ACCESS_TEAM_DOMAIN: host, ACCESS_AUD: '123' };
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'good', use: 'sig', alg: 'RS256' };
  let reads = 0;
  const fetcher = async url => { assert.equal(url, `https://${host}/cdn-cgi/access/certs`); reads++; return Response.json({ keys: [jwk] }); };
  const encode = x => Buffer.from(JSON.stringify(x)).toString('base64url');
  const signer = async (claims, alg = 'RS256') => {
    const data = encode({ alg, kid: 'good' }) + '.' + encode(claims);
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, Buffer.from(data));
    return data + '.' + Buffer.from(signature).toString('base64url');
  };
  const claims = { iss: 'https://' + host, aud: ['123'], exp: now + 60, nbf: now, email: 'Tech@example.test' };
  const identity = (jwt, options = env, url = 'https://photos.example.test/photo-studio/') =>
    verifiedUploader(new Request(url, { headers: { 'Cf-Access-Jwt-Assertion': jwt } }), options, { fetcher, now });
  assert.equal(await identity(await signer(claims)), 'tech@example.test');
  assert.equal(await identity(await signer({ ...claims, iss: 'https://wrong.example' })), null);
  assert.equal(await identity(await signer({ ...claims, aud: ['456'] })), null);
  assert.equal(await identity(await signer({ ...claims, exp: now })), null);
  assert.equal(await identity(await signer({ ...claims, nbf: now + 30 })), null);
  assert.equal(await identity(await signer({ ...claims, email: undefined })), null);
  assert.equal(await identity(await signer(claims, 'none')), null);
  const token = await signer(claims);
  const cookieIdentity = (value, extra = {}) => verifiedUploader(new Request('https://photos.example.test/photo-studio/', {
    headers: { Cookie: value, ...extra }
  }), env, { fetcher, now });
  assert.equal(await cookieIdentity('other=value; CF_Authorization=' + token), 'tech@example.test');
  assert.equal(await cookieIdentity('CF_Authorization=' + token + '; CF_Authorization=' + token), null);
  assert.equal(await cookieIdentity('CF_Authorization=' + token, { 'Cf-Access-Jwt-Assertion': 'invalid' }), null);
  assert.equal(await identity(await signer({ ...claims, aud: '123', iss: claims.iss + '/' })), 'tech@example.test');
  const pieces = token.split('.');
  assert.equal(await identity(pieces[0] + '.' + encode({ ...claims, email: 'fake@evil.test' }) + '.' + pieces[2]), null);
  assert.equal(await identity(token, { ...env, ACCESS_TEAM_DOMAIN: 'evil.test' }), null);
  assert.equal(await identity('', { PHOTO_LOCAL_PREVIEW: 'true' }), null);
  assert.equal(await identity('', { PHOTO_LOCAL_PREVIEW: 'true' }, 'http://127.0.0.1/photo-studio/'), 'local-preview');
  assert.equal(reads, 1);

  const fallbackTeam = 'photo-fallback-team.cloudflareaccess.com';
  const fallbackToken = await signer({ ...claims, iss: 'https://' + fallbackTeam });
  const fallbackFetches = [];
  const fallbackFetcher = async url => {
    fallbackFetches.push(url);
    if (new URL(url).hostname === fallbackTeam) throw new Error('Public team host unavailable during test');
    return Response.json({ keys: [jwk] });
  };
  assert.equal(await verifiedUploader(new Request('https://photos.example.test/photo-studio/', {
    headers: { 'Cf-Access-Jwt-Assertion': fallbackToken }
  }), { ACCESS_TEAM_DOMAIN: fallbackTeam, ACCESS_AUD: '123', ACCESS_CERT_FALLBACK_HOST: 'utopiannailsstudio.com' },
    { now, fetcher: fallbackFetcher }), 'tech@example.test');
  assert.deepEqual(fallbackFetches, [
    'https://' + fallbackTeam + '/cdn-cgi/access/certs',
    'https://utopiannailsstudio.com/cdn-cgi/access/certs'
  ]);
});

test('Upload lifecycle: auth, consent, upload, dedupe, feed, alt edits, hide, unhide, and permanent deletion', async () => {
  const { request, objects, sqlite } = dependencies();
  assert.equal((await request('/')).status, 200);
  assert.equal(await (await request('/')).text(), 'original static route');
  assert.equal((await request('https://production.example/photo-studio/')).status, 403);
  assert.equal((await request(PRIVATE + '/')).headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await publish(request, form(), 'https://another.example')).status, 403);
  assert.equal((await publish(request, form(baseline, { allow: false }))).status, 400);
  const first = await publish(request);
  assert.equal(first.status, 201, await first.clone().text());
  assert.match(first.headers.get('cache-control'), /no-store/);
  const { photo } = await first.json();
  assert.equal(photo.width, 32);
  assert.equal(photo.height, 24);
  assert.equal(photo.status, 'published');
  assert.equal(objects.size, 2);
  assert.match(sqlite.prepare('SELECT uploaded_by FROM studio_photos').get().uploaded_by, /local-preview/);
  assert.equal((await publish(request)).status, 409);
  assert.equal((await publish(request, form(progressive))).status, 409, 'source hash detects an alternative encoding');
  assert.equal((await publish(request, form(baseline, { sourceHash: 'b'.repeat(64) }))).status, 409, 'canonical JPEG hash detects duplicate pixels encoded identically');
  const feed = await request('/api/studio-photos');
  assert.match(feed.headers.get('cache-control'), /max-age=45/);
  const [card] = (await feed.json()).photos;
  assert.deepEqual(Object.keys(card).sort(), ['alt', 'category', 'createdAt', 'featured', 'height', 'id', 'large', 'small', 'width'].sort());
  assert.equal((await request(card.large)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await request(card.large, { method: 'HEAD' })).body, null);
  assert.equal((await update(request, photo.id, { featured: true, alt: 'French tips' })).status, 200);
  assert.equal((await update(request, photo.id, { status: 'hidden', category: 'manicure' })).status, 200);
  assert.equal((await request(card.large)).status, 404);
  assert.equal((await request(photo.thumbnail)).status, 200);
  assert.deepEqual((await (await request('/api/studio-photos')).json()).photos, []);
  assert.equal((await update(request, photo.id, { status: 'published' })).status, 200);
  assert.equal((await request(card.small)).status, 200);
  assert.equal((await request(COLLECTION + '/' + photo.id, { method: 'DELETE', headers: { origin: base } })).status, 204);
  assert.equal((await request(card.small)).status, 404);
  assert.equal((await request(photo.thumbnail)).status, 404);
  assert.equal(objects.size, 0);
  assert.deepEqual(await (await request(COLLECTION)).json(), { photos: [], nextOffset: null });
});

test('Browser-case multipart boundaries are preserved and interrupted R2 writes never publish', async () => {
  const { request, objects, env, sqlite } = dependencies();
  const boundary = '----WebKitFormBoundaryxZpREALWebKit';
  const chunks = [];
  for (const field of ['small', 'large', 'consent']) {
    chunks.push(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"`);
    if (field === 'consent') chunks.push('\r\n\r\nyes\r\n');
    else chunks.push('; filename="sample.jpg"\r\nContent-Type: image/jpeg\r\n\r\n', baseline, '\r\n');
  }
  chunks.push(`--${boundary}--\r\n`);
  const once = env.PHOTO_BUCKET.put;
  env.PHOTO_BUCKET.put = (key, value) => key.includes('large') ? Promise.reject(new Error()) : once(key, value);
  const browserMultipart = () => request(COLLECTION, {
    method: 'POST', body: new Blob(chunks), headers: { origin: base, 'Content-Type': 'multipart/form-data; boundary=' + boundary }
  });
  assert.equal((await browserMultipart()).status, 503);
  assert.equal(objects.size, 0);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM studio_photos').get().n, 0);
  env.PHOTO_BUCKET.put = once;
  assert.equal((await browserMultipart()).status, 201);
});

test('Deletion error unpublishes immediately and allows cleanup to be retried', async () => {
  const { request, objects, env } = dependencies();
  const { photo } = await (await publish(request)).json();
  const { photos: [card] } = await (await request('/api/studio-photos')).json();
  const once = env.PHOTO_BUCKET.delete;
  env.PHOTO_BUCKET.delete = () => Promise.reject(new Error());
  const remove = () => request(COLLECTION + '/' + photo.id, { method: 'DELETE', headers: { origin: base } });
  assert.equal((await remove()).status, 503);
  assert.equal((await request(card.small)).status, 404);
  assert.equal((await (await request(COLLECTION)).json()).photos[0].status, 'deleting');
  assert.equal(objects.size, 2);
  env.PHOTO_BUCKET.delete = once;
  assert.equal((await remove()).status, 204);
  assert.equal(objects.size, 0);
});

test('Library and per-uploader quotas stop storage writes with distinct responses', async () => {
  const { request, objects, sqlite } = dependencies();
  const insert = sqlite.prepare(`INSERT INTO studio_photos
    (id,state,category,width,height,image_hash,created_at,updated_at,uploaded_by)
    VALUES (?,'published','other',32,24,?,?,?,?)`);
  function seed(start, end, uploader) {
    sqlite.exec('BEGIN');
    const now = new Date().toISOString();
    for (let i = start; i < end; i++) insert.run(
      '00000000-0000-0000-0000-' + i.toString(16).padStart(12,'0'),
      i.toString(16).padStart(64,'0'), now, now, uploader
    );
    sqlite.exec('COMMIT');
  }
  seed(0, 60, 'local-preview');
  assert.equal((await publish(request)).status, 429);
  seed(60, 2500, 'another@example.test');
  assert.equal((await publish(request)).status, 507);
  assert.equal(objects.size, 0);
  const older = await (await request(COLLECTION + '?offset=2450')).json();
  assert.equal(older.photos.length, 50);
  assert.equal(older.nextOffset, null);
});
