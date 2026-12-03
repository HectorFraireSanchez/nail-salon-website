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
  fetcher = fetch, now = Math.floor(Date.now() / 1000), diagnostic = () => {}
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
    key = (await keysFor(host, fetcher, now, header.kid)).get(header.kid);
  } catch {
    return fail('A8');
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
