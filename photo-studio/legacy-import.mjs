import { sanitizeJpeg } from './jpeg.mjs';

export const LEGACY_JOB = 'legacy-gallery-v1';
export const LEGACY_PREFIX = '/_photo-import';
export const LEGACY_FILES = Object.freeze({
  '1.webp': '1e9d442dc18de049db98ed5085851473b0d291b6bc3911de82c69c7a7fd38cf0',
  '2.webp': '878b2996a9ffcccb224fff2f5aed281eb81b8be55fcb80aea9f3a652ac6dc024',
  '3.webp': 'af3c350d8d4699f0d8bc8383d665764b9a2f4c157447c6c13327ed24a488706b',
  '4.webp': 'eb0c5a530063e555ac8495643e5e5fe8a70b9039f6a973e3d59f3a25c000ad23',
  '5.webp': 'b6b713badd98482d62354ea0f9c4b22e0bb08223e5ed2d3ecfcae49c3646fb69',
  '6.webp': 'd3de2093ae8be916bac3027e47648d6b5a4f2fc3338c86896e0df0084a48c88a',
  '7.webp': 'fed3e609d436090e510a05f65cbadb8c097f97d052f3f4ed1b131d67df314b41',
  '8.webp': '3265fc4f0003bce345e9ac8f37c4a952c265241a0f4ad80f5dd6f8e1738bfc62',
  '9.webp': 'c836a464618ea22b095916155734324131de2f5b11059ea026b1c1fa906131ce',
  '10.webp': '8cefdd978600701e12e7d0a519f115bd227e1fb264805e03ccf957319287c80d',
  '11.webp': 'd89094eb1571e1ddd53160e2ac8e43d7fd4868fe182e1cc7b75d392f06e1d0e3',
  '12.webp': '71fc6aec217ab42d36556a424094392d574749767492615279dafaa309a26143',
  '13.webp': '40147cea1ce0b8fb69973df327d866335b587046e927075f5f53364c0fb666df',
  '15.webp': 'd8741f97bc0f9a7be69bb87c80d697a0896d29fd83d83dba1258416f8a954196',
  '16.webp': 'f73ed528ac24ae9ee54a46f4e5f4f64ec08abe4896e8062776235ad4593f4e76',
  '17.webp': '1765aac21a26c25d78ec7c805f3ede5cb807d8fc80b526304777020c7a713011'
});
const approvedNames = Object.keys(LEGACY_FILES);
const MAX_LIBRARY = 2500;
const FILES_PER_TICK = 4;
const HASH = /^[0-9a-f]{64}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
// The original site gallery commit is September 2, 2026. This is an ordering value,
// not necessarily the date a photo was taken. Earlier numbers keep their editorial order.
export const legacyDate = index => new Date(Date.parse('2026-09-02T20:05:57.000Z') - index * 1000).toISOString();
const sourceKey = name => LEGACY_JOB + '/' + name;
const rootAssetUrl = 'https://photo-import.internal' + LEGACY_PREFIX + '/';
const toHex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
const sha256 = async value => toHex(await crypto.subtle.digest('SHA-256', value));

// Deterministic UUIDv8 from the versioned source key, separate from normal upload UUIDs.
export function legacyId(digest) {
  return digest.slice(0,8)+'-'+digest.slice(8,12)+'-8'+digest.slice(13,16)+'-8'+digest.slice(17,20)+'-'+digest.slice(20,32);
}

async function asset(env, path, maxBytes) {
  const response = await env.ASSETS.fetch(new Request(rootAssetUrl + path));
  if (!response.ok || !response.body) throw new Error('Legacy import asset is missing');
  const reader = response.body.getReader();
  const pieces = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      void reader.cancel().catch(() => {});
      throw new Error('Legacy import asset is oversized');
    }
    pieces.push(value);
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const bytes of pieces) { output.set(bytes, offset); offset += bytes.byteLength; }
  return output;
}

async function manifest(env) {
  const response = JSON.parse(new TextDecoder().decode(await asset(env, 'manifest.json', 12 * 1024)));
  if (response?.version !== LEGACY_JOB || !Array.isArray(response.photos) || response.photos.length !== approvedNames.length) {
    throw new Error('Legacy import manifest version or count is invalid');
  }
  for (const [index, item] of response.photos.entries()) {
    const name = approvedNames[index];
    if (item.file !== name || item.sourceHash !== LEGACY_FILES[name] || !UUID.test(item.id)
        || !HASH.test(item.smallHash) || !HASH.test(item.largeHash)
        || item.id !== legacyId(await sha256(new TextEncoder().encode(sourceKey(name))))
        || typeof item.alt !== 'string' || item.alt.length === 0 || item.alt.length > 160
        || /[\u0000-\u001f\u007f]/.test(item.alt)) throw new Error('Legacy import manifest entries are invalid');
  }
  return response.photos;
}

async function importOne(env, item, index, current) {
  const db = env.PHOTO_DB;
  const bucket = env.PHOTO_BUCKET;
  const source = sourceKey(item.file);
  let prior = await db.prepare('SELECT state,photo_id FROM studio_photo_import_ledger WHERE source_key=?').bind(source).first();
  if (prior?.state === 'complete') return true;
  if (!prior) {
    // Match an existing upload without changing its hide, feature, or deletion state.
    const existing = await db.prepare(`SELECT id,state FROM studio_photos WHERE image_hash=? OR source_hash=?
      ORDER BY state='pending' ASC LIMIT 1`).bind(item.largeHash, item.sourceHash).first();
    if (existing && existing.id !== item.id) {
      if (existing.state === 'pending') return false; // ordinary upload still verifying R2 writes
      await db.prepare(`INSERT INTO studio_photo_import_ledger (source_key,photo_id,state,updated_at,completed_at)
        VALUES (?,?,'complete',?,?) ON CONFLICT DO NOTHING`).bind(source, existing.id, current, current).run();
      return true;
    }
  }
  // Verify the bytes before reserving. The uploaded versions are exactly the sanitized JPEGs.
  const [small, large] = await Promise.all([
    asset(env, `${item.file}/small.jpg`, 256 * 1024).then(bytes => sanitizeJpeg(bytes, {maxEdge:480,maxBytes:256*1024})),
    asset(env, `${item.file}/large.jpg`, 1024 * 1024).then(bytes => sanitizeJpeg(bytes, {maxEdge:1440,maxBytes:1024*1024}))
  ]);
  const [smallHash, largeHash] = await Promise.all([sha256(small.bytes), sha256(large.bytes)]);
  if (smallHash !== item.smallHash || largeHash !== item.largeHash) throw new Error('Legacy image content changed');
  if (!prior) {
    await db.batch([
      db.prepare(`INSERT INTO studio_photos (id,state,category,alt_text,featured,width,height,image_hash,source_hash,created_at,updated_at,uploaded_by)
        SELECT ?,'pending','other',?,0,?,?,?,?,?,?,'approved-legacy-gallery' WHERE (SELECT count(*) FROM studio_photos)<?
        ON CONFLICT DO NOTHING`)
        .bind(item.id, item.alt, large.width, large.height, item.largeHash, item.sourceHash, legacyDate(index), current, MAX_LIBRARY),
      db.prepare(`INSERT INTO studio_photo_import_ledger (source_key,photo_id,state,updated_at)
        SELECT ?,?,'pending',? WHERE EXISTS (SELECT 1 FROM studio_photos WHERE id=? AND state='pending' AND image_hash=? AND source_hash=?)
        ON CONFLICT DO NOTHING`).bind(source, item.id, current, item.id, item.largeHash, item.sourceHash)
    ]);
    prior = await db.prepare('SELECT state,photo_id FROM studio_photo_import_ledger WHERE source_key=?').bind(source).first();
    if (!prior) return false; // capacity reached or an ordinary upload won a concurrent race
    if (prior.state === 'complete') return true;
  }
  if (prior.photo_id !== item.id) throw new Error('Legacy source reservation is invalid');
  const photo = await db.prepare("SELECT state FROM studio_photos WHERE id=? AND image_hash=? AND source_hash=?")
    .bind(item.id, item.largeHash, item.sourceHash).first();
  if (!photo) throw new Error('Legacy source reservation photo is missing');
  if (photo.state !== 'pending') throw new Error('Legacy source reservation is in an unexpected state');
  const opts = { httpMetadata: { contentType: 'image/jpeg' } };
  const writes = await Promise.allSettled([
    bucket.put(`photos/${item.id}/small.jpg`, small.bytes, opts),
    bucket.put(`photos/${item.id}/large.jpg`, large.bytes, opts)
  ]);
  if (writes.some(write => write.status === 'rejected')) throw new Error('Legacy image storage write failed');
  await db.batch([
    db.prepare("UPDATE studio_photos SET state='published',updated_at=? WHERE id=? AND state='pending'").bind(current, item.id),
    db.prepare(`UPDATE studio_photo_import_ledger SET state='complete',updated_at=?,completed_at=?
      WHERE source_key=? AND photo_id=? AND state='pending' AND EXISTS (SELECT 1 FROM studio_photos WHERE id=? AND state='published')`)
      .bind(current, current, source, item.id, item.id)
  ]);
  return true;
}

export async function runLegacyImport(env) {
  if (env.PHOTO_ENABLED !== 'true' || env.PHOTO_LEGACY_IMPORT !== 'true' || !env.PHOTO_DB || !env.PHOTO_BUCKET || !env.ASSETS) return;
  const db = env.PHOTO_DB;
  const started = new Date();
  const current = started.toISOString();
  const longerThanCronExecutionLimit = new Date(started.valueOf() + 20 * 60 * 1000).toISOString();
  const owner = crypto.randomUUID();
  const lease = await db.prepare(`INSERT INTO studio_photo_import_jobs (job_id,state,owner_token,lease_until,updated_at)
    VALUES (?,'pending',?,?,?) ON CONFLICT(job_id) DO UPDATE
      SET owner_token=excluded.owner_token,lease_until=excluded.lease_until,updated_at=excluded.updated_at
      WHERE studio_photo_import_jobs.state='pending' AND studio_photo_import_jobs.lease_until<=excluded.updated_at
    RETURNING owner_token`).bind(LEGACY_JOB, owner, longerThanCronExecutionLimit, current).first();
  if (lease?.owner_token !== owner) return;
  try {
    const photos = await manifest(env);
    const ledger = await db.prepare(`SELECT source_key FROM studio_photo_import_ledger WHERE state='complete' AND source_key LIKE ?`)
      .bind(LEGACY_JOB + '/%').all();
    const complete = new Set(ledger.results.map(row => row.source_key));
    const remaining = photos.map((item, index) => ({ item, index })).filter(({item}) => !complete.has(sourceKey(item.file)));
    for (const { item, index } of remaining.slice(0, FILES_PER_TICK)) {
      if (await importOne(env, item, index, current)) complete.add(sourceKey(item.file));
    }
    if (photos.every(item => complete.has(sourceKey(item.file)))) {
      await db.prepare(`UPDATE studio_photo_import_jobs SET state='complete',updated_at=?,completed_at=?,owner_token=NULL
        WHERE job_id=? AND owner_token=?`).bind(current, current, LEGACY_JOB, owner).run();
    }
  } finally {
    // Release only our lease. A runtime termination is recovered by lease expiry.
    await db.prepare(`UPDATE studio_photo_import_jobs SET updated_at=?,lease_until=?,owner_token=NULL
      WHERE job_id=? AND owner_token=? AND state='pending'`)
      .bind(current, current, LEGACY_JOB, owner).run();
  }
}
