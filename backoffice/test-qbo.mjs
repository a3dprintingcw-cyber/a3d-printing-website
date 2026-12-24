// QuickBooks flows against a fake Intuit, so nothing real is touched:
// quote -> estimate -> invoice on request -> paid records the payment once.
import { Miniflare } from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const calls = [];
const mf = new Miniflare({
  modules: true,
  modulesRoot: HERE,
  modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  scriptPath: path.join(HERE, 'test-harness.js'),
  compatibilityDate: '2026-08-06',
  d1Databases: { DB: 'a3d' },
  r2Buckets: { FILES: 'a3d-uploads' },
  bindings: { ADMIN_EMAIL: 'a3dprinting.cw@gmail.com', BUSINESS_NAME: 'A3D Printing', CURRENCY: 'XCG',
    PUBLIC_ORIGIN: 'https://a3dprinting.com', MAX_UPLOAD_MB: '50', SENTOO_MODE: 'mock', SENTOO_BASE: 'https://x' },
  outboundService: async (req) => {
    const u = new URL(req.url);
    const p = u.pathname.replace(/^\/v3\/company\/[^/]+/, '');
    const body = req.method === 'POST' ? await req.text() : '';
    calls.push({ method: req.method, p, body });
    const j = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
    if (p.endsWith('/pdf')) return new Response(new Uint8Array([37, 80, 68, 70, 45, 49]), { headers: { 'content-type': 'application/pdf' } });
    if (p === '/query' && /TaxRate/.test(u.search)) return j({ QueryResponse: { TaxRate: [{ Id: 'r6', RateValue: 6 }, { Id: 'r0', RateValue: 0 }] } });
    if (p === '/query' && /TaxCode/.test(u.search)) return j({ QueryResponse: { TaxCode: [
      { Id: 'OB', Name: 'OB 6%', SalesTaxRateList: { TaxRateDetail: [{ TaxRateRef: { value: 'r6' } }] } },
      { Id: 'EX', Name: 'Exempt', SalesTaxRateList: { TaxRateDetail: [{ TaxRateRef: { value: 'r0' } }] } }] } });
    if (p === '/query' && /from%20Account/.test(u.search) && !/Name%20%3D/.test(u.search)) return j({ QueryResponse: { Account: [
      { Id: 'a80', Name: 'Supplies', AccountType: 'Expense' }, { Id: 'b1', Name: 'MCB', AccountType: 'Bank' }] } });
    if (p === '/query') return j({ QueryResponse: {} });
    if (p === '/vendor') return j({ Vendor: { Id: 'v1', DisplayName: 'Jose' } });
    if (p === '/account') return j({ Account: { Id: 'cc9', Name: 'Owed to Jose' } });
    if (p === '/purchase') return j({ Purchase: { Id: 'pu1', TotalAmt: 300 } });
    if (p === '/transfer') return j({ Transfer: { Id: 't1' } });
    if (p === '/bill') return j({ Bill: { Id: 'bl1', TotalAmt: 300, Balance: 300 } });
    if (p === '/billpayment') return j({ BillPayment: { Id: 'bp1' } });
    if (p === '/preferences') return j({ Preferences: { SalesFormsPrefs: { DefaultCustomerMessage: 'Pay to MCB account TEST-BANK-LINE, A3D Printing' } } });
    if (p === '/customer') return j({ Customer: { Id: 'c1' } });
    if (p === '/estimate' && req.method === 'POST') return j({ Estimate: { Id: 'e1', DocNumber: '1001' } });
    if (p === '/estimate/e1') return j({ Estimate: { CustomerRef: { value: 'c1' }, Line: [{ DetailType: 'SalesItemLineDetail', Amount: 250, Description: 'Coasters', SalesItemLineDetail: {} }] } });
    if (p === '/invoice') return j({ Invoice: { Id: 'i1', DocNumber: '2001', TotalAmt: 265 } });
    if (p === '/payment') return j({ Payment: { Id: 'p1' } });
    return j({});
  },
});
const db = await mf.getD1Database('DB');
for (const file of fs.readdirSync(path.join(HERE, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(HERE, 'migrations', file), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  for (const stmt of sql.split(';').map((x) => x.trim()).filter(Boolean)) await db.exec(stmt.replace(/\s+/g, ' '));
}
for (const [k, v] of Object.entries({ qbo_client_id: 'id', qbo_client_secret: 's', qbo_refresh_token: 'r', qbo_realm_id: '9',
  qbo_access_token: 'tok', qbo_access_expires: String(Date.now() + 3600e3), tax_rate_pct: '6' })) {
  await db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, v).run();
}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok  ', name); pass++; } catch (e) { console.log('  FAIL', name, '::', e.message); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const A = (p, opts = {}) => mf.dispatchFetch('https://a3dprinting.com/api/admin' + p, opts);
const post = (p, b) => A(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) });

const order = await (await post('/orders', { name: 'Marco', product: 'Coasters', quantity: '25', source: 'whatsapp' })).json();
let quoteId;

await t('a quote makes a QuickBooks estimate and its PDF comes back', async () => {
  const q = await (await post(`/orders/${order.id}/quote`, { lines: [{ description: 'Coasters', qty: 25, unit_cents: 1000 }] })).json();
  quoteId = q.quote.id;
  assert(calls.some((c) => c.p === '/estimate' && c.method === 'POST'), 'no estimate created');
  const r = await A(`/quotes/${quoteId}/pdf`);
  assert(r.status === 200 && r.headers.get('content-type') === 'application/pdf', 'pdf status ' + r.status);
  assert(r.headers.get('x-doc-number') === '1001', 'number ' + r.headers.get('x-doc-number'));
  assert((await A(`/quotes/${quoteId}/pdf?doc=invoice`)).status === 400, 'invoice pdf before invoice exists');
});

await t('an invoice on request is created once and not marked paid', async () => {
  const a = await (await post(`/quotes/${quoteId}/invoice`)).json();
  assert(a.ok && a.invoice.number === '2001', JSON.stringify(a));
  const b = await (await post(`/quotes/${quoteId}/invoice`)).json();
  assert(b.invoice.existed, 'second call made a new invoice');
  assert(calls.filter((c) => c.p === '/invoice').length === 1, 'invoice posted twice');
  assert(!calls.some((c) => c.p === '/payment'), 'payment recorded before anyone paid');
  const r = await A(`/quotes/${quoteId}/pdf?doc=invoice`);
  assert(r.status === 200 && r.headers.get('x-doc-number') === '2001', 'invoice pdf ' + r.status);
});

await t('marking it paid records the payment on that same invoice, once', async () => {
  await post(`/quotes/${quoteId}/paid`, { how: 'cash' });
  const pays = calls.filter((c) => c.p === '/payment');
  assert(pays.length === 1, 'payments ' + pays.length);
  const body = JSON.parse(pays[0].body);
  assert(body.TotalAmt === 265 && body.Line[0].LinkedTxn[0].TxnId === 'i1', pays[0].body);
  assert(calls.filter((c) => c.p === '/invoice').length === 1, 'a second invoice was made');
  await post(`/quotes/${quoteId}/paid`, { how: 'cash again' });
  assert(calls.filter((c) => c.p === '/payment').length === 1, 'paid twice');
});

await t('an invoice made the old way (already paid) is never paid again', async () => {
  const o = await (await post('/orders', { name: 'Old' })).json();
  const q = await (await post(`/orders/${o.id}/quote`, { lines: [{ description: 'Sign', qty: 1, unit_cents: 5000 }] })).json();
  await db.prepare("UPDATE quotes SET qbo_invoice_id = 'old', qbo_invoice_no = '1', qbo_invoice_paid = 1 WHERE id = ?").bind(q.quote.id).run();
  const before = calls.filter((c) => c.p === '/payment').length;
  await post(`/quotes/${q.quote.id}/paid`, {});
  assert(calls.filter((c) => c.p === '/payment').length === before, 'old paid invoice paid again');
});

await t('a quote without OB goes in as out of scope of tax, OB quotes carry OB', async () => {
  await db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('qbo_tax_code', 'OB')").run();
  const o = await (await post('/orders', { name: 'Private Person' })).json();
  const before = calls.filter((c) => c.p === '/estimate' && c.method === 'POST').length;
  await post(`/orders/${o.id}/quote`, { lines: [{ description: 'Bat', qty: 1, unit_cents: 2750 }], tax: false });
  const est = calls.filter((c) => c.p === '/estimate' && c.method === 'POST');
  assert(est.length === before + 1, 'no estimate');
  const estBody = JSON.parse(est[est.length - 1].body);
  const line = estBody.Line[0];
  assert(!line.SalesItemLineDetail.TaxCodeRef && estBody.GlobalTaxCalculation === 'NotApplicable', JSON.stringify(estBody));
  const o2 = await (await post('/orders', { name: 'Company NV' })).json();
  await post(`/orders/${o2.id}/quote`, { lines: [{ description: 'Keychains', qty: 100, unit_cents: 300 }], tax: true });
  const est2 = calls.filter((c) => c.p === '/estimate' && c.method === 'POST');
  const line2 = JSON.parse(est2[est2.length - 1].body).Line[0];
  assert(line2.SalesItemLineDetail.TaxCodeRef.value === 'OB', JSON.stringify(line2));
});

await t("the estimate keeps Adrian's default message (bank details) and adds our reference under it", async () => {
  const est = calls.filter((c) => c.p === '/estimate' && c.method === 'POST');
  const memo = JSON.parse(est[est.length - 1].body).CustomerMemo.value;
  assert(memo.startsWith('Pay to MCB account TEST-BANK-LINE') && /A3D reference A3D-\d{4}$/.test(memo), memo);
});

await t('a statement becomes a bill for the vendor, and money paid back is recorded against it', async () => {
  const r = await post('/qbo/bill', { vendor: 'Jose', date: '2026-11-30', ref: 'Afrekening 202611',
    lines: [{ description: 'Filament', amount: 200, account: 'Supplies' }, { description: 'Shipping', amount: 100, account: 'a80' }],
    payments: [{ date: '2026-12-01', amount: 50, bank: 'MCB' }] });
  const j = await r.json();
  assert(r.status === 200 && j.bill.id === 'bl1' && j.payments.length === 1, JSON.stringify(j));
  const bill = JSON.parse(calls.filter((c) => c.p === '/bill').pop().body);
  assert(bill.VendorRef.value === 'v1' && bill.Line.length === 2 && bill.Line[0].AccountBasedExpenseLineDetail.AccountRef.value === 'a80', JSON.stringify(bill));
  const pay = JSON.parse(calls.filter((c) => c.p === '/billpayment').pop().body);
  assert(pay.Line[0].LinkedTxn[0].TxnId === 'bl1' && pay.CheckPayment.BankAccountRef.value === 'b1', JSON.stringify(pay));
  const bad = await post('/qbo/bill', { vendor: 'Jose', date: '2026-11-30', lines: [{ description: 'x', amount: 5, account: 'Nope' }] });
  assert(bad.status === 400, 'unknown account should fail');
});

await t('on Simple Start a statement goes in as expenses on an owed account, and paying back is a transfer into it', async () => {
  const r = await post('/qbo/expense', { vendor: 'Jose', date: '2026-11-30', ref: 'Afrekening 202611',
    lines: [{ description: 'Filament', amount: 300, account: 'Supplies' }], payments: [{ date: '2026-12-01', amount: 50, bank: 'MCB' }] });
  const j = await r.json();
  assert(r.status === 200 && j.expense.id === 'pu1' && j.owed_account.id === 'cc9', JSON.stringify(j));
  const pu = JSON.parse(calls.filter((c) => c.p === '/purchase').pop().body);
  assert(pu.AccountRef.value === 'cc9' && pu.EntityRef.value === 'v1' && pu.Line[0].AccountBasedExpenseLineDetail.AccountRef.value === 'a80', JSON.stringify(pu));
  const tr = JSON.parse(calls.filter((c) => c.p === '/transfer').pop().body);
  assert(tr.FromAccountRef.value === 'b1' && tr.ToAccountRef.value === 'cc9' && tr.Amount === 50, JSON.stringify(tr));
});

await t('a share of a shared order becomes its own invoice for that customer, with OB, and the order logs it', async () => {
  const o = await (await post('/orders', { name: 'Padel Curacao' })).json();
  const r = await post('/qbo/split-invoice', { order_ref: o.ref, customer: 'Just Padel', lines: [{ description: 'Trophy', qty: 4, unit_cents: 2500 }] });
  const j = await r.json();
  assert(r.status === 200 && j.invoice.number && j.pdf_b64, JSON.stringify(j).slice(0, 200));
  const inv = JSON.parse(calls.filter((c) => c.p === '/invoice').pop().body);
  assert(inv.Line[0].SalesItemLineDetail.TaxCodeRef.value === 'OB' && inv.Line[0].SalesItemLineDetail.Qty === 4, JSON.stringify(inv));
});

await t('a sale without OB, when QuickBooks has only the OB code, goes in as out of scope of tax', async () => {
  const o = await (await post('/orders', { name: 'Fuego' })).json();
  const r = await post('/qbo/split-invoice', { order_ref: o.ref, customer: 'Fuego', tax: false, lines: [{ description: 'Keychain', qty: 20, unit_cents: 500 }] });
  assert(r.status === 200, await r.text());
  const inv = JSON.parse(calls.filter((c) => c.p === '/invoice').pop().body);
  assert(inv.GlobalTaxCalculation === 'NotApplicable' && !inv.Line[0].SalesItemLineDetail.TaxCodeRef, JSON.stringify(inv));
});

await t('an invoice made on a job already on the board keeps it on the board, and the order hands back its PDF', async () => {
  const o = await (await post('/orders', { name: 'Kolorido' })).json();
  await post('/orders/' + o.id, { status: 'printing' });
  const none = await A('/orders/' + o.id + '/invoice.pdf');
  assert(none.status === 404, 'expected 404 before an invoice exists, got ' + none.status);
  const q = await (await post('/orders/' + o.id + '/quote', { lines: [{ description: 'Chalk box', qty: 16, unit_cents: 2000 }], withPaymentLink: false, keepStatus: true })).json();
  assert(q.ok && q.quote.total_cents === 33920, JSON.stringify(q).slice(0, 200));
  const inv = await post('/quotes/' + q.quote.id + '/invoice');
  assert(inv.status === 200, await inv.text());
  const d = await (await A('/orders/' + o.id)).json();
  assert(d.order.status === 'printing', 'status became ' + d.order.status);
  const pdf = await A('/orders/' + o.id + '/invoice.pdf');
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  assert(pdf.status === 200 && pdf.headers.get('content-type') === 'application/pdf' && bytes[0] === 37, 'pdf ' + pdf.status);
  assert(/Invoice 2001 Kolorido\.pdf/.test(pdf.headers.get('content-disposition')), pdf.headers.get('content-disposition'));
});

await t('a quote built the normal way still moves the order to quoted', async () => {
  const o = await (await post('/orders', { name: 'Quote Only' })).json();
  await post('/orders/' + o.id + '/quote', { lines: [{ description: 'Coaster', qty: 1, unit_cents: 1000 }], withPaymentLink: false });
  const d = await (await A('/orders/' + o.id)).json();
  assert(d.order.status === 'quoted', 'status is ' + d.order.status);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await mf.dispose();
process.exit(fail ? 1 : 0);
