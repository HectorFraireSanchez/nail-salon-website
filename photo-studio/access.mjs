const keyCache = new Map();
const decode = (s) => {
  if (!/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) throw new Error('Invalid token');
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
};
const json = (s) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(s)));
const trustedHost = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const localhost = new Set(['localhost', '127.0.0.1', '[::1]']);

const requestKeys = (url, options) => globalThis.fetch(url, options);
const keyFailure = code => new Error(code);

async function keysFor(team, fetcher, now, kid, alternate) {
  const current = keyCache.get(team);
  if (current?.failure && now < current.retryAfter) throw keyFailure(current.failure);
  if (current?.keys && now < current.expires &&
      (!kid || current.keys.has(kid) || now < current.retryAfter)) return current.keys;

  // A Worker's fetch and Response belong to one request. Cache imported public
  // keys, never an in-flight request/promise for another invocation to await.
  try {
    // Cloudflare exposes the same reserved endpoint on the verified,
    // first-party website domain. Never derive this from request headers.
    const hosts = [team];
    if (alternate === 'utopiannailsstudio.com') hosts.push(alternate);
    let failure = 'A8F', data;
    for (const host of hosts) {
      try {
        const response = await fetcher('https://' + host + '/cdn-cgi/access/certs', {
          redirect: 'manual', headers: { accept: 'application/json' }
        });
        if (!response.ok) {
          failure = 'A8H' + response.status;
          continue;
        }
        try { data = await response.json(); }
        catch { failure = 'A8J'; continue; }
        if (Array.isArray(data?.keys) && data.keys.length >= 1 && data.keys.length <= 32) break;
        data = undefined;
        failure = 'A8J';
      } catch {
        failure = 'A8F';
      }
    }
    if (!Array.isArray(data?.keys)) throw keyFailure(failure);
    const rsa = data.keys.filter(k => k.kty === 'RSA' && (k.alg === undefined || k.alg === 'RS256')
      && (k.use === undefined || k.use === 'sig') && typeof k.kid === 'string' && k.kid.length <= 256
      && typeof k.n === 'string' && typeof k.e === 'string');
    if (!rsa.length) throw keyFailure('A8J');
    const pairs = await Promise.allSettled(rsa.map(async k => [k.kid, await crypto.subtle.importKey(
      'jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']
    )]));
    const keys = new Map(pairs.filter(x => x.status === 'fulfilled').map(x => x.value));
    if (!keys.size || (kid && !keys.has(kid) && rsa.some(k => k.kid === kid))) throw keyFailure('A8I');
    keyCache.set(team, { keys, expires: now + 3600, retryAfter: now + 60 });
    return keys;
  } catch (error) {
    const raw = error?.message ?? '';
    const failure = /^A8(?:[FIJ]|H[1-5][0-9]{2})$/.test(raw) ? raw : 'A8';
    // Avoid repeatedly fetching during a temporary outage. Keep a usable
    // cached key set in case a lookup for a newly rotated key briefly failed.
    if (!current?.keys || now >= current.expires) keyCache.set(team, { failure, retryAfter: now + 15 });
    else keyCache.set(team, { ...current, retryAfter: now + 15 });
    throw keyFailure(failure);
  }
}

export async function previewKeyReadiness(env, { fetcher = requestKeys, now = Math.floor(Date.now() / 1000) } = {}) {
  const host = env.ACCESS_TEAM_DOMAIN;
  if (typeof host !== 'string' || !trustedHost.test(host)) return 'A1';
  try {
    await keysFor(host, fetcher, now, undefined, env.ACCESS_CERT_FALLBACK_HOST);
    return 'ready';
  } catch (error) {
    return error.message;
  }
}

function fromRequest(request) {
  const header = request.headers.get('Cf-Access-Jwt-Assertion');
  if (header) return header;
  // Some browser paths supply the Access application token as a cookie.
  // It is not an identity claim: it must pass the exact same JWT checks.
  const cookies = request.headers.get('Cookie');
  if (!cookies || cookies.length > 24000) return null;
  const matches = cookies.split(';').map(x => x.trim()).filter(x => x.startsWith('CF_Authorization='));
  return matches.length === 1 ? matches[0].slice('CF_Authorization='.length) : null;
}

export async function verifiedUploader(request, env, {
  fetcher = requestKeys, now = Math.floor(Date.now() / 1000), diagnostic = () => {}
} = {}) {
  const fail = reason => { diagnostic(reason); return null; };
  const url = new URL(request.url);
  if (env.PHOTO_LOCAL_PREVIEW === 'true' && localhost.has(url.hostname)) return 'local-preview';
  const host = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  if (typeof host !== 'string' || !trustedHost.test(host) || typeof aud !== 'string' || !aud || aud.length > 256) return fail('A1');
  const token = fromRequest(request);
  if (!token || token.length > 8192) return fail('A2');

  let protectedHeader, payload, signature, header, claims;
  try {
    let extra;
    [protectedHeader, payload, signature, extra] = token.split('.');
    if (!protectedHeader || !payload || !signature || extra !== undefined) return fail('A3');
    header = json(protectedHeader);
    claims = json(payload);
    if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string'
        || !header.kid || header.kid.length > 256 || header.crit != null) return fail('A3');
  } catch {
    return fail('A3');
  }

  const expectedIssuer = 'https://' + host;
  if (claims.iss !== expectedIssuer && claims.iss !== expectedIssuer + '/') return fail('A4');
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(aud)) return fail('A5');
  if (!Number.isSafeInteger(claims.exp) || claims.exp <= now
      || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now + 10))
      || (claims.iat !== undefined && (!Number.isSafeInteger(claims.iat) || claims.iat > now + 60))) return fail('A6');
  if (typeof claims.email !== 'string' || claims.email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(claims.email)) return fail('A7');

  let key;
  try {
    key = (await keysFor(host, fetcher, now, header.kid, env.ACCESS_CERT_FALLBACK_HOST)).get(header.kid);
  } catch (error) {
    return fail(error.message);
  }
  if (!key) return fail('A9');
  try {
    const passed = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(signature),
      new TextEncoder().encode(protectedHeader + '.' + payload));
    return passed ? claims.email.toLowerCase() : fail('AA');
  } catch {
    return fail('AA');
  }
}
