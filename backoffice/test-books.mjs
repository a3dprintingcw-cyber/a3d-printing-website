// Paid orders must reach QuickBooks: an invoice and the money against it,
// once, however many times the buttons are pressed.
import { Miniflare } from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));

const calls = [];
let nextId = 100;
const estimates = {};
const mf = new Miniflare({
  modules: true, modulesRoot: HERE,
  modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  scriptPath: path.join(HERE, 'test-harness.js'),
  compatibilityDate: '2026-08-06',
  d1Databases: { DB: 'a3d' }, r2Buckets: { FILES: 'a3d-uploads' },
  bindings: {
    ADMIN_EMAIL: 'a3dprinting.cw@gmail.com', BUSINESS_NAME: 'A3D Printing', CURRENCY: 'XCG',
    PUBLIC_ORIGIN: 'https://a3dprinting.com', MAX_UPLOAD_MB: '50', CF_ACCESS_TEAM: 'x', CF_ACCESS_AUD: 'y',
    SENTOO_BASE: 'https://api.sandbox.sentoo.io', SENTOO_MODE: 'mock', PUSH_TEST_HOST: 'push.test',
  },
  async outboundService(req) {
    const u = new URL(req.url);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : null;
    const kind = u.pathname.split('/').pop();
    calls.push({ method: req.method, kind, body });
    const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
    if (req.method === 'POST' && kind === 'invoice') {
      const total = body.Line.reduce((a, l) => a + l.Amount, 0);
      const id = String(nextId++);
      return J({ Invoice: { Id: id, DocNumber: 'INV' + id, TotalAmt: total } });
    }
    if (req.method === 'POST' && kind === 'payment') return J({ Payment: { Id: String(nextId++) } });
    if (req.method === 'POST' && kind === 'customer') return J({ Customer: { Id: String(nextId++), DisplayName: body.DisplayName } });
    if (req.method === 'POST' && kind === 'estimate') { estimates.id = String(nextId++); estimates[estimates.id] = body; return J({ Estimate: { Id: estimates.id, DocNumber: 'EST1' } }); }
    if (req.method === 'GET' && u.pathname.includes('/estimate/')) return J({ Estimate: { Id: kind, CustomerRef: estimates[kind].CustomerRef, Line: estimates[kind].Line } });
    return J({ QueryResponse: {}, Preferences: {} });
  },
});
const db = await mf.getD1Database('DB');
const migDir = path.join(HERE, 'migrations');
for (const file of fs.readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(migDir, file), 'utf8').split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const stmt of sql.split(';').map(x => x.trim()).filter(Boolean)) await db.exec(stmt.replace(/\s+/g, ' '));
}
let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); console.log('  ok  ', name); pass++; }
  catch (e) { console.log('  FAIL', name, '::', e.message); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const A = (p, body) => mf.dispatchFetch('https://a3dprinting.com/api/admin' + p, body === undefined ? undefined :
  { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const mk = async (name, price) => (await (await A('/orders', { name, notes: 'Order: Keychains\n20 keychains', price })).json()).id;
const QUOTE_BODY = { lines: [{ description: 'Trophy', qty: 1, unit_cents: 12000 }] };
const of = (kind) => calls.filter((c) => c.method === 'POST' && c.kind === kind);

let first;
await t('not connected: marking paid still works and says so on request', async () => {
  first = await mk('Before Connect', '50');
  const r = await (await A('/orders/' + first, { payment: 'full' })).json();
  assert(r.ok && r.books.state === 'off', JSON.stringify(r));
  assert((await A('/orders/' + first + '/books', {})).status === 400, 'books should refuse');
  assert(!of('invoice').length, 'nothing may be sent');
});

for (const [k, v] of Object.entries({
  qbo_client_id: 'id', qbo_client_secret: 'sec', qbo_refresh_token: 'rt', qbo_realm_id: '123',
  qbo_access_token: 'tok', qbo_access_expires: String(Date.now() + 3600e3), qbo_zero_tax_code: '9',
})) await db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, v).run();

await t('agreed price, paid in full: one invoice for exactly that amount, fully paid', async () => {
  const id = await mk('Agreed Price', '318');
  const r = await (await A('/orders/' + id, { payment: 'full' })).json();
  assert(r.books.state === 'done', JSON.stringify(r.books));
  const inv = of('invoice'), pay = of('payment');
  assert(inv.length === 1 && inv[0].body.Line[0].Amount === 318, 'invoice ' + JSON.stringify(inv));
  assert(!inv[0].body.Line[0].SalesItemLineDetail.TaxCodeRef && inv[0].body.GlobalTaxCalculation === 'NotApplicable', 'no tax on top of an agreed price');
  assert(pay.length === 1 && pay[0].body.TotalAmt === 318, 'payment ' + JSON.stringify(pay));
  // pressing things again must not bill or pay twice
  await A('/orders/' + id, { payment: 'full' });
  await A('/orders/' + id + '/books', {});
  await A('/orders/' + id, { status: 'delivered' });
  assert(of('invoice').length === 1 && of('payment').length === 1, 'sent twice');
  const o = await db.prepare('SELECT qbo_invoice_no, qbo_paid FROM orders WHERE id = ?').bind(id).first();
  assert(o.qbo_invoice_no && o.qbo_paid === 318, JSON.stringify(o));
});

await t('half now, the rest later: two payments that add up to the invoice', async () => {
  const before = { i: of('invoice').length, p: of('payment').length };
  const id = await mk('Half Payer', '200.50');
  const h = await (await A('/orders/' + id, { payment: 'half' })).json();
  assert(h.books.state === 'half', JSON.stringify(h.books));
  await A('/orders/' + id, { payment: 'full' });
  const pays = of('payment').slice(before.p);
  assert(of('invoice').length === before.i + 1, 'one invoice');
  assert(pays.length === 2 && Math.abs(pays[0].body.TotalAmt + pays[1].body.TotalAmt - 200.5) < 0.001, JSON.stringify(pays.map(p => p.body.TotalAmt)));
});

await t('an order paid before QuickBooks was connected can be put in afterwards', async () => {
  const before = of('invoice').length;
  const r = await A('/orders/' + first + '/books', {});
  assert(r.status === 200, 'status ' + r.status);
  assert(of('invoice').length === before + 1, 'invoice made');
});

await t('no price: nothing is invented', async () => {
  const before = of('invoice').length;
  const id = (await (await A('/orders', { name: 'No Price', notes: 'something' })).json()).id;
  const r = await (await A('/orders/' + id, { payment: 'full' })).json();
  assert(r.books.state === 'noprice', JSON.stringify(r.books));
  assert(of('invoice').length === before, 'no invoice');
});

await t('order with a formal quote: Mark as paid turns the estimate into a paid invoice, once', async () => {
  const id = (await (await A('/orders', { name: 'Quote Person', notes: 'Order: Trophy\none trophy' })).json()).id;
  const q = await (await A('/orders/' + id + '/quote', QUOTE_BODY)).json();
  assert(q.ok !== false, JSON.stringify(q));
  const before = { i: of('invoice').length, p: of('payment').length };
  const r = await (await A('/orders/' + id, { payment: 'full' })).json();
  assert(r.books.state === 'done', JSON.stringify(r.books));
  const inv = of('invoice').slice(before.i);
  assert(inv.length === 1 && inv[0].body.LinkedTxn[0].TxnType === 'Estimate', 'invoice from the estimate ' + JSON.stringify(inv));
  const quote = await db.prepare('SELECT id, qbo_invoice_paid FROM quotes WHERE order_id = ?').bind(id).first();
  assert(quote.qbo_invoice_paid === 1, 'quote not flagged paid');
  // the old button on the quote must not pay it a second time
  await A('/quotes/' + quote.id + '/paid', { how: 'cash' });
  assert(of('invoice').length === before.i + 1 && of('payment').length === before.p + 1, 'paid twice');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await mf.dispose();
process.exit(fail ? 1 : 0);
