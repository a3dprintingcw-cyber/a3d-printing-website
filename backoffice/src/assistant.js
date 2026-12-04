// Claude's inbox runner signs in with GitHub's own identity token (OIDC), so
// there is no password or key anywhere: GitHub signs a short lived token that
// says "this is a workflow in a3dprintingcw-cyber/a3d-inbox on main", and we
// check that signature against GitHub's published keys. No ASSISTANT_REPO set
// means nothing gets in this way.

export const ASSISTANT = 'claude';
const ISSUER = 'https://token.actions.githubusercontent.com';
export const AUDIENCE = 'a3d-backoffice';

let jwksCache = { at: 0, keys: [] };
async function githubKeys(env, force = false) {
  if (env.__TEST_JWKS) return env.__TEST_JWKS;
  if (!force && Date.now() - jwksCache.at < 3600_000 && jwksCache.keys.length) return jwksCache.keys;
  const r = await fetch(ISSUER + '/.well-known/jwks');
  if (!r.ok) throw new Error('jwks ' + r.status);
  jwksCache = { at: Date.now(), keys: (await r.json()).keys || [] };
  return jwksCache.keys;
}

const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

export async function verifyGithubToken(token, env, now = Date.now() / 1000, repo = String(env.ASSISTANT_REPO || '')) {
  if (!repo) return false;
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return false;
  let header, claims;
  try {
    header = JSON.parse(new TextDecoder().decode(b64(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64(parts[1])));
  } catch { return false; }
  if (header.alg !== 'RS256') return false;
  let jwk = (await githubKeys(env)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await githubKeys(env, true)).find((k) => k.kid === header.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return false;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return claims.iss === ISSUER
    && aud.includes(AUDIENCE)
    && claims.repository === repo
    && claims.ref === 'refs/heads/main'
    && typeof claims.exp === 'number' && claims.exp > now
    && (typeof claims.nbf !== 'number' || claims.nbf <= now + 60);
}

export async function assistantKeyOk(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/);
  if (!m) return false;
  return verifyGithubToken(m[1], env).catch(() => false);
}

// The slicer runs in the public website repo (free Actions minutes) and may
// only touch the weighing routes, nothing else in the back office.
export async function slicerTokenOk(request, env) {
  const repo = String(env.SLICER_REPO || '');
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/);
  if (!repo || !m) return false;
  return verifyGithubToken(m[1], env, Date.now() / 1000, repo).catch(() => false);
}
