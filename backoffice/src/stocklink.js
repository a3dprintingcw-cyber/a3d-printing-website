// The back office and the Stock Room (stock.a3dprinting.com) share nothing
// but a Cloudflare account, so the back office writes straight into the Stock
// Room's D1 database (binding STOCK_DB) instead of calling it over HTTP.
//
// Order confirmed  -> a Stock Room job "bo-<order id>" (status printing) with
//                     customer, quantity, due date, price before OB and the
//                     weighed grams in the notes. Adrian picks the filament
//                     there, so "Done" takes the right roll out of stock.
// Job marked Done  -> the back office order moves to ready (cron, every 5 min).
//
// No STOCK_DB binding means none of this runs. Stock Room code is untouched.

const OB = 0.06;
const now = () => new Date().toISOString();
export const jobId = (orderId) => 'bo-' + orderId;

/** Pure: the Stock Room job for a back office order. */
export function jobFor(order, { grams = [], product = '' } = {}) {
  const qty = Math.max(1, parseInt(String(order.quantity || '').replace(/[^\d]/g, ''), 10) || 1);
  const total = (order.price_cents || 0) / 100;
  const priceEach = total ? Math.round((total / (1 + OB) / qty) * 100) / 100 : 0;
  const weighed = grams.filter((g) => g > 0);
  const sum = weighed.reduce((a, b) => a + b, 0);
  const notes = [
    `From the back office (${order.ref}).`,
    weighed.length ? `Weighed files: ${weighed.map((g) => Math.round(g) + ' g').join(' + ')}${weighed.length > 1 ? ' = ' + Math.round(sum) + ' g' : ''} for one of each.` : '',
    'Pick the filament here so Done takes it out of stock. Done also marks the order ready in the back office.',
  ].filter(Boolean).join(' ');
  return {
    id: jobId(order.id),
    title: `${order.ref} ${product || 'Order'}`.trim(),
    qty, price_each: priceEach, due: order.due_date || null, notes,
  };
}

/** Called when an order is confirmed. Never throws: stock is a helper, not a gate. */
export async function pushJob(env, orderId) {
  if (!env.STOCK_DB) return 'no stock db';
  try {
    const order = await env.DB.prepare(
      `SELECT o.*, c.name customer_name, c.company customer_company FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?`,
    ).bind(orderId).first();
    if (!order) return 'no order';
    const files = (await env.DB.prepare('SELECT grams FROM order_files WHERE order_id = ?').bind(orderId).all().catch(() => ({ results: [] }))).results || [];
    const product = (String(order.notes || '').match(/^Order: ([^\n]+)/) || [])[1] || '';
    const job = jobFor(order, { grams: files.map((f) => f.grams), product });

    const customerName = order.customer_company || order.customer_name || 'Customer';
    let cust = await env.STOCK_DB.prepare('SELECT id FROM customers WHERE lower(name) = lower(?)').bind(customerName).first();
    if (!cust) {
      cust = { id: 'bo-c-' + order.customer_id };
      await env.STOCK_DB.prepare('INSERT OR IGNORE INTO customers (id, name, contact, notes, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(cust.id, customerName, '', 'Added by the back office', now()).run();
    }
    const existing = await env.STOCK_DB.prepare('SELECT status, lines FROM jobs WHERE id = ?').bind(job.id).first();
    if (existing) {
      if (existing.status === 'done') return 'already done';
      // Keep Adrian's filament picks (lines); refresh the rest.
      await env.STOCK_DB.prepare(`UPDATE jobs SET customer_id = ?, title = ?, qty = ?, price_each = ?, due = ?, notes = ?,
        status = CASE WHEN status = 'cancelled' THEN 'printing' ELSE status END, updated_at = ? WHERE id = ?`)
        .bind(cust.id, job.title, job.qty, job.price_each, job.due, job.notes, now(), job.id).run();
      return 'updated';
    }
    await env.STOCK_DB.prepare(`INSERT INTO jobs (id, customer_id, title, qty, lines, waste, price_each, minutes, status, due, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, '[]', 5, ?, 0, 'printing', ?, ?, ?, ?)`)
      .bind(job.id, cust.id, job.title, job.qty, job.price_each, job.due, job.notes, now(), now()).run();
    return 'created';
  } catch (e) {
    console.log('stock job failed', e.message);
    return 'error';
  }
}

/** Order lost or closed before printing: the job is cancelled, not deleted. */
export async function cancelJob(env, orderId) {
  if (!env.STOCK_DB) return;
  await env.STOCK_DB.prepare("UPDATE jobs SET status = 'cancelled', updated_at = ? WHERE id = ? AND status != 'done'")
    .bind(now(), jobId(orderId)).run().catch(() => {});
}

/** Cron: jobs marked Done in the Stock Room move their order to ready. */
export async function pullDone(env) {
  if (!env.STOCK_DB) return 0;
  const done = (await env.STOCK_DB.prepare("SELECT id FROM jobs WHERE id LIKE 'bo-%' AND status = 'done' AND id NOT LIKE 'bo-c-%'").all()).results || [];
  let moved = 0;
  for (const j of done) {
    const orderId = Number(j.id.slice(3));
    if (!orderId) continue;
    const r = await env.DB.prepare("UPDATE orders SET status = 'ready', updated_at = datetime('now') WHERE id = ? AND status IN ('approved', 'printing')")
      .bind(orderId).run();
    if (r.meta && r.meta.changes) {
      moved++;
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(orderId, 'status', 'Moved to ready (printed, marked done in the Stock Room)').run();
    }
  }
  return moved;
}
