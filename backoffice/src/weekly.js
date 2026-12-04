// The Friday money report: one push to Adrian's phone, Friday 17:00 Curaçao
// time, through our own Web Push. Built from the same order and payment rows
// as the Money tab, so the two never disagree.

import { getSetting, setSetting } from './settings.js';
import { localParts } from './brief.js';

export const REPORT_HOUR = 17;
const money = (c) => 'XCG ' + (c / 100).toFixed(2);
const DAY = 864e5;

/**
 * Pure: { orders, payments } in (the Money tab's shapes), a report out.
 * orders: { ref, name, what, value, received, status, created_at }
 * payments: { at, cents, ref, name, what }
 */
export function buildWeekly({ orders, payments }, nowMs) {
  const since = nowMs - 7 * DAY;
  const t = (iso) => Date.parse(String(iso || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(iso)) ? '' : 'Z'));
  const inWeek = (iso) => { const v = t(iso); return v >= since && v <= nowMs; };

  const paid = payments.filter((p) => inWeek(p.at)).sort((a, b) => b.cents - a.cents);
  const newOrders = orders.filter((o) => inWeek(o.created_at) && o.status !== 'lost');
  const owed = orders.filter((o) => o.value > o.received && !['lost', 'closed'].includes(o.status))
    .sort((a, b) => (b.value - b.received) - (a.value - a.received));
  const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
  const inCents = sum(paid, (p) => p.cents);
  const bookedCents = sum(newOrders, (o) => o.value);
  const owedCents = sum(owed, (o) => o.value - o.received);

  const byWhat = {};
  for (const p of paid) byWhat[p.what] = (byWhat[p.what] || 0) + p.cents;
  const best = Object.entries(byWhat).sort((a, b) => b[1] - a[1])[0];

  const parts = [];
  parts.push('CAME IN: ' + money(inCents) + (paid.length ? '\n' + paid.slice(0, 6).map((p) => `${p.ref} ${p.name}, ${money(p.cents)}`).join('\n') : ''));
  parts.push(`NEW ORDERS: ${newOrders.length}` + (bookedCents ? ', worth ' + money(bookedCents) : ''));
  if (owed.length) {
    parts.push('STILL OWED: ' + money(owedCents) + '\n' +
      owed.slice(0, 5).map((o) => `${o.ref} ${o.name}, ${money(o.value - o.received)}`).join('\n') +
      (owed.length > 5 ? `\n+${owed.length - 5} more` : ''));
  }
  if (best) parts.push('BEST SELLER: ' + best[0] + ', ' + money(best[1]));
  return {
    title: 'Your week: ' + money(inCents) + ' in' + (owedCents ? ', ' + money(owedCents) + ' owed' : ''),
    body: parts.join('\n\n'),
    totals: { in: inCents, booked: bookedCents, owed: owedCents, newOrders: newOrders.length },
  };
}

/** From the 5 minute cron: once on Fridays from 17:00 Curaçao time. */
export async function maybeSendWeekly(env, nowMs, { loadMoney, notify }) {
  const { day, hour, weekday } = localParts(nowMs);
  if (weekday !== 5 || hour < REPORT_HOUR || hour >= REPORT_HOUR + 2) return 'not now';
  if ((await getSetting(env, 'weekly_off')) === '1') return 'off';
  if ((await getSetting(env, 'weekly_sent_day')) === day) return 'already sent';
  await setSetting(env, 'weekly_sent_day', day);
  const r = buildWeekly(await loadMoney(), nowMs);
  await notify({ title: r.title, body: r.body, url: '/admin' });
  return 'sent';
}
