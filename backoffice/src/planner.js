// The print planner: "100 keychains, 17 on a plate, 1h35 a plate, when is it
// done?" It spreads the plates over the printers Adrian ticks, walks the clock
// forward plate by plate, and answers with a finish time, a to-do list of
// plate swaps, and whether the due date is safe.
//
// Honest about people: a printer does not clear its own bed. Unless he says he
// is swapping plates through the night, a plate that finishes in the quiet
// hours waits for the morning before the next one starts.

const OFFSET_HOURS = -4; // Curaçao, no daylight saving
const MIN = 60e3;

// Used only when the Stock Room (which owns the real list) cannot be read.
export const DEFAULT_PRINTERS = ['Ben', 'Fred', 'Simba', 'Groovy', 'Audy', 'Chevy', 'Rifford']
  .map((name) => ({ name, ams: name === 'Groovy' ? 0 : 1 }));

export const QUIET = { from: 23, to: 7 };
const WASTE = 0.05; // same 5% the Stock Room adds for purge and failed prints

const localHour = (ms) => new Date(ms + OFFSET_HOURS * 3600e3).getUTCHours();
export const localDay = (ms) => new Date(ms + OFFSET_HOURS * 3600e3).toISOString().slice(0, 10);

/** If nobody is at the printers at `ms`, the moment somebody is again. */
export function awake(ms, quiet = QUIET) {
  if (!quiet) return ms;
  const h = localHour(ms);
  const asleep = quiet.from > quiet.to ? (h >= quiet.from || h < quiet.to) : (h >= quiet.from && h < quiet.to);
  if (!asleep) return ms;
  const local = new Date(ms + OFFSET_HOURS * 3600e3);
  const wake = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + (h >= quiet.to ? 1 : 0), quiet.to);
  return wake - OFFSET_HOURS * 3600e3;
}

const int = (v, lo, hi) => {
  const t = String(v ?? '').trim().replace(',', '.');
  if (!t) return null;
  const n = Math.round(Number(t));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

/** Cleans what the form or the chat sent. Returns { error } or the inputs. */
export function readInputs(body, order, printers) {
  const qty = int(body.qty, 1, 100000) ?? int(String(order.quantity || '').replace(/[^\d]/g, ''), 1, 100000);
  if (!qty) return { error: 'How many pieces? Fill in the quantity.' };
  const perPlate = int(body.per_plate, 1, 10000);
  if (!perPlate) return { error: 'How many pieces fit on one plate?' };
  const plateMinutes = int(body.plate_minutes, 1, 60 * 24 * 7);
  if (!plateMinutes) return { error: 'How long does one full plate take? Bambu Studio shows it after slicing.' };
  const known = printers.map((p) => p.name);
  let names = Array.isArray(body.printers) ? body.printers.map(String).filter((n) => known.includes(n)) : [];
  if (!names.length) names = known;
  let startMs = body.start ? Date.parse(body.start) : NaN;
  if (!Number.isFinite(startMs)) startMs = null; // null = "now", decided when the plan is drawn
  const gramsEach = Number(String(body.grams_each ?? '').replace(',', '.'));
  return {
    qty, perPlate, plateMinutes, printers: names,
    start: startMs ? new Date(startMs).toISOString() : null,
    nights: !!body.nights,
    changeover: int(body.changeover, 0, 240) ?? 10,
    gramsEach: gramsEach > 0 && gramsEach < 100000 ? Math.round(gramsEach * 100) / 100 : null,
  };
}

/** Pure: inputs in, the whole plan out. */
export function planPrint(inp, nowMs = Date.now()) {
  const quiet = inp.nights ? null : QUIET;
  const startMs = inp.start ? Math.max(Date.parse(inp.start), 0) : nowMs;
  const total = Math.ceil(inp.qty / inp.perPlate);
  const free = inp.printers.map((name) => ({ name, at: startMs, plates: 0, pieces: 0, done: startMs }));
  const plates = [];
  let left = inp.qty, waits = false;
  for (let i = 0; i < total; i++) {
    // The printer that can take a plate soonest, in the order he listed them.
    let best = null, bestAt = Infinity;
    for (const p of free) {
      // He is standing there for the very first round, whatever the hour.
      const at = p.plates === 0 && p.at === startMs ? startMs : awake(p.at, quiet);
      if (at < bestAt) { best = p; bestAt = at; }
    }
    if (bestAt > best.at) waits = true;
    const pieces = Math.min(inp.perPlate, left);
    left -= pieces;
    // A part filled last plate prints faster, roughly by how full it is.
    const minutes = pieces === inp.perPlate ? inp.plateMinutes : Math.max(1, Math.ceil(inp.plateMinutes * (0.15 + 0.85 * pieces / inp.perPlate)));
    const end = bestAt + minutes * MIN;
    plates.push({ n: i + 1, printer: best.name, pieces, minutes, start: new Date(bestAt).toISOString(), end: new Date(end).toISOString() });
    best.plates++; best.pieces += pieces; best.done = end; best.at = end + inp.changeover * MIN;
  }
  const used = free.filter((p) => p.plates);
  const finish = Math.max(...used.map((p) => p.done));
  // What he actually has to do, and when: one line per moment at the printers.
  const steps = [];
  for (const pl of [...plates].sort((a, b) => a.start.localeCompare(b.start) || a.n - b.n)) {
    const last = steps[steps.length - 1];
    if (last && Math.abs(Date.parse(last.at) - Date.parse(pl.start)) < 5 * MIN) { last.printers.push(pl.printer); last.pieces += pl.pieces; }
    else steps.push({ at: pl.start, printers: [pl.printer], pieces: pl.pieces });
  }
  const minutesTotal = plates.reduce((a, p) => a + p.minutes, 0);
  return {
    qty: inp.qty, plates: total, start: new Date(startMs).toISOString(), finish: new Date(finish).toISOString(),
    finishDay: localDay(finish), printerHours: Math.round(minutesTotal / 6) / 10,
    // Start to finish on the clock, beds waiting for the morning included.
    elapsedMinutes: Math.round((finish - startMs) / MIN),
    printers: used.map((p) => ({ name: p.name, plates: p.plates, pieces: p.pieces, done: new Date(p.done).toISOString() })),
    idle: free.filter((p) => !p.plates).map((p) => p.name),
    schedule: plates, steps,
    waitsForMorning: waits,
    grams: inp.gramsEach ? Math.ceil(inp.qty * inp.gramsEach * (1 + WASTE)) : null,
  };
}

/** Pure: does the plan make the due date? due is a calendar day, so "today" is tight, not safe. */
export function dueVerdict(plan, due) {
  if (!due) return { state: 'nodate', text: 'No due date on this order.' };
  if (plan.finishDay > due) return { state: 'late', text: 'Finishes after the due date.' };
  if (plan.finishDay === due) return { state: 'tight', text: 'Finishes on the due date itself.' };
  return { state: 'ok', text: 'Finishes before the due date.' };
}

const fmt = (iso) => {
  const d = new Date(Date.parse(iso) + OFFSET_HOURS * 3600e3);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

/** One line for the order history. */
export const summary = (plan) =>
  `Print plan: ${plan.qty} pieces, ${plan.plates} plate${plan.plates === 1 ? '' : 's'} on ${plan.printers.length} printer${plan.printers.length === 1 ? '' : 's'}, done about ${fmt(plan.finish)}`;

/** The printers, from the Stock Room when it is reachable. */
export async function listPrinters(env) {
  if (env.STOCK_DB) {
    try {
      const rows = (await env.STOCK_DB.prepare('SELECT name, ams FROM printers ORDER BY sort, name').all()).results || [];
      if (rows.length) return rows.map((r) => ({ name: String(r.name), ams: r.ams ? 1 : 0 }));
    } catch (e) { console.log('planner printers', e.message); }
  }
  return DEFAULT_PRINTERS;
}

/**
 * Is there enough in stock? Only answers for what Adrian has picked on the
 * Stock Room job (filament, rings, NFC tags), because guessing a filament
 * from a colour word would be a wrong answer dressed up as a right one.
 */
export async function stockCheck(env, orderId, qty) {
  if (!env.STOCK_DB) return { state: 'off' };
  try {
    const job = await env.STOCK_DB.prepare('SELECT lines, waste, status FROM jobs WHERE id = ?').bind('bo-' + orderId).first();
    if (!job) return { state: 'nojob' };
    let lines = [];
    try { lines = JSON.parse(job.lines || '[]'); } catch { lines = []; }
    lines = lines.filter((l) => l && l.item_id && Number(l.per) > 0);
    if (!lines.length) return { state: 'nopicks' };
    const out = [];
    for (const l of lines) {
      const item = await env.STOCK_DB.prepare('SELECT name, unit, qty, cat FROM items WHERE id = ?').bind(l.item_id).first();
      const filament = !item || item.cat === 'filament';
      const need = Math.ceil(qty * Number(l.per) * (filament ? 1 + (Number(job.waste) || 0) / 100 : 1));
      const have = item ? Math.floor(Number(item.qty) || 0) : 0;
      out.push({ name: (item && item.name) || l.name || 'Removed item', unit: (item && item.unit) || l.unit || 'g', need, have, short: Math.max(0, need - have) });
    }
    return { state: 'checked', lines: out, enough: out.every((l) => !l.short) };
  } catch (e) {
    console.log('planner stock', e.message);
    return { state: 'off' };
  }
}
