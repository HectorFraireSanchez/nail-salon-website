const keyCache = new Map();
const decode = (s) => {
  if (!/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) throw new Error('Invalid token');
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
};
const json = (s) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(s)));
const trustedHost = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const localhost = new Set(['localhost', '127.0.0.1', '[::1]']);

async function keysFor(team, fetcher, now, kid) {
  let current = keyCache.get(team);
  if (current && now < current.expires && (current.kids.has(kid) || now < current.retryAfter)) {
    return current.keys;
  }
  if (current?.loading) return current.loading;
  current ||= {};
  const entry = current;
  entry.loading = (async () => {
    try {
      const response = await fetcher(`https://${team}/cdn-cgi/access/certs`, {
        redirect: 'error', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) throw new Error('Could not verify sign-in');
      const data = await response.json();
      if (!Array.isArray(data.keys) || data.keys.length < 1 || data.keys.length > 32) throw new Error('Invalid keys');
      const rsa = data.keys.filter(k => k.kty === 'RSA' && (k.alg === undefined || k.alg === 'RS256')
        && (k.use === undefined || k.use === 'sig') && typeof k.kid === 'string' && k.kid.length <= 256);
      const pairs = await Promise.all(rsa.map(async k => [k.kid, await crypto.subtle.importKey(
        'jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']
      )]));
      entry.keys = new Map(pairs);
      entry.kids = new Set(entry.keys.keys());
      entry.expires = now + 3600;
      entry.retryAfter = now + 60;
      return entry.keys;
    } finally {
      entry.loading = undefined;
    }
  })();
  keyCache.set(team, entry);
  return entry.loading;
}

export async function verifiedUploader(request, env, {
  fetcher = fetch, now = Math.floor(Date.now() / 1000)
} = {}) {
  const url = new URL(request.url);
  if (env.PHOTO_LOCAL_PREVIEW === 'true' && localhost.has(url.hostname)) return 'local-preview';
  const host = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  if (typeof host !== 'string' || !trustedHost.test(host) || typeof aud !== 'string' || !aud || aud.length > 256) return null;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 8192) return null;
  try {
    const [protectedHeader, payload, signature, extra] = token.split('.');
    if (!protectedHeader || !payload || !signature || extra !== undefined) return null;
    const header = json(protectedHeader);
    const claims = json(payload);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 256 || header.crit != null) return null;
    if (claims.iss !== `https://${host}` || !Array.isArray(claims.aud) || !claims.aud.includes(aud)
        || !Number.isSafeInteger(claims.exp) || claims.exp <= now
        || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now))
        || (claims.iat !== undefined && (!Number.isSafeInteger(claims.iat) || claims.iat > now + 60))
        || typeof claims.email !== 'string' || claims.email.length > 254
        || !/^[^\s@]+@[^\s@]+$/.test(claims.email)) return null;
    const key = (await keysFor(host, fetcher, now, header.kid)).get(header.kid);
    if (!key) return null;
    const passed = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(signature),
      new TextEncoder().encode(`${protectedHeader}.${payload}`));
    return passed ? claims.email.toLowerCase() : null;
  } catch {
    return null;
  }
}
