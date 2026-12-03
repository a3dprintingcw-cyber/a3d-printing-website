import { Miniflare } from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Paths are relative to this file so the suite runs anywhere: here, on a
// laptop, or on a CI runner that has never heard of /home/claude.
const HERE = path.dirname(fileURLToPath(import.meta.url));

const mf = new Miniflare({
  modules: true,
  modulesRoot: path.join(HERE, 'src'),
  modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  scriptPath: path.join(HERE, 'src', 'index.js'),
  compatibilityDate: '2026-08-06',
  d1Databases: { DB: 'a3d' },
  r2Buckets: { FILES: 'a3d-uploads' },
  bindings: {
    ADMIN_EMAIL: 'a3dprinting.cw@gmail.com',
    BUSINESS_NAME: 'A3D Printing',
    CURRENCY: 'XCG',
    PUBLIC_ORIGIN: 'https://a3dprinting.com',
    MAX_UPLOAD_MB: '50',
    CF_ACCESS_TEAM: 'REPLACE_WITH_TEAM_NAME',
    CF_ACCESS_AUD: 'REPLACE_WITH_APPLICATION_AUD',
    SENTOO_BASE: 'https://api.sandbox.sentoo.io',
    SENTOO_MODE: 'mock',
  },
});

const db = await mf.getD1Database('DB');
// Every migration, in order, so the tests run against the same schema the live
// database has rather than only the first one.
const migDir = path.join(HERE, 'migrations');
for (const file of fs.readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(migDir, file), 'utf8')
    .split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const stmt of sql.split(';').map(x => x.trim()).filter(Boolean)) {
    await db.exec(stmt.replace(/\s+/g, ' '));
  }
}
console.log('schema loaded');


// dispatchFetch does not serialise a FormData object for us, so build the
// multipart body by hand exactly as a browser would.
function multipart(fields, file) {
  const boundary = '----a3dtest' + Math.random().toString(16).slice(2);
  let body = '';
  for (const [k, v] of Object.entries(fields)) {
    body += '--' + boundary + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + v + '\r\n';
  }
  if (file) {
    body += '--' + boundary + '\r\nContent-Disposition: form-data; name="attachment"; filename="' + file.name +
      '"\r\nContent-Type: ' + file.type + '\r\n\r\n' + file.content + '\r\n';
  }
  body += '--' + boundary + '--\r\n';
  return { headers: { 'content-type': 'multipart/form-data; boundary=' + boundary }, body, method: 'POST' };
}

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); console.log('  ok  ', name); pass++; }
  catch (e) { console.log('  FAIL', name, '::', e.message); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

await t('health responds', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/health');
  const j = await r.json();
  assert(r.status === 200 && j.ok, 'bad health');
  assert(j.mode.includes('mock'), 'expected mock mode');
});

await t('quote request with a file creates an order', async () => {
  const req = multipart(
    { name: 'Test Person', email: 'Test@Example.com ', phone: '+5999 5401708', material: 'PETG', quantity: '25', notes: 'Bracket, needs to be strong' },
    { name: 'bracket.stl', type: 'model/stl', content: 'x'.repeat(2048) });
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request', req);
  const j = await r.json();
  assert(r.status === 200, 'status ' + r.status + ' ' + JSON.stringify(j));
  assert(j.ref === 'A3D-0001', 'ref was ' + j.ref);
});

await t('the file landed in R2 and the row points at it', async () => {
  const row = await db.prepare('select * from order_files').first();
  assert(row, 'no file row');
  const bucket = await mf.getR2Bucket('FILES');
  const obj = await bucket.get(row.r2_key);
  assert(obj, 'object missing from R2');
  assert(row.bytes === 2048, 'wrong size ' + row.bytes);
});

await t('email is normalised and the customer is reused', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Test Person', email: 'test@example.com', notes: 'second job' }));
  const j = await r.json();
  assert(j.ref === 'A3D-0002', 'ref ' + j.ref);
  const n = await db.prepare('select count(*) c from customers').first();
  assert(n.c === 1, 'expected one customer, got ' + n.c);
});

await t('junk submissions are rejected', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request', multipart({ name: 'No Email' }));
  assert(r.status === 400, 'status ' + r.status);
});

await t('honeypot submissions are swallowed', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Bot', email: 'bot@spam.com', a3d_trap: 'http://spam' }));
  const j = await r.json();
  assert(j.ref === 'ignored', 'honeypot leaked: ' + JSON.stringify(j));
});

// Browser autofill used to fill the old trap field, company_website, with the
// customer's company, and the request was dropped as spam. It must go through.
await t('an autofilled old trap field no longer drops a real request', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Real Person', email: 'real@svb.cw', company: 'SVB', company_website: 'SVB', notes: '25 keychains' }));
  const j = await r.json();
  assert(r.status === 200 && /^A3D-\d{4}$/.test(j.ref), 'a real request was dropped: ' + JSON.stringify(j));
});

await t('forbidden file types are refused', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'X', email: 'x@y.com', notes: 'a part please' }, { name: 'payload.exe', type: 'application/x-msdownload', content: 'MZ' }));
  assert(r.status === 400, 'status ' + r.status);
});

await t('analytics beacon records a visit and skips admin paths', async () => {
  await mf.dispatchFetch('https://a3dprinting.com/api/e', { method: 'POST', body: JSON.stringify({ path: '/', referrer: 'https://google.com/' }) });
  await mf.dispatchFetch('https://a3dprinting.com/api/e', { method: 'POST', body: JSON.stringify({ path: '/admin/secret' }) });
  const rows = await db.prepare('select path, referrer from events').all();
  assert(rows.results.length === 1, 'expected 1 event, got ' + rows.results.length);
  assert(rows.results[0].referrer === 'https://google.com/', 'referrer lost');
});

await t('own-site referrers are not counted as sources', async () => {
  await mf.dispatchFetch('https://a3dprinting.com/api/e', { method: 'POST', body: JSON.stringify({ path: '/prices.html', referrer: 'https://a3dprinting.com/' }) });
  const row = await db.prepare("select referrer from events where path = '/prices.html'").first();
  assert(row.referrer === null, 'self referrer stored: ' + row.referrer);
});

await t('admin without a sign-in shows only the PIN page, and the api refuses', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/admin');
  const html = await r.text();
  assert(html.includes('inputmode="numeric"') && !html.includes('#/orders'), 'back office shown without sign-in');
  const r2 = await mf.dispatchFetch('https://a3dprinting.com/api/admin/orders');
  assert(r2.status === 403, 'api status ' + r2.status);
});

await t('sentoo webhook shrugs off unknown ids', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/webhooks/sentoo', {
    method: 'POST', body: JSON.stringify({ transaction_id: 'nope' }),
  });
  assert(r.status === 200, 'status ' + r.status);
});

// Company is optional on the website form: left out it is not required, given
// it is stored, and a later request without it does not wipe it.
await t('the company name is optional and kept once given', async () => {
  const none = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Solo Sam', email: 'sam@example.com', notes: 'no company' }));
  assert(none.status === 200, 'a request without a company was refused: ' + none.status);
  const sam = await db.prepare("select company from customers where email = 'sam@example.com'").first();
  assert(!sam.company, 'company should be empty, got ' + sam.company);

  const withCo = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Kira', email: 'kira@papagayo.cw', company: '  Papagayo Hotel  ', notes: 'toppers' }));
  assert(withCo.status === 200, 'http ' + withCo.status);
  let row = await db.prepare("select company from customers where email = 'kira@papagayo.cw'").first();
  assert(row.company === 'Papagayo Hotel', 'company stored as ' + JSON.stringify(row.company));

  await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Kira', email: 'kira@papagayo.cw', notes: 'more toppers' }));
  row = await db.prepare("select company from customers where email = 'kira@papagayo.cw'").first();
  assert(row.company === 'Papagayo Hotel', 'a second request without a company wiped it: ' + row.company);
});

await t('a WhatsApp tap saves the order with just a name, file included, marked WhatsApp', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Maria Wa', phone: '+599 9 123 4567', material: 'PETG', quantity: '3', source: 'whatsapp' },
      { name: 'bracket.stl', type: 'model/stl', content: 'solid x\nendsolid x\n' }));
  const j = await r.json();
  assert(r.status === 200 && /^A3D-\d{4}$/.test(j.ref), 'not saved: ' + JSON.stringify(j));
  const o = await db.prepare('SELECT o.source, c.email, (SELECT COUNT(*) FROM order_files f WHERE f.order_id = o.id) n FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.ref = ?').bind(j.ref).first();
  assert(o.source === 'whatsapp', 'source ' + o.source);
  assert(o.email.endsWith('@a3d.local') && o.email.includes('maria-wa') && o.email.includes('91234567'), 'placeholder ' + o.email);
  assert(o.n === 1, 'file missing');
});

await t('the order choice is saved on the first line of the notes', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Wash Co', email: 'wash2@example.com', product: 'Keychains', quantity: '25', material: 'TPU (flexible)', notes: 'Our logo, 5 cm' }));
  const j = await r.json();
  const o = await db.prepare('SELECT notes FROM orders WHERE ref = ?').bind(j.ref).first();
  assert(o.notes === 'Order: Keychains\nOur logo, 5 cm', JSON.stringify(o.notes));
  const bare = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Wash Co', email: 'wash2@example.com', product: 'Keychains', notes: '' }));
  assert(bare.status === 400, 'a choice without a description was accepted');
});

await t('a website order must say what the customer wants', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request', multipart({ name: 'Car Wash', email: 'wash@example.com', notes: '  ' }));
  const j = await r.json();
  assert(r.status === 400 && /what you want/.test(j.error), JSON.stringify(j));
});

await t('a WhatsApp tap with a real email keeps that email', async () => {
  const r = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request',
    multipart({ name: 'Ken', email: 'ken@example.com', source: 'whatsapp' }));
  const j = await r.json();
  const o = await db.prepare('SELECT c.email FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.ref = ?').bind(j.ref).first();
  assert(o.email === 'ken@example.com', o.email);
});

await t('a normal website order still needs an email, and WhatsApp still needs a name', async () => {
  const a = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request', multipart({ name: 'No Mail' }));
  assert(a.status === 400, 'website order without email accepted');
  const b = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request', multipart({ name: '  ', source: 'whatsapp' }));
  assert(b.status === 400, 'whatsapp order without a name accepted');
  const c = await mf.dispatchFetch('https://a3dprinting.com/api/quote-request', multipart({ name: 'Sneaky', email: 'x@example.com', notes: 'a sign please', source: 'counter' }));
  const cj = await c.json();
  const o = await db.prepare('SELECT source FROM orders WHERE ref = ?').bind(cj.ref).first();
  assert(o.source === 'website', 'source could be faked: ' + o.source);
});


await t("Claude's GitHub token: right repo in, anything else out", async () => {
  const { verifyGithubToken } = await import('./src/assistant.js');
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
  const env = { ASSISTANT_REPO: 'a3dprintingcw-cyber/a3d-inbox', __TEST_JWKS: [jwk] };
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const good = { iss: 'https://token.actions.githubusercontent.com', aud: 'a3d-backoffice', repository: 'a3dprintingcw-cyber/a3d-inbox', ref: 'refs/heads/main', exp: now + 300, nbf: now - 5 };
  const sign = async (claims, key = kp.privateKey, kid = 'k1') => {
    const head = enc({ alg: 'RS256', kid }) + '.' + enc(claims);
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head));
    return head + '.' + Buffer.from(sig).toString('base64url');
  };
  assert(await verifyGithubToken(await sign(good), env), 'good token refused');
  assert(!(await verifyGithubToken(await sign({ ...good, repository: 'someone/else' }), env)), 'other repo accepted');
  assert(!(await verifyGithubToken(await sign({ ...good, aud: 'other' }), env)), 'other audience accepted');
  assert(!(await verifyGithubToken(await sign({ ...good, ref: 'refs/heads/evil' }), env)), 'other branch accepted');
  assert(!(await verifyGithubToken(await sign({ ...good, exp: now - 10 }), env)), 'expired accepted');
  assert(!(await verifyGithubToken(await sign(good, other.privateKey), env)), 'forged signature accepted');
  assert(!(await verifyGithubToken(await sign(good), { __TEST_JWKS: [jwk] })), 'accepted with no repo configured');
  assert(!(await verifyGithubToken('not.a.token', env)), 'junk accepted');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await mf.dispose();
process.exit(fail ? 1 : 0);
