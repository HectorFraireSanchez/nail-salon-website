import { portalHtml } from './portal.mjs';
import { sanitizeJpeg } from './jpeg.mjs';
import { previewKeyReadiness, verifiedUploader } from './access.mjs';
import { LEGACY_FILES, LEGACY_JOB, LEGACY_PREFIX, runLegacyImport } from './legacy-import.mjs';

const STUDIO = '/photo-studio';
const API = STUDIO + '/api/photos';
const PUBLIC = '/studio-photos';
const FEED = '/api/studio-photos';
const ID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const anyId = new RegExp(`^${API}/(${ID})$`);
const thumbId = new RegExp(`^${API}/(${ID})/thumbnail\\.jpg$`);
const mediaId = new RegExp(`^${PUBLIC}/(${ID})/(small|large)\\.jpg$`);
const CATEGORIES = new Set(['manicure', 'pedicure', 'builder-gel', 'dip', 'acrylic', 'nail-art', 'other']);
const ASSETS = new Set(['app.js', 'app.css', 'heic.js', 'heic-LICENSE.txt', 'icon.svg', 'manifest.webmanifest']
  .map(path => `${STUDIO}/${path}`));
const MAX_UPLOAD = 1_400_000;
const PAGE_SIZE = 100;
const LIBRARY_LIMIT = 2500;
const HOURLY_UPLOAD_LIMIT = 60;
const PUBLIC_CACHE = 'public, max-age=45, must-revalidate';
const PRIVATE_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; worker-src 'self' blob:";
const PRIVATE = {
  'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': PRIVATE_CSP,
  'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()'
};

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const err = (status, message) => { throw new RequestError(status, message); };
const json = (payload, status = 200, headers = {}) => new Response(JSON.stringify(payload), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...headers }
});
const allowed = (methods) => new Response(null, { status: 405,
  headers: { Allow: methods, 'Cache-Control': 'no-store' } });
const isRead = (req) => req.method === 'GET' || req.method === 'HEAD';
const forHead = (request, response) => request.method === 'HEAD'
  ? new Response(null, { status: response.status, headers: response.headers }) : response;
const protect = (response) => {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(PRIVATE)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
};
const assetKey = (id, variant) => `photos/${id}/${variant}.jpg`;
const utc = () => new Date().toISOString();

async function boundedBody(req, limit) {
  const declared = req.headers.get('Content-Length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    err(413, 'This photo is too large. Try a smaller image.');
  }
  if (!req.body) err(400, 'No data was sent.');
  const reader = req.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      void reader.cancel().catch(() => {});
      err(413, 'This photo is too large. Try a smaller image.');
    }
    chunks.push(value);
  }
  return new Blob(chunks);
}

function metadata(category, alt) {
  if (typeof category !== 'string' || !CATEGORIES.has(category)) err(400, 'Choose a supported category.');
  if (typeof alt !== 'string' || Array.from(alt).length > 160 || /[\u0000-\u001f\u007f]/u.test(alt)) {
    err(400, 'Keep the photo description on one line, up to 160 characters.');
  }
  return [category, alt.trim()];
}

const publicFields = row => ({
  id: row.id, category: row.category, alt: row.alt_text,
  width: row.width, height: row.height, createdAt: row.created_at, featured: Boolean(row.featured)
});
const privatePhoto = row => ({
  ...publicFields(row), status: row.state, thumbnail: `${API}/${row.id}/thumbnail.jpg`
});
const publicPhoto = row => ({
  ...publicFields(row),
  small: `${PUBLIC}/${row.id}/small.jpg`, large: `${PUBLIC}/${row.id}/large.jpg`
});
const selectFields = 'id, state, category, alt_text, featured, width, height, created_at';
const visiblePhoto = (db, id, admin) => db.prepare(
  `SELECT ${selectFields} FROM studio_photos WHERE id=? AND ${admin ? "state IN ('published','hidden')" : "state='published'"}`
).bind(id).first();

async function image(req, env, id, variant, admin) {
  if (!await visiblePhoto(env.PHOTO_DB, id, admin)) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const key = assetKey(id, variant);
  const object = req.method === 'HEAD' ? await env.PHOTO_BUCKET.head(key) : await env.PHOTO_BUCKET.get(key);
  if (!object) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const headers = {
    'Content-Type': 'image/jpeg', 'Content-Length': String(object.size), 'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': admin ? 'private, no-store' : PUBLIC_CACHE
  };
  return new Response(req.method === 'HEAD' ? null : object.body, { headers });
}

async function feed(env) {
  const { results } = await env.PHOTO_DB.prepare(
    `SELECT ${selectFields} FROM studio_photos WHERE state='published' ORDER BY featured DESC, created_at DESC, id DESC LIMIT 96`
  ).all();
  return json({ photos: results.map(publicPhoto) }, 200, { 'Cache-Control': PUBLIC_CACHE });
}

async function inventory(url, env) {
  const cursor = url.searchParams.get('offset') ?? '0';
  if (!/^\d{1,6}$/.test(cursor)) err(400, 'Invalid photo page.');
  const offset = Number(cursor);
  const { results } = await env.PHOTO_DB.prepare(
    `SELECT ${selectFields} FROM studio_photos WHERE state IN ('published','hidden','deleting') ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`
  ).bind(PAGE_SIZE + 1, offset).all();
  return json({ photos: results.slice(0, PAGE_SIZE).map(privatePhoto), nextOffset: results.length > PAGE_SIZE ? offset + PAGE_SIZE : null });
}

async function publish(req, env, uploader) {
  if (!/^multipart\/form-data(?:;|$)/i.test(req.headers.get('Content-Type') || '')) err(415, 'Select a photo before publishing.');
  const body = await boundedBody(req, MAX_UPLOAD);
  let fields;
  try { fields = await new Response(body, { headers: { 'Content-Type': req.headers.get('Content-Type') } }).formData(); }
  catch { err(400, 'That upload couldn’t be read. Choose the photo and try again.'); }
  const fieldNames = new Set(['small', 'large', 'consent', 'sourceHash', 'category', 'alt']);
  for (const name of fields.keys()) {
    if (!fieldNames.has(name) || fields.getAll(name).length !== 1) err(400, 'The photo upload is invalid.');
  }
  if (fields.get('consent') !== 'yes') err(400, 'Please confirm you have permission to share these photos.');
  const [category, alt] = metadata(fields.get('category') || 'other', fields.get('alt') ?? '');
  const sourceHash = fields.get('sourceHash') || null;
  if (sourceHash && (typeof sourceHash !== 'string' || !/^[0-9a-f]{64}$/.test(sourceHash))) err(400, 'The photo fingerprint is invalid.');
  const smallFile = fields.get('small'), largeFile = fields.get('large');
  if (!(smallFile instanceof Blob) || !(largeFile instanceof Blob)) err(400, 'Both photo sizes are required.');
  let small, large;
  try {
    small = sanitizeJpeg(await smallFile.arrayBuffer(), { maxEdge: 480, maxBytes: 256 * 1024 });
    large = sanitizeJpeg(await largeFile.arrayBuffer(), { maxEdge: 1440, maxBytes: 1024 * 1024 });
    if (small.width > large.width || small.height > large.height
        || Math.abs(small.width * large.height - large.width * small.height) > Math.max(large.width, large.height)) {
      throw new Error('Photo sizes do not match.');
    }
  } catch (error) { err(400, error.message); }
  const digest = await crypto.subtle.digest('SHA-256', large.bytes);
  const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  const id = crypto.randomUUID();
  const now = utc();
  const db = env.PHOTO_DB, bucket = env.PHOTO_BUCKET;
  const hourAgo = new Date(Date.parse(now) - 3600_000).toISOString();
  // Enforce capacity in the same SQLite write as reservation, including in-flight uploads.
  const reservation = await db.prepare(`INSERT INTO studio_photos
    (id,state,category,alt_text,featured,width,height,image_hash,source_hash,created_at,updated_at,uploaded_by)
    SELECT ?,'pending',?,?,0,?,?,?,?,?,?,?
    WHERE (SELECT count(*) FROM studio_photos) < ?
      AND (SELECT count(*) FROM studio_photos WHERE uploaded_by=? AND created_at>=?) < ?
    ON CONFLICT DO NOTHING`)
    .bind(id, category, alt, large.width, large.height, hash, sourceHash, now, now, uploader,
      LIBRARY_LIMIT, uploader, hourAgo, HOURLY_UPLOAD_LIMIT).run();
  if (!reservation.meta.changes) {
    const match = await db.prepare('SELECT 1 AS hit FROM studio_photos WHERE image_hash=? OR source_hash=?')
      .bind(hash, sourceHash).first();
    if (match) err(409, 'This photo is already in the library.');
    const total = await db.prepare('SELECT count(*) AS count FROM studio_photos').first();
    if (total?.count >= LIBRARY_LIMIT) err(507, 'The photo library is full. Delete some older photos to make room.');
    err(429, 'Too many new photos this hour. Please continue later.');
  }
  const opts = { httpMetadata: { contentType: 'image/jpeg' } };
  try {
    // Wait for both puts before cleanup so a slower successful write cannot arrive after delete.
    const puts = await Promise.allSettled([
      bucket.put(assetKey(id, 'small'), small.bytes, opts),
      bucket.put(assetKey(id, 'large'), large.bytes, opts)
    ]);
    if (puts.some(x => x.status === 'rejected')) throw new Error('Could not store photo sizes.');
  } catch {
    // If storage cleanup fails, keep the pending row so the two objects remain discoverable
    // for explicit maintenance. Pending rows are never visible in the photo API.
    try {
      await bucket.delete([assetKey(id, 'small'), assetKey(id, 'large')]);
      await db.prepare("DELETE FROM studio_photos WHERE id=? AND state='pending'").bind(id).run();
    } catch { /* fail closed */ }
    err(503, 'The photo was not published. Please try again.');
  }
  // Do not delete images on an ambiguous D1 write: the update may have committed.
  // A pending object pair remains private if the transition did not commit.
  const result = await db.prepare(`UPDATE studio_photos SET state='published' WHERE id=? AND state='pending' RETURNING ${selectFields}`).bind(id).first();
  if (!result) err(503, 'Couldn’t confirm publication. Refresh the library before trying again.');
  return json({ photo: privatePhoto(result) }, 201);
}

async function patch(req, env, id) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type') || '')) err(415, 'Use JSON to update a photo.');
  const body = await boundedBody(req, 4096);
  let patch;
  try { patch = JSON.parse(await body.text()); }
  catch { err(400, 'Couldn’t read the photo update.'); }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) err(400, 'Invalid photo update.');
  const controls = { category: 'category', alt: 'alt_text', status: 'state', featured: 'featured' };
  const changes = Object.keys(patch);
  if (!changes.length || changes.some(k => !Object.hasOwn(controls, k))) err(400, 'Invalid photo update.');
  const [category, alt] = metadata(Object.hasOwn(patch, 'category') ? patch.category : 'other',
    Object.hasOwn(patch, 'alt') ? patch.alt : '');
  if ('featured' in patch && typeof patch.featured !== 'boolean') err(400, 'Invalid featured value.');
  if ('status' in patch && !['published', 'hidden'].includes(patch.status)) err(400, 'Invalid photo status.');
  const values = { category, alt, status: patch.status, featured: Number(patch.featured) };
  const row = await env.PHOTO_DB.prepare(`UPDATE studio_photos SET ${changes.map(k => `${controls[k]}=?`).join(',')},updated_at=?
    WHERE id=? AND state IN ('published','hidden') RETURNING ${selectFields}`)
    .bind(...changes.map(k => values[k]), utc(), id).first();
  if (!row) err(404, 'That photo is no longer available.');
  return json({ photo: privatePhoto(row) });
}

async function remove(env, id) {
  const row = await env.PHOTO_DB.prepare(`UPDATE studio_photos SET state='deleting',updated_at=?
    WHERE id=? AND state IN ('published','hidden','deleting') RETURNING id`).bind(utc(), id).first();
  if (!row) err(404, 'That photo is no longer available.');
  try {
    await env.PHOTO_BUCKET.delete([assetKey(id, 'small'), assetKey(id, 'large')]);
    await env.PHOTO_DB.prepare("DELETE FROM studio_photos WHERE id=? AND state='deleting'").bind(id).run();
  } catch {
    err(503, 'The photo is off the website. Try deleting it again to finish removing the files.');
  }
  return new Response(null, { status: 204 });
}

async function privateRoute(req, url, env, user) {
  const path = url.pathname;
  if (path === STUDIO || path === STUDIO + '/') {
    return isRead(req) ? new Response(portalHtml(), { headers: {'Content-Type':'text/html; charset=utf-8'} }) : allowed('GET, HEAD');
  }
  if (ASSETS.has(path)) return isRead(req) ? env.ASSETS.fetch(req) : allowed('GET, HEAD');
  const thumbnail = path.match(thumbId);
  if (thumbnail) return isRead(req) ? image(req, env, thumbnail[1], 'small', true) : allowed('GET, HEAD');
  if (path === API) {
    if (isRead(req)) return inventory(url, env);
    if (req.method === 'POST') return publish(req, env, user);
    return allowed('GET, HEAD, POST');
  }
  const edit = path.match(anyId);
  if (!edit) return json({ error: 'Not found.' }, 404);
  if (req.method === 'PATCH') return patch(req, env, edit[1]);
  if (req.method === 'DELETE') return remove(env, edit[1]);
  return allowed('PATCH, DELETE');
}

export default {
  async scheduled(_controller, env, context) {
    context.waitUntil(runLegacyImport(env));
  },
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    // Nothing in the approved import package is an HTTP route, regardless of feature flags.
    let decoded = path;
    try { decoded = decodeURIComponent(path); } catch { /* malformed escapes cannot match assets */ }
    if (decoded === LEGACY_PREFIX || decoded.startsWith(LEGACY_PREFIX + '/')) {
      return forHead(req, new Response(null, {status: 404, headers: {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}}));
    }
    if (env.PHOTO_LEGACY_CUTOVER === 'true' && decoded.startsWith('/assets/gallery/')) {
      if (!isRead(req)) return allowed('GET, HEAD');
      const file = decoded.slice('/assets/gallery/'.length);
      const headers = { 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex, nofollow' };
      if (!Object.hasOwn(LEGACY_FILES, file) || !env.PHOTO_DB) return new Response(null, {status: 410, headers});
      // Legacy public links only resolve while their managed setting permits publication.
      try {
        const current = await env.PHOTO_DB.prepare(`SELECT p.id FROM studio_photo_import_ledger a
          JOIN studio_photos p ON p.id=a.photo_id AND p.state='published'
          WHERE a.source_key=? AND a.state='complete'`).bind(LEGACY_JOB + '/' + file).first();
        if (!current) return new Response(null, {status: 410, headers});
        return new Response(null, {status:302, headers:{...headers, Location:`${PUBLIC}/${current.id}/large.jpg`}});
      } catch {
        return new Response(null, {status:503, headers});
      }
    }
    const priv = path === STUDIO || path.startsWith(STUDIO + '/');
    const publicApi = path === FEED || path === PUBLIC || path.startsWith(PUBLIC + '/');
    const finish = res => {
      if (priv) return forHead(req, protect(res));
      if (env.PHOTO_HOSTED_PREVIEW !== 'true') return forHead(req, res);
      const headers = new Headers(res.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return forHead(req, new Response(res.body, { status: res.status, headers }));
    };
    if (!priv && !publicApi) {
      const asset = await env.ASSETS.fetch(req);
      return env.PHOTO_HOSTED_PREVIEW === 'true' ? finish(asset) : asset;
    }
    if (env.PHOTO_ENABLED !== 'true' || !env.PHOTO_DB || !env.PHOTO_BUCKET) return finish(json({ error: 'Not found.' }, 404));
    try {
      if (priv) {
        let authReference;
        const user = await verifiedUploader(req, env, {
          diagnostic: env.PHOTO_HOSTED_PREVIEW === 'true' ? code => { authReference = code; } : undefined
        });
        if (!user) {
          const error = 'Sign in through the salon’s private Photo Studio link.';
          if (authReference) console.warn('Photo Studio Access validation rejected', { reference: authReference });
          return finish(json({ error: authReference ? error + ' Preview reference: ' + authReference + '.' : error }, 403));
        }
        if (!isRead(req) && req.headers.get('Origin') !== url.origin) return finish(json({ error: 'Open Photo Studio directly to make changes.' }, 403));
        return finish(await privateRoute(req, url, env, user));
      }
      if (!isRead(req)) return finish(allowed('GET, HEAD'));
      if (path === FEED) {
        if (req.method === 'HEAD') {
          const readiness = await previewKeyReadiness(env);
          const headers = { 'Cache-Control': 'no-store',
            'X-Photo-Portal-Status': readiness === 'ready' ? 'ready' : 'unavailable' };
          if (env.PHOTO_HOSTED_PREVIEW === 'true') headers['X-Photo-Preview-Key-Check'] = readiness;
          return finish(new Response(null, { headers }));
        }
        return finish(await feed(env));
      }
      const match = path.match(mediaId);
      return finish(match ? await image(req, env, match[1], match[2], false) : json({error: 'Not found.'}, 404));
    } catch (error) {
      if (error instanceof RequestError) return finish(json({ error: error.message }, error.status));
      console.error('Photo Studio: internal request error', { method: req.method, area: priv ? 'admin' : 'public' });
      return finish(json({ error: 'Photo Studio is temporarily unavailable. Refresh and try again.' }, 503));
    }
  }
};
