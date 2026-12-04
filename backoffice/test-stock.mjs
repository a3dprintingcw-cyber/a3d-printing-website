// Back office <-> Stock Room: a confirmed order becomes a Stock Room job, and a
// job marked Done there moves the order to ready. Uses the real Stock Room schema.
import { Miniflare } from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jobFor } from './src/stocklink.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const mf = new Miniflare({
  modules: true, modulesRoot: HERE, modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  scriptPath: path.join(HERE, 'test-harness.js'), compatibilityDate: '2026-08-06',
  d1Databases: { DB: 'a3d', STOCK_DB: 'a3d-stock' }, r2Buckets: { FILES: 'a3d-uploads' },
  bindings: { ADMIN_EMAIL: 'a3dprinting.cw@gmail.com', BUSINESS_NAME: 'A3D Printing', CURRENCY: 'XCG', PUBLIC_ORIGIN: 'https://a3dprinting.com', MAX_UPLOAD_MB: '50', SENTOO_MODE: 'mock', SENTOO_BASE: 'https://x' },
});
const db = await mf.getD1Database('DB');
const stock = await mf.getD1Database('STOCK_DB');
const run = async (d, sqlText) => {
  const sql = sqlText.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  for (const stmt of sql.split(';').map((x) => x.trim()).filter(Boolean)) await d.exec(stmt.replace(/\s+/g, ' '));
};
for (const file of fs.readdirSync(path.join(HERE, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) await run(db, fs.readFileSync(path.join(HERE, 'migrations', file), 'utf8'));
await run(stock, fs.readFileSync(path.join(HERE, 'test-fixtures/stock-schema.sql'), 'utf8'));

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok  ', name); pass++; } catch (e) { console.log('  FAIL', name, '::', e.message); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const A = (p, b) => mf.dispatchFetch('https://a3dprinting.com/api/admin' + p, b ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {});

await t('the job: price per piece before OB, quantity and weighed grams', async () => {
  const j = jobFor({ id: 24, ref: 'A3D-0024', quantity: '100', price_cents: 31800, due_date: '2026-12-11' }, { product: 'A+ NFC keychains' });
  assert(j.id === 'bo-24' && j.qty === 100 && j.price_each === 3 && j.title === 'A3D-0024 A+ NFC keychains', JSON.stringify(j));
  const k = jobFor({ id: 23, ref: 'A3D-0023', price_cents: 31535 }, { grams: [342.49, 237.37, null] });
  assert(k.qty === 1 && k.price_each === 297.5 && /342 g \+ 237 g = 580 g/.test(k.notes), JSON.stringify(k));
});

const order = await (await A('/orders', { name: 'A+', company: 'A+', product: 'A+ NFC keychains', quantity: '100', price: '318', due_date: '2026-12-11' })).json();

await t('confirming an order creates one Stock Room job with its customer', async () => {
  await A('/orders/' + order.id, { status: 'approved' });
  await A('/orders/' + order.id, { status: 'approved' });
  const jobs = (await stock.prepare('SELECT * FROM jobs').all()).results;
  assert(jobs.length === 1 && jobs[0].id === 'bo-' + order.id && jobs[0].status === 'printing' && jobs[0].qty === 100 && jobs[0].due === '2026-12-11', JSON.stringify(jobs));
  const c = await stock.prepare('SELECT name FROM customers WHERE id = ?').bind(jobs[0].customer_id).first();
  assert(c && c.name === 'A+', JSON.stringify(c));
});

await t("Adrian's filament picks in the Stock Room survive a later update", async () => {
  await stock.prepare("UPDATE jobs SET lines = ? WHERE id = ?").bind('[{"item_id":"pla-black","per":3}]', 'bo-' + order.id).run();
  await A('/orders/' + order.id, { status: 'printing' });
  const j = await stock.prepare('SELECT lines FROM jobs WHERE id = ?').bind('bo-' + order.id).first();
  assert(/pla-black/.test(j.lines), j.lines);
});

await t('a job marked Done in the Stock Room moves the order to ready', async () => {
  await stock.prepare("UPDATE jobs SET status = 'done' WHERE id = ?").bind('bo-' + order.id).run();
  const w = await mf.getWorker();
  await w.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() });
  await new Promise((r) => setTimeout(r, 500));
  const o = await db.prepare('SELECT status FROM orders WHERE id = ?').bind(order.id).first();
  assert(o.status === 'ready', o.status);
  const ev = await db.prepare("SELECT detail FROM order_events WHERE order_id = ? AND detail LIKE '%Stock Room%'").bind(order.id).first();
  assert(ev, 'no event');
});

await t('a lost order cancels its job; an order without STOCK_DB still works', async () => {
  const o2 = await (await A('/orders', { name: 'Walk In' })).json();
  await A('/orders/' + o2.id, { status: 'approved' });
  await A('/orders/' + o2.id, { status: 'lost' });
  const j = await stock.prepare('SELECT status FROM jobs WHERE id = ?').bind('bo-' + o2.id).first();
  assert(j.status === 'cancelled', j.status);
  const { pushJob } = await import('./src/stocklink.js');
  assert(await pushJob({}, 1) === 'no stock db');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await mf.dispose();
process.exit(fail ? 1 : 0);
