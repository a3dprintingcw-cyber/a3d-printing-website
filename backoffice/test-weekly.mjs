// The Friday money report: what it says, and that it goes out once on Friday at 17:00.
import { buildWeekly, maybeSendWeekly } from './src/weekly.js';

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok  ', name); pass++; } catch (e) { console.log('  FAIL', name, '::', e.message); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const now = Date.parse('2026-12-04T21:00:00Z'); // Friday 17:00 Curaçao
const data = {
  orders: [
    { ref: 'A3D-0023', name: 'Cindy Eman', what: 'Pottery tools', value: 31535, received: 0, status: 'approved', created_at: '2026-12-03 19:35:00' },
    { ref: 'A3D-0024', name: 'A+', what: 'A+ NFC keychains', value: 31800, received: 31800, status: 'delivered', created_at: '2026-12-04 15:19:00' },
    { ref: 'A3D-0010', name: 'Old Client', what: 'Signs', value: 5000, received: 2500, status: 'delivered', created_at: '2026-10-01 10:00:00' },
    { ref: 'A3D-0011', name: 'Lost Lou', what: 'Signs', value: 9999, received: 0, status: 'lost', created_at: '2026-12-02 10:00:00' },
  ],
  payments: [
    { at: '2026-12-04 16:00:00', cents: 31800, ref: 'A3D-0024', name: 'A+', what: 'A+ NFC keychains' },
    { at: '2026-11-01 16:00:00', cents: 2500, ref: 'A3D-0010', name: 'Old Client', what: 'Signs' },
  ],
};

await t('the report adds up the week: in, new orders, owed, best seller', async () => {
  const r = buildWeekly(data, now);
  assert(r.totals.in === 31800, 'in ' + r.totals.in);
  assert(r.totals.newOrders === 2 && r.totals.booked === 63335, JSON.stringify(r.totals));
  assert(r.totals.owed === 31535 + 2500, 'owed ' + r.totals.owed);
  assert(/CAME IN: XCG 318\.00\nA3D-0024 A\+, XCG 318\.00/.test(r.body), r.body);
  assert(/STILL OWED: XCG 340\.35\nA3D-0023 Cindy Eman, XCG 315\.35/.test(r.body), r.body);
  assert(/BEST SELLER: A\+ NFC keychains/.test(r.body), r.body);
  assert(!/Lost Lou/.test(r.body), 'lost orders are not owed');
  assert(r.title === 'Your week: XCG 318.00 in, XCG 340.35 owed', r.title);
  assert(!/—/.test(r.title + r.body), 'no em dashes');
});

await t('a quiet week still reports, with nothing made up', async () => {
  const r = buildWeekly({ orders: [], payments: [] }, now);
  assert(r.title === 'Your week: XCG 0.00 in' && /NEW ORDERS: 0/.test(r.body), r.title + ' / ' + r.body);
});

await t('it goes out once on Friday from 17:00 Curaçao time, and not on other days', async () => {
  const store = new Map();
  const DB = { prepare: (sql) => ({ bind: (...a) => ({
    first: async () => (/SELECT/.test(sql) && store.has(a[0])) ? { value: store.get(a[0]) } : null,
    run: async () => { if (/DELETE/.test(sql)) store.delete(a[0]); else if (/INSERT/.test(sql)) store.set(a[0], a[1]); },
  }) }) };
  const sent = [];
  const deps = { loadMoney: async () => data, notify: async (m) => { sent.push(m); return 1; } };
  assert(await maybeSendWeekly({ DB }, Date.parse('2026-12-04T20:55:00Z'), deps) === 'not now', '16:55');
  assert(await maybeSendWeekly({ DB }, now, deps) === 'sent');
  assert(await maybeSendWeekly({ DB }, now + 300e3, deps) === 'already sent');
  assert(await maybeSendWeekly({ DB }, Date.parse('2026-12-03T21:00:00Z'), deps) === 'not now', 'Thursday');
  assert(sent.length === 1 && sent[0].url === '/admin');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
