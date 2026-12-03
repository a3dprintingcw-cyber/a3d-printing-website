// The morning brief: one push to Adrian's phone on weekday mornings with what
// is due, what is waiting for pickup and who still owes money. It goes through
// our own Web Push (notifyDevices), never ntfy. Built from the same rows as
// the to-do list, so the two can never disagree.

import { getSetting, setSetting } from './settings.js';

const OFFSET_HOURS = -4; // Curaçao, no daylight saving
export const BRIEF_HOUR = 8;

/** Curaçao calendar day and hour for a UTC timestamp. */
export function localParts(nowMs) {
  const d = new Date(nowMs + OFFSET_HOURS * 3600e3);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours(), weekday: d.getUTCDay() };
}

const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const what = (o) => {
  const product = (String(o.notes || '').match(/^Order: ([^\n]+)/) || [])[1] || '';
  return [o.quantity ? o.quantity + 'x' : '', product].filter(Boolean).join(' ');
};
const line = (o) => `${o.ref} ${o.customer_name}${what(o) ? ', ' + what(o) : ''}`;
const money = (c) => 'XCG ' + (c / 100).toFixed(2);

/** Pure: rows from the to-do query in, { title, body } out, or null when there is nothing to say. */
export function buildBrief(rows, today) {
  const week = addDays(today, 7);
  const open = rows.filter((o) => ['new', 'quoted', 'approved', 'printing'].includes(o.status));
  const late = open.filter((o) => o.due_date && o.due_date < today);
  const dueToday = open.filter((o) => o.due_date === today);
  const thisWeek = open.filter((o) => o.due_date && o.due_date > today && o.due_date <= week);
  const ready = rows.filter((o) => o.status === 'ready');
  const owes = rows.filter((o) => ['ready', 'delivered'].includes(o.status) && o.payment !== 'full');
  const owedCents = owes.reduce((s, o) => s + (o.price_cents ? (o.payment === 'half' ? Math.round(o.price_cents / 2) : o.price_cents) : 0), 0);

  const parts = [];
  if (late.length) parts.push('LATE\n' + late.map((o) => line(o) + ' (was due ' + o.due_date + ')').join('\n'));
  if (dueToday.length) parts.push('DUE TODAY\n' + dueToday.map(line).join('\n'));
  if (thisWeek.length) parts.push('THIS WEEK\n' + thisWeek.map((o) => line(o) + ', ' + o.due_date).join('\n'));
  if (ready.length) parts.push('READY FOR PICKUP\n' + ready.map(line).join('\n'));
  if (owes.length) parts.push('STILL TO BE PAID' + (owedCents ? ' (' + money(owedCents) + ' known)' : '') + '\n' +
    owes.map((o) => line(o) + (o.payment === 'half' ? ', half paid' : '')).join('\n'));
  if (!parts.length) return null;

  const bits = [];
  if (late.length) bits.push(late.length + ' late');
  if (dueToday.length) bits.push(dueToday.length + ' due today');
  if (ready.length) bits.push(ready.length + ' ready');
  if (owes.length) bits.push(owes.length + ' unpaid');
  return { title: 'Good morning: ' + (bits.join(', ') || thisWeek.length + ' due this week'), body: parts.join('\n\n') };
}

/** Called from the 5 minute cron. Sends once per weekday, from 08:00 Curaçao time. */
export async function maybeSendBrief(env, nowMs, { loadRows, notify }) {
  const { day, hour, weekday } = localParts(nowMs);
  if (weekday === 0 || weekday === 6 || hour < BRIEF_HOUR || hour >= BRIEF_HOUR + 2) return 'not now';
  if ((await getSetting(env, 'brief_off')) === '1') return 'off';
  if ((await getSetting(env, 'brief_sent_day')) === day) return 'already sent';
  // Claim the day first, so two overlapping cron runs cannot both send.
  await setSetting(env, 'brief_sent_day', day);
  const brief = buildBrief(await loadRows(), day);
  if (!brief) return 'nothing to say';
  await notify({ title: brief.title, body: brief.body, url: '/admin' });
  return 'sent';
}
