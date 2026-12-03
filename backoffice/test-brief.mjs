// The morning brief: what it says, and that it goes out once per weekday at 8.
import { buildBrief, maybeSendBrief, localParts } from './src/brief.js';

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok  ', name); pass++; } catch (e) { console.log('  FAIL', name, '::', e.message); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const rows = [
  { ref: 'A3D-0001', customer_name: 'Late Larry', status: 'printing', due_date: '2026-12-02', notes: 'Order: Coasters', quantity: '25' },
  { ref: 'A3D-0002', customer_name: 'Today Tina', status: 'new', due_date: '2026-12-03' },
  { ref: 'A3D-0003', customer_name: 'Week Will', status: 'approved', due_date: '2026-12-08' },
  { ref: 'A3D-0004', customer_name: 'Far Fred', status: 'new', due_date: '2027-01-20' },
  { ref: 'A3D-0005', customer_name: 'Ready Rita', status: 'ready', price_cents: 10000, payment: 'half' },
  { ref: 'A3D-0006', customer_name: 'Owing Omar', status: 'delivered', price_cents: 5000 },
];

await t('the brief sorts orders into late, today, this week, ready and unpaid', async () => {
  const b = buildBrief(rows, '2026-12-03');
  assert(/1 late/.test(b.title) && /1 due today/.test(b.title) && /1 ready/.test(b.title) && /2 unpaid/.test(b.title), b.title);
  assert(/LATE\nA3D-0001 Late Larry, 25x Coasters \(was due 2026-12-02\)/.test(b.body), b.body);
  assert(/DUE TODAY\nA3D-0002/.test(b.body) && /THIS WEEK\nA3D-0003 Week Will, 2026-12-08/.test(b.body), b.body);
  assert(!/Far Fred/.test(b.body), 'next month should not be in the brief');
  assert(/XCG 100\.00 known/.test(b.body), 'owed should be 50 (half of 100) + 50: ' + b.body);
  assert(/A3D-0005 Ready Rita, half paid/.test(b.body), b.body);
  assert(!/—/.test(b.body + b.title), 'no em dashes');
});

await t('an empty day sends nothing', async () => {
  assert(buildBrief([], '2026-12-03') === null);
  assert(buildBrief([rows[3]], '2026-12-03') === null, 'an order due next month alone is not worth a push');
});

await t('it goes out once on a weekday from 08:00 Curaçao time, never at the weekend', async () => {
  const store = new Map();
  const DB = { prepare: (sql) => ({ bind: (...a) => ({
    first: async () => (/SELECT/.test(sql) && store.has(a[0])) ? { value: store.get(a[0]) } : null,
    run: async () => { if (/DELETE/.test(sql)) store.delete(a[0]); else if (/INSERT/.test(sql)) store.set(a[0], a[1]); },
  }) }) };
  const env = { DB };
  const sent = [];
  const deps = { loadRows: async () => rows, notify: async (m) => { sent.push(m); return 1; } };
  const at = (iso) => Date.parse(iso);
  assert(localParts(at('2026-12-03T12:00:00Z')).hour === 8, 'Curaçao is UTC-4');
  assert(await maybeSendBrief(env, at('2026-12-03T11:55:00Z'), deps) === 'not now', '07:55 too early');
  assert(await maybeSendBrief(env, at('2026-12-03T12:00:00Z'), deps) === 'sent', 'should send at 08:00');
  assert(await maybeSendBrief(env, at('2026-12-03T12:05:00Z'), deps) === 'already sent', 'sent twice');
  assert(await maybeSendBrief(env, at('2026-12-05T12:00:00Z'), deps) === 'not now', 'Saturday');
  assert(await maybeSendBrief(env, at('2026-12-04T12:10:00Z'), deps) === 'sent', 'Friday');
  assert(sent.length === 2 && sent[0].url === '/admin', JSON.stringify(sent.map((s) => s.title)));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
