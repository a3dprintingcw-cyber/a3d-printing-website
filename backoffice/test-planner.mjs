// The print planner: plates spread over printers, the clock walked forward,
// beds that wait for the morning, the due date verdict and the stock check.
import { Miniflare } from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planPrint, dueVerdict, awake, readInputs, summary, DEFAULT_PRINTERS } from './src/planner.js';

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

// Curaçao is UTC-4: 01:10 on the 24th is 05:10Z.
const six = ['Ben', 'Fred', 'Simba', 'Audy', 'Chevy', 'Rifford'];
const base = { qty: 100, perPlate: 17, plateMinutes: 95, printers: six, start: '2026-12-24T05:10:00.000Z', nights: false, changeover: 10, gramsEach: 4 };

await t('100 keychains, 17 a plate, six printers: one round, done 95 minutes later', async () => {
  const p = planPrint(base);
  assert(p.plates === 6 && p.printers.length === 6 && p.idle.length === 0, JSON.stringify(p.printers));
  assert(p.schedule.reduce((a, x) => a + x.pieces, 0) === 100 && p.schedule[5].pieces === 15, 'pieces');
  assert(p.finish === '2026-12-24T06:45:00.000Z' && p.finishDay === '2026-12-24', p.finish);
  assert(p.steps.length === 1 && p.steps[0].printers.length === 6 && p.steps[0].pieces === 100, JSON.stringify(p.steps));
  assert(p.schedule[5].minutes < 95 && p.grams === 420 && !p.waitsForMorning, JSON.stringify(p.schedule[5]));
  assert(/100 pieces, 6 plates on 6 printers, done about Thu 24 Dec 02:45/.test(summary(p)), summary(p));
});

await t('a printer that is not needed stays idle, and starting at 1am is allowed', async () => {
  const p = planPrint({ ...base, qty: 30 });
  assert(p.plates === 2 && p.idle.length === 4 && p.schedule[0].start === base.start, JSON.stringify(p));
});

await t('beds are not cleared at night: the third round waits for 07:00', async () => {
  // 20:00 local start, 2 printers, 2 h plates: 20:00, 22:10, then 00:20 is asleep.
  const inp = { qty: 60, perPlate: 10, plateMinutes: 120, printers: ['Ben', 'Fred'], start: '2026-12-24T00:00:00.000Z', nights: false, changeover: 10 };
  const p = planPrint(inp);
  assert(p.plates === 6 && p.waitsForMorning, 'plates');
  assert(p.schedule[2].start === '2026-12-24T02:10:00.000Z', p.schedule[2].start);
  assert(p.schedule[4].start === '2026-12-24T11:00:00.000Z' && p.finish === '2026-12-24T13:00:00.000Z', p.schedule[4].start + ' ' + p.finish);
  const n = planPrint({ ...inp, nights: true });
  assert(n.schedule[4].start === '2026-12-24T04:20:00.000Z' && !n.waitsForMorning, n.schedule[4].start);
  assert(awake(Date.parse('2026-12-24T03:30:00Z')) === Date.parse('2026-12-24T11:00:00Z'), 'late evening wakes next morning');
  assert(awake(Date.parse('2026-12-24T16:00:00Z')) === Date.parse('2026-12-24T16:00:00Z'), 'daytime is untouched');
});

await t('the due date: before is safe, the day itself is tight, after is late', async () => {
  const p = planPrint(base);
  assert(dueVerdict(p, '2026-12-25').state === 'ok' && dueVerdict(p, '2026-12-24').state === 'tight'
    && dueVerdict(p, '2026-12-23').state === 'late' && dueVerdict(p, null).state === 'nodate');
});

await t('inputs: quantity falls back to the order, nonsense is refused in plain words', async () => {
  const ok = readInputs({ per_plate: '17', plate_minutes: 95, printers: ['Ben', 'Nobody'] }, { quantity: '100 pcs' }, DEFAULT_PRINTERS);
  assert(ok.qty === 100 && ok.printers.length === 1 && ok.changeover === 10 && ok.start === null, JSON.stringify(ok));
  assert(readInputs({ per_plate: 17 }, { quantity: '100' }, DEFAULT_PRINTERS).error, 'no time');
  assert(readInputs({ plate_minutes: 9 }, { quantity: '' }, DEFAULT_PRINTERS).error, 'no qty');
  assert(readInputs({ per_plate: 5, plate_minutes: 9 }, { quantity: '3' }, DEFAULT_PRINTERS).printers.length === 7, 'all printers by default');
});

const order = await (await A('/orders', { name: 'Mi Mojito & More', product: 'Keychains', quantity: '100', price: '371', due_date: '2026-12-24' })).json();

await t('the route: nothing saved yet, printers fall back to the built in list', async () => {
  const d = await (await A('/orders/' + order.id + '/plan')).json();
  assert(d.plan === null && d.inputs === null && d.qty === 100 && d.printers.length === 7 && d.stock.state === 'nojob', JSON.stringify(d));
  assert((await A('/orders/999/plan')).status === 404);
});

await t('the route: printers come from the Stock Room, a plan is saved and written in the history', async () => {
  for (const [i, n] of ['Ben', 'Fred', 'Groovy'].entries()) {
    await stock.prepare("INSERT INTO printers (id, name, ams, sort, updated_at) VALUES (?, ?, ?, ?, 'x')").bind('p' + i, n, n === 'Groovy' ? 0 : 1, i).run();
  }
  const bad = await A('/orders/' + order.id + '/plan', { per_plate: 17 });
  assert(bad.status === 400 && /how long/i.test((await bad.json()).error));
  const pre = await (await A('/orders/' + order.id + '/plan', { per_plate: 17, plate_minutes: 95, preview: true })).json();
  assert(pre.plan.plates === 6 && pre.plan.printers.length === 3);
  assert((await (await A('/orders/' + order.id + '/plan')).json()).plan === null, 'a preview is not kept');
  const d = await (await A('/orders/' + order.id + '/plan', { per_plate: 17, plate_minutes: 95, printers: ['Ben', 'Fred'], grams_each: '4,2', start: '2026-12-24T05:10:00Z', nights: true })).json();
  assert(d.plan.plates === 6 && d.plan.printers.length === 2 && d.plan.grams === 441 && d.verdict.state === 'tight', JSON.stringify(d.plan.printers) + d.verdict.state);
  const again = await (await A('/orders/' + order.id + '/plan')).json();
  assert(again.plan.finish === d.plan.finish && again.inputs.printers.join() === 'Ben,Fred', 'saved plan reads the same');
  const ev = await db.prepare("SELECT detail FROM order_events WHERE order_id = ? AND detail LIKE 'Print plan:%'").bind(order.id).first();
  assert(ev && /6 plates on 2 printers/.test(ev.detail), JSON.stringify(ev));
});

await t('the stock check: only what is picked on the Stock Room job, with the job waste on filament', async () => {
  await A('/orders/' + order.id, { status: 'approved' });
  assert((await (await A('/orders/' + order.id + '/plan')).json()).stock.state === 'nopicks');
  await stock.prepare("INSERT INTO items (id, name, cat, unit, qty, created_at, updated_at) VALUES ('pla-w', 'PLA Basic Jade White', 'filament', 'g', 400, 'x', 'x'), ('ring', 'Small ring', 'ring-s', 'pcs', 250, 'x', 'x')").run();
  await stock.prepare('UPDATE jobs SET lines = ? WHERE id = ?').bind('[{"item_id":"pla-w","per":4},{"item_id":"ring","per":1}]', 'bo-' + order.id).run();
  const s = (await (await A('/orders/' + order.id + '/plan')).json()).stock;
  assert(s.state === 'checked' && !s.enough && s.lines[0].need === 420 && s.lines[0].short === 20 && s.lines[1].need === 100 && s.lines[1].short === 0, JSON.stringify(s));
});

await t('clearing the plan, and a sold printer dropping out of a saved one', async () => {
  await stock.prepare("DELETE FROM printers WHERE name = 'Fred'").run();
  const d = await (await A('/orders/' + order.id + '/plan')).json();
  assert(d.inputs.printers.join() === 'Ben' && d.plan.printers.length === 1, JSON.stringify(d.inputs));
  const c = await (await A('/orders/' + order.id + '/plan', { clear: true })).json();
  assert(c.plan === null && (await (await A('/orders/' + order.id + '/plan')).json()).plan === null);
});

await t('the time calculator: no order, nothing saved, 500 keychains at 15 a plate and 4 hours', async () => {
  const g = await (await A('/plan')).json();
  assert(g.plan === null && g.printers.length >= 1, JSON.stringify(g));
  await stock.prepare("INSERT INTO printers (id, name, ams, sort, updated_at) VALUES ('q1', 'Simba', 1, 5, 'x'), ('q2', 'Audy', 1, 6, 'x')").run();
  const bad = await A('/plan', { per_plate: 15, plate_minutes: 240 });
  assert(bad.status === 400 && /how many pieces/i.test((await bad.json()).error), 'needs a quantity');
  const d = await (await A('/plan', { qty: 500, per_plate: 15, plate_minutes: 240, nights: true, start: '2026-12-24T12:00:00Z' })).json();
  // 34 plates (33 full, one of 5) over 4 printers: 9 rounds, the last one short.
  assert(d.plan.plates === 34 && d.plan.printers.length === 4 && d.plan.schedule[33].pieces === 5, JSON.stringify(d.plan.printers));
  assert(d.plan.printerHours > 132 && d.plan.printerHours < 136, 'printing time ' + d.plan.printerHours);
  assert(d.plan.elapsedMinutes === 8 * 250 + 240, 'on the clock ' + d.plan.elapsedMinutes);
  const one = await (await A('/plan', { qty: 500, per_plate: 15, plate_minutes: 240, nights: true, printers: ['Ben'], start: '2026-12-24T12:00:00Z' })).json();
  assert(one.plan.elapsedMinutes > 33 * 250 && one.plan.printers.length === 1, 'one printer ' + one.plan.elapsedMinutes);
  const ten = await (await A('/plan', { qty: 500, per_plate: 15, plate_minutes: 240, nights: true, extra_printers: 6, start: '2026-12-24T12:00:00Z' })).json();
  assert(ten.plan.printers.length === 10 && ten.plan.printers[9].name === 'Extra 6' && ten.plan.elapsedMinutes < d.plan.elapsedMinutes, 'ten printers ' + ten.plan.elapsedMinutes);
  assert((await db.prepare("SELECT COUNT(*) n FROM order_events WHERE detail LIKE 'Print plan:%'").first()).n === 1, 'the calculator writes no history');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await mf.dispose();
process.exit(fail ? 1 : 0);
