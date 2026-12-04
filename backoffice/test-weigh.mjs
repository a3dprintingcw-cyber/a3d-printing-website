// Weighing: the slicer workflow's token opens only /api/slicer, the grams land
// on the file, and the order shows grams and the floor price.
import { Miniflare } from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = async (repository) => {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: 'RS256', kid: 'k1' }) + '.' + enc({ iss: 'https://token.actions.githubusercontent.com', aud: 'a3d-backoffice', repository, ref: 'refs/heads/main', exp: now + 300 });
  return head + '.' + Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(head))).toString('base64url');
};

// The real router this time (not the test harness), so the auth is exercised.
const mf = new Miniflare({
  modules: true, modulesRoot: HERE, modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  scriptPath: path.join(HERE, 'src/index.js'), compatibilityDate: '2026-08-06',
  d1Databases: { DB: 'a3d' }, r2Buckets: { FILES: 'a3d-uploads' },
  bindings: { ADMIN_EMAIL: 'a3dprinting.cw@gmail.com', BUSINESS_NAME: 'A3D Printing', CURRENCY: 'XCG', PUBLIC_ORIGIN: 'https://a3dprinting.com',
    MAX_UPLOAD_MB: '50', SENTOO_MODE: 'mock', SENTOO_BASE: 'https://x', CF_ACCESS_TEAM: 'x', CF_ACCESS_AUD: 'y',
    ASSISTANT_REPO: 'a3dprintingcw-cyber/a3d-inbox', SLICER_REPO: 'a3dprintingcw-cyber/a3d-printing-website', __TEST_JWKS: [jwk] },
});
const db = await mf.getD1Database('DB');
for (const file of fs.readdirSync(path.join(HERE, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(HERE, 'migrations', file), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  for (const stmt of sql.split(';').map((x) => x.trim()).filter(Boolean)) await db.exec(stmt.replace(/\s+/g, ' '));
}
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok  ', name); pass++; } catch (e) { console.log('  FAIL', name, '::', e.message); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const inbox = { Authorization: 'Bearer ' + await token('a3dprintingcw-cyber/a3d-inbox') };
const slicer = { Authorization: 'Bearer ' + await token('a3dprintingcw-cyber/a3d-printing-website') };
const F = (p, opts = {}) => mf.dispatchFetch('https://app.a3dprinting.com' + p, opts);

const form = new FormData();
form.append('name', 'Cindy'); form.append('source', 'whatsapp');
form.append('files', new Blob([new Uint8Array(84)]), 'Base.stl');
form.append('files', new Blob([new Uint8Array(84)]), 'Kit.3mf');
form.append('files', new Blob([new Uint8Array(10)]), 'photo.jpg');
const packed = new Response(form);
const order = await (await F('/api/admin/orders', { method: 'POST', headers: { ...inbox, 'content-type': packed.headers.get('content-type') }, body: await packed.arrayBuffer() })).json();

await t('the slicer token opens the slicer routes and nothing else', async () => {
  assert((await F('/api/admin/todo', { headers: slicer })).status === 403, 'slicer token got into the admin API');
  assert((await F('/api/slicer/pending')).status === 403, 'no token got in');
  assert((await F('/api/slicer/pending', { headers: inbox })).status === 403, 'inbox token opened slicer routes');
  assert((await F('/api/slicer/pending', { headers: slicer })).status === 200, 'slicer refused');
});

await t('pending lists model files only, with no names or customer details', async () => {
  const j = await (await F('/api/slicer/pending', { headers: slicer })).json();
  assert(j.files.length === 2, JSON.stringify(j));
  assert(!JSON.stringify(j).includes('Cindy') && !JSON.stringify(j).includes('Base'), 'leaks details: ' + JSON.stringify(j));
  const r = await F('/api/slicer/files/' + j.files[0].id, { headers: slicer });
  assert(r.status === 200 && (await r.arrayBuffer()).byteLength === 84, 'download');
});

await t('grams land on the file and the order shows the floor price', async () => {
  const { files } = await (await F('/api/slicer/pending', { headers: slicer })).json();
  const ok = await F('/api/slicer/files/' + files[0].id, { method: 'POST', headers: { ...slicer, 'content-type': 'application/json' }, body: JSON.stringify({ grams: 342.5, note: 'A1 PLA' }) });
  assert(ok.status === 200);
  await F('/api/slicer/files/' + files[1].id, { method: 'POST', headers: { ...slicer, 'content-type': 'application/json' }, body: JSON.stringify({ error: 'slicer could not read this file' }) });
  const left = await (await F('/api/slicer/pending', { headers: slicer })).json();
  assert(left.files.length === 0, 'still pending: ' + JSON.stringify(left));
  const d = await (await F('/api/admin/orders/' + order.id, { headers: inbox })).json();
  const done = d.files.find((f) => f.weigh_status === 'done');
  assert(done && done.grams === 342.5 && d.per_gram === 0.22, JSON.stringify(d.files));
  assert(d.files.some((f) => f.weigh_status === 'failed'), 'failure not recorded');
});

await t('price per gram can change, and a file can be weighed again', async () => {
  const r = await F('/api/admin/pricing', { method: 'POST', headers: { ...inbox, 'content-type': 'application/json' }, body: JSON.stringify({ per_gram: '0,25' }) });
  assert((await r.json()).per_gram === 0.25);
  assert((await F('/api/admin/pricing', { method: 'POST', headers: { ...inbox, 'content-type': 'application/json' }, body: JSON.stringify({ per_gram: 'abc' }) })).status === 400);
  const d = await (await F('/api/admin/orders/' + order.id, { headers: inbox })).json();
  const failed = d.files.find((f) => f.weigh_status === 'failed');
  await F('/api/admin/files/' + failed.id + '/weigh', { method: 'POST', headers: inbox });
  const j = await (await F('/api/slicer/pending', { headers: slicer })).json();
  assert(j.files.length === 1 && j.files[0].id === failed.id, JSON.stringify(j));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await mf.dispose();
process.exit(fail ? 1 : 0);
