import { identify } from './access.js';
import { LOGIN_HTML, LoginError, login, pinSession, pinConfigured, setPin, issueSession, sessionCookie, ensureTables } from './auth.js';
import { SERVICE_WORKER, MANIFEST, vapidKeys, addDevice, removeDevice, deviceCount, notifyDevices, collectMessage } from './webpush.js';
import { alertAdmin, newOrderAlert } from './email.js';
import { push, newOrderPush, ntfyTopic, createTopic, clearTopic } from './notify.js';
import { createPayment, fetchStatus, isMock } from './sentoo.js';
import { sendMail, quoteEmail, isConfigured as gmailReady, gmailConfig, exchangeCode, GMAIL_SCOPES } from './gmail.js';
import { getSetting, setSetting } from './settings.js';
import { ASSISTANT, assistantKeyOk, slicerTokenOk } from './assistant.js';
import { buildBrief, maybeSendBrief, localParts } from './brief.js';
import { readInputs, planPrint, dueVerdict, summary as planSummary, listPrinters, stockCheck } from './planner.js';
import { buildWeekly, maybeSendWeekly } from './weekly.js';
import { pushJob, cancelJob, pullDone } from './stocklink.js';
import * as qbo from './qbo.js';
import { ADMIN_HTML } from './admin-html.js';

const ALLOWED_EXT = ['stl', 'obj', '3mf', 'step', 'stp', 'png', 'jpg', 'jpeg', 'pdf', 'webp'];
const STATUSES = ['new', 'quoted', 'approved', 'printing', 'ready', 'delivered', 'paid', 'closed', 'lost'];

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extra },
  });

const bad = (msg, status = 400) => json({ error: msg }, status);

// Who is asking: a Cloudflare Access login while that still exists, a PIN
// session, or Claude's inbox runner (GitHub signed token, see assistant.js).
async function whoIs(request, env) {
  const viaAccess = await identify(request, env).catch(() => null);
  if (viaAccess) return viaAccess;
  if (await assistantKeyOk(request, env)) return ASSISTANT;
  return (await pinSession(request, env).catch(() => false)) ? env.ADMIN_EMAIL : null;
}



function corsHeaders(env, request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = env.PUBLIC_ORIGIN;
  return {
    'Access-Control-Allow-Origin': origin === allowed ? origin : allowed,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Max-Age': '86400',
  };
}

// Whether an item appears on the public Prices page is its own switch, kept
// apart from `active` (which only decides what the quote builder offers), so a
// client-specific item can be quotable without being advertised.
//
// The column is added by the Worker itself the first time the price list is
// touched, not by a migration file: deploys run from CI, migrations do not,
// and a schema change that waits on someone remembering to run
// `wrangler d1 migrations apply` is a schema change that ships broken. The
// check is one PRAGMA per isolate, and ALTER ... ADD COLUMN racing another
// isolate is caught by name rather than trusted not to happen.
let webColumnReady = false;
export async function ensureWebColumn(env) {
  if (webColumnReady) return;
  const cols = (await env.DB.prepare('PRAGMA table_info(price_list)').all()).results || [];
  if (!cols.some((c) => c.name === 'web')) {
    try {
      await env.DB.prepare('ALTER TABLE price_list ADD COLUMN web INTEGER NOT NULL DEFAULT 0').run();
    } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  }
  webColumnReady = true;
}

// Orders carry an optional due date (YYYY-MM-DD) for the to-do list. Added
// the same way as the price list column above, for the same reason.
let dueColumnReady = false;
export async function ensureDueColumn(env) {
  if (dueColumnReady) return;
  const cols = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results || [];
  for (const [name, sql] of [
    ['due_date', 'ALTER TABLE orders ADD COLUMN due_date TEXT'],
    // payment: null (nothing yet), 'half' or 'full'. Kept apart from status,
    // because people pay half up front and the rest on pickup.
    ['payment', 'ALTER TABLE orders ADD COLUMN payment TEXT'],
    // A price agreed by phone or WhatsApp, without a formal quote. In cents.
    ['price_cents', 'ALTER TABLE orders ADD COLUMN price_cents INTEGER'],
    // The QuickBooks invoice made when an order is marked paid, and how much
    // of it has been recorded as received so far.
    ['qbo_invoice_id', 'ALTER TABLE orders ADD COLUMN qbo_invoice_id TEXT'],
    ['qbo_invoice_no', 'ALTER TABLE orders ADD COLUMN qbo_invoice_no TEXT'],
    ['qbo_invoice_total', 'ALTER TABLE orders ADD COLUMN qbo_invoice_total REAL'],
    ['qbo_paid', 'ALTER TABLE orders ADD COLUMN qbo_paid REAL'],
    // The print planner's inputs for this order (JSON), see planner.js.
    ['print_plan', 'ALTER TABLE orders ADD COLUMN print_plan TEXT'],
  ]) {
    if (cols.some((c) => c.name === name)) continue;
    try {
      await env.DB.prepare(sql).run();
    } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  }
  dueColumnReady = true;
}
// An invoice can now be made before the money arrives (Adrian asks for one in
// chat), so the paid step needs to know whether the payment is already in
// QuickBooks. Invoices made the old way were always paid on creation.
let quoteColumnsReady = false;
async function ensureQuoteColumns(env) {
  if (quoteColumnsReady) return;
  const cols = (await env.DB.prepare('PRAGMA table_info(quotes)').all()).results || [];
  for (const [name, sql] of [
    ['qbo_invoice_total', 'ALTER TABLE quotes ADD COLUMN qbo_invoice_total REAL'],
    ['qbo_invoice_paid', 'ALTER TABLE quotes ADD COLUMN qbo_invoice_paid INTEGER'],
  ]) {
    if (cols.some((c) => c.name === name)) continue;
    try {
      await env.DB.prepare(sql).run();
      if (name === 'qbo_invoice_paid') {
        await env.DB.prepare('UPDATE quotes SET qbo_invoice_paid = 1 WHERE qbo_invoice_id IS NOT NULL').run();
      }
    } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  }
  quoteColumnsReady = true;
}

/**
 * The company's 0% tax code, for quotes without OB (private customers: OB is
 * only charged to companies). Picked once from QuickBooks and remembered:
 * an exempt/zero/non named code first, otherwise any active code at 0%.
 * Null when there is none, which is what the old behaviour sent anyway.
 */
async function zeroTaxCode(env, conf) {
  const saved = await getSetting(env, 'qbo_zero_tax_code');
  if (saved) return saved;
  const codes = await qbo.taxCodes(env, conf).catch(() => []);
  const zero = codes.filter((c) => !(c.pct > 0) && c.id !== String(conf.taxCode || ''));
  const pick = zero.find((c) => /exempt|zero|non|0\s*%|vrij|free/i.test(c.name)) || zero[0];
  if (!pick) return null;
  await setSetting(env, 'qbo_zero_tax_code', pick.id);
  return pick.id;
}

/** An unpaid invoice from the quote's estimate, for when Adrian asks for one. */
async function makeInvoice(env, quoteId) {
  await ensureQuoteColumns(env);
  if (!(await qbo.isConfigured(env))) throw new Error('QuickBooks is not connected.');
  const quote = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(quoteId).first();
  if (!quote) throw new Error('No such quote');
  if (quote.qbo_invoice_id) return { id: quote.qbo_invoice_id, number: quote.qbo_invoice_no, existed: true };
  const estimateId = quote.qbo_estimate_id || await syncEstimate(env, quoteId);
  if (!estimateId) {
    const again = await env.DB.prepare('SELECT qbo_error FROM quotes WHERE id = ?').bind(quoteId).first();
    throw new Error('No QuickBooks estimate: ' + ((again && again.qbo_error) || 'unknown error'));
  }
  const inv = await qbo.invoiceFromEstimate(env, await qbo.qboConfig(env), estimateId);
  await env.DB.prepare('UPDATE quotes SET qbo_invoice_id = ?, qbo_invoice_no = ?, qbo_invoice_total = ?, qbo_invoice_paid = 0 WHERE id = ?')
    .bind(inv.id, inv.number, inv.total, quoteId).run();
  await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
    .bind(quote.order_id, 'quickbooks', 'Invoice ' + inv.number + ' created').run();
  return inv;
}

// ---- filament weight per file ------------------------------------------
// A GitHub workflow slices every model file with PrusaSlicer (A1 settings)
// and writes the grams back here. grams x price per gram is the floor price
// Adrian sees on the order. weigh_status: null = waiting, 'done', 'failed'.
const WEIGH_EXT = ['stl', 'obj', '3mf', 'step', 'stp'];
const DEFAULT_PER_GRAM = 0.22;
let weighColumnsReady = false;
async function ensureWeighColumns(env) {
  if (weighColumnsReady) return;
  const cols = (await env.DB.prepare('PRAGMA table_info(order_files)').all()).results || [];
  for (const [name, sql] of [
    ['grams', 'ALTER TABLE order_files ADD COLUMN grams REAL'],
    ['weigh_status', 'ALTER TABLE order_files ADD COLUMN weigh_status TEXT'],
    ['weigh_note', 'ALTER TABLE order_files ADD COLUMN weigh_note TEXT'],
  ]) {
    if (cols.some((c) => c.name === name)) continue;
    try { await env.DB.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  weighColumnsReady = true;
}
async function perGram(env) {
  const v = Number(await getSetting(env, 'price_per_gram'));
  return v > 0 ? v : DEFAULT_PER_GRAM;
}
const weighable = (name) => WEIGH_EXT.includes(String(name || '').toLowerCase().split('.').pop());

/** The slicer's own small API. No customer details ever leave through here. */
async function slicerRoutes(request, env, url) {
  await ensureWeighColumns(env);
  const p = url.pathname.replace(/^\/api\/slicer/, '');
  if (p === '/pending' && request.method === 'GET') {
    const rows = (await env.DB.prepare(
      `SELECT id, filename, bytes FROM order_files WHERE weigh_status IS NULL ORDER BY id DESC LIMIT 200`,
    ).all()).results.filter((f) => weighable(f.filename)).slice(0, 8);
    return json({ files: rows.map((f) => ({ id: f.id, ext: f.filename.toLowerCase().split('.').pop(), bytes: f.bytes })) });
  }
  const m = p.match(/^\/files\/(\d+)$/);
  if (m) {
    const row = await env.DB.prepare('SELECT * FROM order_files WHERE id = ?').bind(Number(m[1])).first();
    if (!row || !weighable(row.filename)) return bad('No such file', 404);
    if (request.method === 'GET') {
      const obj = await env.FILES.get(row.r2_key);
      if (!obj) return bad('File missing from storage', 404);
      return new Response(obj.body, { headers: { 'content-type': 'application/octet-stream' } });
    }
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const grams = Number(body.grams);
      if (body.error || !(grams > 0) || grams > 100000) {
        await env.DB.prepare("UPDATE order_files SET weigh_status = 'failed', weigh_note = ? WHERE id = ?")
          .bind(String(body.error || 'no weight').slice(0, 200), row.id).run();
        return json({ ok: true, status: 'failed' });
      }
      await env.DB.prepare("UPDATE order_files SET grams = ?, weigh_status = 'done', weigh_note = ? WHERE id = ?")
        .bind(Math.round(grams * 100) / 100, String(body.note || '').slice(0, 200), row.id).run();
      return json({ ok: true, status: 'done' });
    }
  }
  return bad('Unknown slicer route', 404);
}

// "50", "50.5", "1,250.00" or "1.250,00" -> cents. Blank -> null. Nonsense -> false.
function parsePrice(v) {
  let s = String(v == null ? '' : v).trim().replace(/^(xcg|ang|nafl|f)\s*/i, '');
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return false;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 && cents < 100000000 ? cents : false;
}
const MAX_UPLOAD = 90 * 1024 * 1024; // a Worker request tops out at 100 MB
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));
// Statuses that still need work, and the one for "printed, waiting for pickup".
const OPEN_STATUSES = ['new', 'quoted', 'approved', 'printing'];

/** Saves uploaded files to R2 and the order_files table. */
async function saveOrderFiles(env, order, files) {
  const saved = [];
  for (const file of files) {
    if (!file || typeof file !== 'object' || !file.size) continue;
    if (file.size > MAX_UPLOAD) throw new Error(`${file.name} is bigger than ${Math.round(MAX_UPLOAD / 1048576)} MB.`);
    const key = `orders/${order.ref}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, '_')}`;
    await env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type || 'application/octet-stream' } });
    saved.push(await env.DB.prepare(
      'INSERT INTO order_files (order_id, r2_key, filename, bytes, content_type) VALUES (?, ?, ?, ?, ?) RETURNING *',
    ).bind(order.id, key, file.name, file.size, file.type || null).first());
  }
  return saved;
}

/**
 * The public Prices page. Only rows switched on for the website, only the
 * fields a visitor should see, and a short cache so a busy page does not hit
 * the database on every view while a change still shows within a minute.
 */
async function handlePublicPrices(env) {
  await ensureWebColumn(env);
  const rows = (await env.DB.prepare(
    'SELECT name, description, unit_cents FROM price_list WHERE web = 1 ORDER BY position, id',
  ).all()).results || [];
  return json({ currency: env.CURRENCY || 'XCG', prices: rows }, 200, { 'cache-control': 'public, max-age=60' });
}

/**
 * Everything that has to go when orders are deleted: the uploaded files in R2
 * straight away, and the database rows as statements for one batch, so a
 * failure part way leaves nothing half deleted.
 *
 * Deliberately does not touch QuickBooks. An estimate or invoice that has been
 * raised is an accounting record; it is not this button's business to reach
 * into his books. The back office forgets, the books do not.
 */
async function orderDeleteStatements(env, orderIds) {
  const stmts = [];
  for (const id of orderIds) {
    const rows = await env.DB.prepare('SELECT r2_key FROM order_files WHERE order_id = ?').bind(id).all();
    for (const f of rows.results || []) {
      if (f.r2_key) await env.FILES.delete(f.r2_key).catch(() => {});
    }
    stmts.push(
      env.DB.prepare('DELETE FROM quote_lines WHERE quote_id IN (SELECT id FROM quotes WHERE order_id = ?)').bind(id),
      env.DB.prepare('DELETE FROM quotes WHERE order_id = ?').bind(id),
      env.DB.prepare('DELETE FROM order_files WHERE order_id = ?').bind(id),
      env.DB.prepare('DELETE FROM order_events WHERE order_id = ?').bind(id),
      env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(id),
    );
  }
  return stmts;
}

async function visitorHash(request, env) {
  // Daily rotating, salted hash of IP + user agent. Enough to count people
  // once per day, useless for identifying anyone, and it expires by itself.
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const ua = request.headers.get('User-Agent') || '';
  const day = new Date().toISOString().slice(0, 10);
  const data = new TextEncoder().encode(`${day}|${ip}|${ua}|${env.PUBLIC_ORIGIN}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function ext(name) {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

// A walk-in has no email, but the customers table needs one to key on, so a
// placeholder is stored. Nothing may ever send to it or file it in QuickBooks:
// this is the one place that decides whether an address is real.
const PLACEHOLDER_DOMAIN = '@a3d.local';
export function realEmail(email) {
  const e = String(email || '').trim();
  return e.toLowerCase().endsWith(PLACEHOLDER_DOMAIN) ? '' : e;
}

async function upsertCustomer(env, { name, email, phone, company }) {
  const clean = (email || '').trim().toLowerCase();
  // Company is optional on the form. Given, it is kept; left blank, whatever
  // was on file stays, so a second request without it does not wipe it.
  company = String(company || '').trim().slice(0, 120);
  const found = await env.DB.prepare('SELECT * FROM customers WHERE email = ?').bind(clean).first();
  if (found) {
    await env.DB.prepare(
      'UPDATE customers SET name = COALESCE(NULLIF(?, \'\'), name), phone = COALESCE(NULLIF(?, \'\'), phone), ' +
      'company = COALESCE(NULLIF(?, \'\'), company) WHERE id = ?',
    ).bind(name || '', phone || '', company, found.id).run();
    return { ...found, name: name || found.name, phone: phone || found.phone, company: company || found.company };
  }
  const res = await env.DB.prepare(
    'INSERT INTO customers (name, email, phone, company) VALUES (?, ?, ?, ?) RETURNING *',
  ).bind(name || '(no name)', clean, phone || null, company || null).first();
  return res;
}

// ---------------------------------------------------------------- public API

async function handleQuoteRequest(request, env, ctx) {
  const type = request.headers.get('content-type') || '';
  let fields = {};
  let file = null;

  if (type.includes('multipart/form-data')) {
    const form = await request.formData();
    for (const [k, v] of form.entries()) {
      if (typeof v === 'string') fields[k] = v;
      else if (!file && v.size > 0) file = v;
    }
  } else {
    fields = await request.json().catch(() => ({}));
  }

  // Spam trap. Only the new, meaningless field name counts: the old one,
  // company_website, was filled in by browser autofill next to the Company
  // field and real customers were silently dropped as spam.
  if (fields.a3d_trap) return json({ ok: true, ref: 'ignored' });

  // A customer who taps "WhatsApp instead" carries on in the chat, so only a
  // name is needed: the email may be blank, and then a placeholder keys them.
  const viaWhatsapp = fields.source === 'whatsapp';
  let email = (fields.email || '').trim();
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  if (!String(fields.name || '').trim() || (!viaWhatsapp && !emailOk)) {
    return bad('A name and a valid email address are required.');
  }
  // Every website order has to say what the customer wants. WhatsApp orders
  // explain themselves in the chat, so they may leave it out.
  // The quote form's "What would you like to order?" choice goes on the first
  // line of the notes, so it shows everywhere notes already show.
  const product = String(fields.product || '').trim().slice(0, 60);
  if (product) {
    const rest = String(fields.notes || '').trim();
    fields.notes = 'Order: ' + product + (rest ? '\n' + rest : '');
  }
  const wants = String(fields.notes || fields.description || '').trim().replace(/^Order: [^\n]*\n?/, '');
  if (!viaWhatsapp && wants.length < 5) {
    return bad('Please tell us what you want us to make.');
  }
  if (viaWhatsapp && !emailOk) {
    const slug = String(fields.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'customer';
    const digits = String(fields.phone || '').replace(/\D/g, '').slice(-10);
    email = 'whatsapp+' + slug + (digits ? '-' + digits : '') + PLACEHOLDER_DOMAIN;
  }
  fields.email = email;

  const mode = fields.mode === 'dev' ? 'dev' : 'print';
  const maxBytes = Number(env.MAX_UPLOAD_MB || 50) * 1024 * 1024;
  if (file) {
    if (file.size > maxBytes) return bad(`That file is over ${env.MAX_UPLOAD_MB}MB. Send it on WhatsApp instead.`);
    if (!ALLOWED_EXT.includes(ext(file.name))) return bad('That file type is not accepted.');
  }

  const customer = await upsertCustomer(env, fields);
  const order = await env.DB.prepare(
    `INSERT INTO orders (ref, customer_id, mode, material, colour, quantity, project_type, timeline, notes, source)
     VALUES ('pending', ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  ).bind(
    customer.id,
    mode,
    fields.material || null,
    fields.color || fields.colour || null,
    fields.quantity || null,
    fields.project_type || null,
    fields.timeline || null,
    fields.notes || fields.description || null,
    viaWhatsapp ? 'whatsapp' : 'website',
  ).first();

  const ref = `A3D-${String(order.id).padStart(4, '0')}`;
  await env.DB.prepare('UPDATE orders SET ref = ? WHERE id = ?').bind(ref, order.id).run();
  order.ref = ref;

  const files = [];
  if (file) {
    const key = `orders/${ref}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, '_')}`;
    await env.FILES.put(key, file.stream(), {
      httpMetadata: { contentType: file.type || 'application/octet-stream' },
    });
    const row = await env.DB.prepare(
      'INSERT INTO order_files (order_id, r2_key, filename, bytes, content_type) VALUES (?, ?, ?, ?, ?) RETURNING *',
    ).bind(order.id, key, file.name, file.size, file.type || null).first();
    files.push(row);
  }

  await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
    .bind(order.id, 'status', viaWhatsapp ? 'Request received from the website, customer carried on in WhatsApp' : 'Request received from the website').run();

  ctx.waitUntil(alertAdmin(env, `New request ${ref} from ${customer.name}`, newOrderAlert(order, customer, files)));
  ctx.waitUntil(push(env, newOrderPush(order, customer, files)));
  {
    const m = newOrderPush(order, customer, files);
    ctx.waitUntil(notifyDevices(env, { title: m.title, body: m.message, url: `/admin#/order/${order.id}` }).catch((e) => console.log('push failed', e.message)));
  }

  return json({ ok: true, ref });
}

async function handleBeacon(request, env) {
  const body = await request.json().catch(() => ({}));
  const path = (body.path || '/').slice(0, 200);
  if (path.startsWith('/admin')) return json({ ok: true });
  const day = new Date().toISOString().slice(0, 10);
  let referrer = (body.referrer || '').slice(0, 200);
  try {
    if (referrer && new URL(referrer).hostname === new URL(env.PUBLIC_ORIGIN).hostname) referrer = '';
  } catch { referrer = ''; }
  await env.DB.prepare(
    'INSERT INTO events (day, path, referrer, country, visitor, mode) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(day, path, referrer || null, request.cf?.country || null, await visitorHash(request, env), body.mode || null).run();
  return json({ ok: true });
}


// Applies a Sentoo status to a quote exactly once. Used by both the webhook
// and the safety-net poller, so a missed callback can never leave an order
// sitting unpaid in the back office while the money is in the bank.
// ------------------------------------------------------------- QuickBooks
//
// Both helpers swallow their own failures on purpose. QuickBooks being down is
// an accounting inconvenience; it is never a reason to lose a customer's quote
// or to fail to notice that they paid. The error is written to the quote row so
// it shows up in the back office instead of disappearing into a log.

async function noteQboError(env, quoteId, err) {
  console.log('qbo error on quote', quoteId, err.message);
  // When the grant itself is gone, say the one useful thing rather than
  // repeating Intuit's wording at someone who cannot act on it.
  const dead = /revoked or has expired/.test(err.message);
  const detail = dead
    ? 'QuickBooks needs reconnecting. Open Settings and connect it again, then press Send once more.'
    : String(err.message).slice(0, 300);
  await env.DB.prepare('UPDATE quotes SET qbo_error = ? WHERE id = ?')
    .bind(detail, quoteId).run().catch(() => {});
}

/**
 * Puts a paid (or half paid) order into QuickBooks: an invoice, and the money
 * received against it. Safe to call again: the invoice is made once and only
 * the part not yet recorded is added. An order with a formal quote uses that
 * quote's estimate; one with just an agreed price gets a one-line invoice for
 * exactly that amount.
 */
async function syncOrderBooks(env, orderId) {
  if (!(await qbo.isConfigured(env))) return { state: 'off' };
  await ensureDueColumn(env);
  await ensureQuoteColumns(env);
  const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
  if (!order) return { state: 'none' };
  const share = order.payment === 'full' || order.status === 'paid' ? 1 : order.payment === 'half' ? 0.5 : 0;
  if (!share) return { state: 'none' };
  const log = (detail) => env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)').bind(orderId, 'quickbooks', detail).run();
  try {
    const conf = await qbo.qboConfig(env);
    const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(order.customer_id).first();
    // A sent quote wins; a quote that was built but never emailed still counts.
    const quote = await env.DB.prepare("SELECT * FROM quotes WHERE order_id = ? ORDER BY (status = 'draft'), id DESC LIMIT 1").bind(orderId).first();
    const viaQuote = quote && (!order.price_cents || order.price_cents === quote.total_cents);
    if (viaQuote && quote.qbo_invoice_id && quote.qbo_invoice_paid) {
      return { state: 'done', invoice: quote.qbo_invoice_no };
    }
    let inv = order.qbo_invoice_id ? { id: order.qbo_invoice_id, number: order.qbo_invoice_no, total: order.qbo_invoice_total } : null;
    if (!inv && viaQuote) {
      const made = await makeInvoice(env, quote.id);
      const q2 = await env.DB.prepare('SELECT qbo_invoice_total FROM quotes WHERE id = ?').bind(quote.id).first();
      inv = { id: made.id, number: made.number, total: made.total ?? q2.qbo_invoice_total ?? quote.total_cents / 100 };
    }
    let qboCustomerId = (await env.DB.prepare('SELECT qbo_customer_id FROM customers WHERE id = ?').bind(customer.id).first()).qbo_customer_id;
    if (!qboCustomerId) {
      qboCustomerId = await qbo.findOrCreateCustomer(env, conf, {
        name: customer.name, email: realEmail(customer.email), phone: customer.phone, company: customer.company,
      });
      await env.DB.prepare('UPDATE customers SET qbo_customer_id = ? WHERE id = ?').bind(qboCustomerId, customer.id).run();
    }
    if (!inv) {
      if (!order.price_cents) return { state: 'noprice' };
      const what = (String(order.notes || '').match(/^Order: ([^\n]+)/) || [])[1] || (order.mode === 'dev' ? 'Web / app work' : '3D printing');
      // The agreed price is what the customer pays, so nothing is added on top.
      inv = await qbo.createInvoice(env, conf, {
        customerId: qboCustomerId, ref: order.ref, currency: conf.currency || null,
        lines: [{ description: what + ' (' + order.ref + ')', qty: 1, unit_cents: order.price_cents }],
        taxCode: null /* no OB: out of scope of tax */,
      });
      await log('Invoice ' + inv.number + ' made for the agreed price');
    }
    if (!order.qbo_invoice_id) {
      await env.DB.prepare('UPDATE orders SET qbo_invoice_id = ?, qbo_invoice_no = ?, qbo_invoice_total = ? WHERE id = ?')
        .bind(String(inv.id), String(inv.number), inv.total, orderId).run();
    }
    const already = order.qbo_paid || 0;
    const due = Math.round((inv.total * share - already) * 100) / 100;
    if (due > 0.004) {
      await qbo.recordPayment(env, conf, {
        customerId: qboCustomerId, invoiceId: inv.id, amount: due, currency: conf.currency || null,
        note: share === 1 ? 'Paid, marked in the back office' : 'Half paid, marked in the back office',
      });
      await env.DB.prepare('UPDATE orders SET qbo_paid = ? WHERE id = ?').bind(already + due, orderId).run();
      await log('Invoice ' + inv.number + (share === 1 ? ' marked paid' : ' half paid') + ' (' + due.toFixed(2) + ' received)');
    }
    if (share === 1 && viaQuote) {
      await env.DB.prepare('UPDATE quotes SET qbo_invoice_paid = 1, qbo_error = NULL WHERE id = ?').bind(quote.id).run();
    }
    return { state: share === 1 ? 'done' : 'half', invoice: inv.number };
  } catch (err) {
    await log('QuickBooks did not take it: ' + String(err && err.message || err).slice(0, 300));
    return { state: 'error', error: String(err && err.message || err) };
  }
}

/** Creates the QuickBooks estimate for a freshly built quote. */
async function syncEstimate(env, quoteId) {
  if (!(await qbo.isConfigured(env))) return null;
  const quote = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(quoteId).first();
  if (!quote || quote.qbo_estimate_id) return quote ? quote.qbo_estimate_id : null;
  try {
    const conf = await qbo.qboConfig(env);
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(quote.order_id).first();
    const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(order.customer_id).first();
    let qboCustomerId = customer.qbo_customer_id;
    if (!qboCustomerId) {
      qboCustomerId = await qbo.findOrCreateCustomer(env, conf, {
        name: customer.name, email: realEmail(customer.email), phone: customer.phone, company: customer.company,
      });
      await env.DB.prepare('UPDATE customers SET qbo_customer_id = ? WHERE id = ?')
        .bind(qboCustomerId, customer.id).run();
    }
    const lines = (await env.DB.prepare('SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY position')
      .bind(quoteId).all()).results;
    const est = await qbo.createEstimate(env, conf, {
      customerId: qboCustomerId,
      lines: lines.map((l) => ({ description: l.description, qty: l.qty, unit_cents: l.unit_cents })),
      ref: order.ref,
      validUntil: quote.valid_until,
      currency: conf.currency || null,
      // A quote that charges no OB must not carry the OB code into QuickBooks
      // either, or the books would show tax the customer was never asked for.
      // But this QuickBooks company insists every line has *a* tax code, so a
      // no-OB quote (private customers) gets the company's own 0% code.
      taxCode: quote.tax_cents > 0 ? (conf.taxCode || null) : null /* no OB: out of scope of tax */,
      customerEmail: realEmail(customer.email),
    });
    await env.DB.prepare('UPDATE quotes SET qbo_estimate_id = ?, qbo_estimate_no = ?, qbo_error = NULL WHERE id = ?')
      .bind(est.id, est.number, quoteId).run();
    await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
      .bind(quote.order_id, 'quickbooks', 'Estimate ' + est.number + ' created').run();
    return est.id;
  } catch (err) {
    await noteQboError(env, quoteId, err);
    return null;
  }
}

/** Turns the estimate into a paid invoice once the money has actually landed. */
async function syncInvoice(env, quoteId, how) {
  if (!(await qbo.isConfigured(env))) return;
  await ensureQuoteColumns(env);
  const quote = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(quoteId).first();
  if (!quote || (quote.qbo_invoice_id && quote.qbo_invoice_paid)) return;
  {
    // Part of this order was already recorded (paid half earlier): only the
    // rest may be added, or the invoice would end up overpaid.
    await ensureDueColumn(env);
    const part = await env.DB.prepare('SELECT qbo_paid FROM orders WHERE id = ?').bind(quote.order_id).first();
    if (part && part.qbo_paid) { await syncOrderBooks(env, quote.order_id); return; }
  }
  try {
    const conf = await qbo.qboConfig(env);
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(quote.order_id).first();
    const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(order.customer_id).first();
    let inv;
    if (quote.qbo_invoice_id) {
      // Made earlier on request; only the payment is still missing.
      inv = { id: quote.qbo_invoice_id, number: quote.qbo_invoice_no, total: quote.qbo_invoice_total ?? quote.total_cents / 100 };
    } else {
      let estimateId = quote.qbo_estimate_id;
      if (!estimateId) estimateId = await syncEstimate(env, quoteId);
      if (!estimateId) return;
      inv = await qbo.invoiceFromEstimate(env, conf, estimateId);
      await env.DB.prepare('UPDATE quotes SET qbo_invoice_id = ?, qbo_invoice_no = ?, qbo_invoice_total = ? WHERE id = ?')
        .bind(inv.id, inv.number, inv.total, quoteId).run();
    }
    // The amount comes off the invoice QuickBooks just built, not off our
    // cents, so no rounding gap can leave a balance of one cent open forever.
    await qbo.recordPayment(env, conf, {
      customerId: customer.qbo_customer_id,
      invoiceId: inv.id,
      amount: inv.total,
      currency: conf.currency || null,
      note: how || 'Paid online',
    });
    await env.DB.prepare('UPDATE quotes SET qbo_error = NULL, qbo_invoice_paid = 1 WHERE id = ?').bind(quoteId).run();
    await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
      .bind(quote.order_id, 'quickbooks', 'Invoice ' + inv.number + ' marked paid').run();
  } catch (err) {
    await noteQboError(env, quoteId, err);
  }
}

async function applyPaymentStatus(env, quote, status) {
  if (quote.sentoo_status === status) return false;
  const paid = status === 'success' || status === 'paid';
  await env.DB.prepare(
    `UPDATE quotes SET sentoo_status = ?, status = CASE WHEN ? THEN 'paid' ELSE status END,
     paid_at = CASE WHEN ? THEN datetime('now') ELSE paid_at END WHERE id = ?`,
  ).bind(status, paid ? 1 : 0, paid ? 1 : 0, quote.id).run();
  if (paid) {
    await env.DB.prepare("UPDATE orders SET status = 'paid', updated_at = datetime('now') WHERE id = ?")
      .bind(quote.order_id).run();
  }
  await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
    .bind(quote.order_id, 'payment', 'Sentoo status: ' + status).run();
  if (paid) await syncInvoice(env, quote.id, 'Paid online through Sentoo');
  return paid;
}

async function handleSentooWebhook(request, env) {
  // Sentoo sends the transaction id and nothing else. Fetch the real status,
  // apply it once, and always answer 200 so they stop retrying.
  let uid = null;
  try {
    const body = await request.json();
    uid = body.transaction_id || body.transaction || body.uid || null;
  } catch {
    const form = await request.formData().catch(() => null);
    uid = form?.get('transaction_id') || null;
  }
  if (!uid) return json({ ok: true, note: 'no transaction id' });

  const quote = await env.DB.prepare('SELECT * FROM quotes WHERE sentoo_uid = ?').bind(uid).first();
  if (!quote) return json({ ok: true, note: 'unknown transaction' });

  let status;
  try {
    ({ status } = await fetchStatus(env, uid));
  } catch (err) {
    // Sentoo unreachable: 500 makes them retry with backoff, which is what we want.
    return json({ error: err.message }, 500);
  }

  await applyPaymentStatus(env, quote, status);
  return json({ ok: true, status });
}

/** Everything that still needs doing, soonest first. Shared by the to-do list and the morning brief. */
async function todoRows(env) {
  await ensureDueColumn(env);
  const rows = await env.DB.prepare(
      `SELECT o.id, o.ref, o.mode, o.status, o.material, o.colour, o.quantity, o.project_type, o.notes, o.source,
              o.due_date, o.payment, o.price_cents, o.created_at, c.name customer_name, c.company customer_company, c.phone customer_phone,
              (SELECT COUNT(*) FROM order_files f WHERE f.order_id = o.id) files,
              (SELECT q.total_cents FROM quotes q WHERE q.order_id = o.id AND q.status != 'draft' ORDER BY q.id DESC LIMIT 1) quote_cents
       FROM orders o JOIN customers c ON c.id = o.customer_id
       WHERE o.status IN ('new','quoted','approved','printing','ready')
          OR (o.status = 'delivered' AND COALESCE(o.payment, '') <> 'full')
       ORDER BY o.due_date IS NULL, o.due_date, o.created_at
       LIMIT 300`,
    ).all();
  return rows.results;
}

/** Orders with their value and what came in, and one line per payment. Shared by the Money tab and the Friday report. */
async function moneyRows(env) {
    const rows = (await env.DB.prepare(
    `SELECT o.id, o.ref, o.mode, o.status, o.source, o.notes, o.price_cents, o.payment, o.created_at, o.updated_at,
            c.id customer_id, c.name customer_name, c.company customer_company,
            (SELECT q.total_cents FROM quotes q WHERE q.order_id = o.id AND q.status != 'draft' ORDER BY q.id DESC LIMIT 1) quote_cents,
            (SELECT SUM(q.total_cents) FROM quotes q WHERE q.order_id = o.id AND q.paid_at IS NOT NULL) quote_paid_cents,
            (SELECT MAX(q.paid_at) FROM quotes q WHERE q.order_id = o.id AND q.paid_at IS NOT NULL) quote_paid_at,
            (SELECT MAX(e.created_at) FROM order_events e WHERE e.order_id = o.id AND e.detail = 'Paid in full') full_at,
            (SELECT MAX(e.created_at) FROM order_events e WHERE e.order_id = o.id AND e.detail = 'Paid half') half_at
     FROM orders o JOIN customers c ON c.id = o.customer_id`,
  ).all()).results;
  // One line per payment: [date, cents, order].
  const payments = [];
  const orders = rows.map((o) => {
    const value = o.price_cents || o.quote_cents || o.quote_paid_cents || 0;
    let received = 0;
    if (o.quote_paid_cents) {
      received = o.quote_paid_cents;
      payments.push({ at: o.quote_paid_at, cents: received, how: 'Paid online', o });
    } else if (o.payment === 'full' && value) {
      received = value;
      payments.push({ at: o.full_at || o.updated_at, cents: value, how: 'Paid', o });
    } else if (o.payment === 'half' && value) {
      received = Math.round(value / 2);
      payments.push({ at: o.half_at || o.updated_at, cents: received, how: 'Paid half', o });
    }
    return { ...o, value, received };
  });
  const what = (o) => o.mode === 'dev' ? 'Web / app' : ((String(o.notes || '').match(/^Order: ([^\n]+)/) || [])[1] || 'Other 3D prints');
  return { orders, payments, what };
}

/** The Friday report's view of the money: plain rows for weekly.js. */
async function weeklyMoney(env) {
  const { orders, payments, what } = await moneyRows(env);
  const name = (o) => o.customer_company || o.customer_name;
  return {
    orders: orders.map((o) => ({ ref: o.ref, name: name(o), what: what(o), value: o.value, received: o.received, status: o.status, created_at: o.created_at })),
    payments: payments.map((x) => ({ at: x.at, cents: x.cents, ref: x.o.ref, name: name(x.o), what: what(x.o) })),
  };
}

// ----------------------------------------------------------------- admin API

export async function adminRoutes(request, env, url, email) {
  const p = url.pathname.replace(/^\/api\/admin/, '');
  const method = request.method;
  await ensureDueColumn(env);

  // Money: what came in, per month and per year. Each order is worth its
  // agreed price, or else its latest quote. Money counts as received when a
  // quote was paid online (on its paid date), or when the order was marked
  // Paid / Paid half by hand (on the date that was tapped).
  // The dashboard's business numbers: this month against last, how many quotes
  // turn into work, and which quotes are going cold.
  if (p === '/insights' && method === 'GET') {
    const { orders, payments } = await moneyRows(env);
    const nowMs = Date.now();
    const today = localParts(nowMs).day;
    const thisM = today.slice(0, 7);
    const lm = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1));
    const lastM = lm.toISOString().slice(0, 7);
    const mOf = (iso) => String(iso || '').slice(0, 7);
    const sumIn = (m) => payments.filter((x) => mOf(x.at) === m).reduce((a, x) => a + x.cents, 0);
    const cntIn = (m) => orders.filter((o) => mOf(o.created_at) === m && o.status !== 'lost').length;
    const ms = (iso) => Date.parse(String(iso || '').replace(' ', 'T') + 'Z') || 0;
    const recent = orders.filter((o) => nowMs - ms(o.created_at) < 90 * 864e5);
    const won = recent.filter((o) => ['approved', 'printing', 'ready', 'delivered', 'paid', 'closed'].includes(o.status)).length;
    const lost = recent.filter((o) => o.status === 'lost').length;
    const valued = recent.filter((o) => o.value > 0 && o.status !== 'lost' && o.status !== 'quoted' && o.status !== 'new');
    const quoted = orders.filter((o) => o.status === 'quoted');
    const weeks = Array(8).fill(0);
    for (const x of payments) {
      const w = Math.floor((nowMs - ms(x.at)) / (7 * 864e5));
      if (w >= 0 && w < 8) weeks[7 - w] += x.cents;
    }
    return json({
      month: { received: sumIn(thisM), orders: cntIn(thisM) },
      last: { received: sumIn(lastM), orders: cntIn(lastM) },
      winRate: won + lost ? Math.round(100 * won / (won + lost)) : null,
      decided: won + lost,
      average: valued.length ? Math.round(valued.reduce((a, o) => a + o.value, 0) / valued.length) : 0,
      quotes: {
        waiting: quoted.length,
        value: quoted.reduce((a, o) => a + (o.value || 0), 0),
        cold: quoted.filter((o) => nowMs - ms(o.updated_at) > 7 * 864e5).length,
      },
      weeks,
    });
  }

  if (p === '/money' && method === 'GET') {
    const { orders, payments, what } = await moneyRows(env);
    const year = Number(url.searchParams.get('year')) || new Date().getUTCFullYear();
    const yearOf = (iso) => Number(String(iso || '').slice(0, 4));
    const monthOf = (iso) => Number(String(iso || '').slice(5, 7)) - 1;
    const years = [...new Set([new Date().getUTCFullYear(), ...orders.map((o) => yearOf(o.created_at)), ...payments.map((x) => yearOf(x.at))])]
      .filter(Boolean).sort((a, b) => b - a);
    const received = Array(12).fill(0), booked = Array(12).fill(0), count = Array(12).fill(0);
    const bySource = {}, byWhat = {}, byCustomer = {};
    for (const x of payments) {
      if (yearOf(x.at) !== year) continue;
      received[monthOf(x.at)] += x.cents;
      const src = x.o.source === 'counter' ? 'Added by hand' : x.o.source === 'whatsapp' ? 'Website, then WhatsApp' : 'Website';
      bySource[src] = (bySource[src] || 0) + x.cents;
      byWhat[what(x.o)] = (byWhat[what(x.o)] || 0) + x.cents;
      const who = x.o.customer_company || x.o.customer_name;
      byCustomer[who] = (byCustomer[who] || 0) + x.cents;
    }
    for (const o of orders) {
      if (yearOf(o.created_at) !== year || o.status === 'lost') continue;
      booked[monthOf(o.created_at)] += o.value;
      count[monthOf(o.created_at)] += 1;
    }
    const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, cents]) => ({ name, cents }));
    const owed = orders
      .filter((o) => o.value > o.received && !['lost', 'closed'].includes(o.status))
      .map((o) => ({ id: o.id, ref: o.ref, name: o.customer_company || o.customer_name, what: what(o), value: o.value, owed: o.value - o.received, payment: o.payment, status: o.status }))
      .sort((a, b) => b.owed - a.owed);
    const sum = (arr) => arr.reduce((a, b) => a + b, 0);
    const allTime = sum(payments.map((x) => x.cents));
    return json({
      year, years,
      received, booked, count,
      totals: {
        received: sum(received), booked: sum(booked), orders: sum(count),
        average: sum(count) ? Math.round(sum(booked) / sum(count)) : 0,
        owed: sum(owed.map((o) => o.owed)), allTime,
      },
      bySource: top(bySource, 5), byWhat: top(byWhat, 8), topCustomers: top(byCustomer, 8),
      owed: owed.slice(0, 30),
      recent: payments.filter((x) => yearOf(x.at) === year).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 15)
        .map((x) => ({ at: x.at, cents: x.cents, how: x.how, id: x.o.id, ref: x.o.ref, name: x.o.customer_company || x.o.customer_name })),
    });
  }

  // The to-do list: everything that still needs doing, soonest first, then
  // what is printed and waiting to be picked up.
  if (p === '/weekly' && method === 'GET') {
    return json({ report: buildWeekly(await weeklyMoney(env), Date.now()), off: (await getSetting(env, 'weekly_off')) === '1' });
  }
  if (p === '/weekly' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    if ('off' in body) await setSetting(env, 'weekly_off', body.off ? '1' : null);
    if (body.send_now) {
      const r = buildWeekly(await weeklyMoney(env), Date.now());
      return json({ ok: true, report: r, devices: await notifyDevices(env, { title: r.title, body: r.body, url: '/admin' }) });
    }
    return json({ ok: true, off: (await getSetting(env, 'weekly_off')) === '1' });
  }

  if (p === '/brief' && method === 'GET') {
    const today = localParts(Date.now()).day;
    return json({ today, brief: buildBrief(await todoRows(env), today), off: (await getSetting(env, 'brief_off')) === '1' });
  }
  if (p === '/brief' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    if ('off' in body) await setSetting(env, 'brief_off', body.off ? '1' : null);
    if (body.send_now) {
      const today = localParts(Date.now()).day;
      const brief = buildBrief(await todoRows(env), today);
      const sent = brief ? await notifyDevices(env, { title: brief.title, body: brief.body, url: '/admin' }) : 0;
      return json({ ok: true, brief, devices: sent });
    }
    return json({ ok: true, off: (await getSetting(env, 'brief_off')) === '1' });
  }

  if (p === '/pricing' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const v = Number(String(body.per_gram ?? '').replace(',', '.'));
    if (!(v > 0 && v < 100)) return bad('Price per gram must be a number like 0.22');
    await setSetting(env, 'price_per_gram', String(v));
    return json({ ok: true, per_gram: v });
  }
  const reweigh = p.match(/^\/files\/(\d+)\/weigh$/);
  if (reweigh && method === 'POST') {
    await ensureWeighColumns(env);
    await env.DB.prepare('UPDATE order_files SET weigh_status = NULL, grams = NULL, weigh_note = NULL WHERE id = ?').bind(Number(reweigh[1])).run();
    return json({ ok: true });
  }

  if (p === '/todo' && method === 'GET') {
    return json({ orders: await todoRows(env) });
  }

  if (p === '/me') {
    const g = await gmailConfig(env);
    const qc = await qbo.qboConfig(env);
    return json({
      email,
      sentoo: isMock(env) ? 'mock' : 'live',
      ntfy: { topic: await ntfyTopic(env) },
      pin: { configured: await pinConfigured(env), viaPin: await pinSession(request, env) },
      push: { devices: await deviceCount(env), key: (await vapidKeys(env)).publicKey },
      gmail: { connected: Boolean(g.clientId && g.clientSecret && g.refreshToken), hasApp: Boolean(g.clientId && g.clientSecret), account: g.account },
      qbo: {
        connected: Boolean(qc.clientId && qc.clientSecret && qc.refreshToken && qc.realmId),
        hasApp: Boolean(qc.clientId && qc.clientSecret),
        company: qc.company, currency: qc.currency, sandbox: qc.sandbox,
        taxPerLine: qc.taxPerLine, taxCode: qc.taxCode, taxCodeName: qc.taxCodeName,
        needsReconnect: qc.needsReconnect,
      },
    });
  }

  // --- sign-in PIN ---------------------------------------------------------
  if (p === '/pin' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    try {
      await setPin(env, String(body.pin || ''));
    } catch (e) {
      return bad(e.message);
    }
    // Changing the PIN signs every device out, except the one that changed it.
    return json({ ok: true }, 200, { 'set-cookie': await issueSession(env) });
  }

  // --- our own phone notifications (Web Push) ---------------------------
  if (p === '/push/subscribe' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    try {
      await addDevice(env, body.endpoint, body.label);
    } catch (e) {
      return bad(e.message);
    }
    return json({ ok: true, devices: await deviceCount(env) });
  }
  if (p === '/push/unsubscribe' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    await removeDevice(env, body.endpoint);
    return json({ ok: true, devices: await deviceCount(env) });
  }
  if (p === '/push/test' && method === 'POST') {
    const n = await notifyDevices(env, { title: 'A3D back office', body: 'Notifications are working. New orders will show up here.', url: '/admin' });
    return n ? json({ ok: true, sent: n }) : bad('No device got it. Turn notifications on for this device first.', 502);
  }

  // --- phone notifications through ntfy -------------------------------
  if (p === '/ntfy/setup' && method === 'POST') {
    const topic = (await ntfyTopic(env)) || (await createTopic(env));
    return json({ ok: true, topic });
  }
  if (p === '/ntfy/test' && method === 'POST') {
    const ok = await push(env, { title: 'A3D back office', message: 'Phone notifications are working. New orders will show up here.', tags: 'white_check_mark', click: 'https://app.a3dprinting.com/admin' });
    return ok ? json({ ok: true }) : bad('Could not send. Set up notifications first.', 502);
  }
  if (p === '/ntfy/off' && method === 'POST') {
    await clearTopic(env);
    return json({ ok: true });
  }

  // --- connecting Gmail, all of it from inside the back office ----------
  // The client id and secret are written straight to settings and never read
  // back out. The consent step happens in Adrian's own browser, and Google
  // hands the refresh token to this Worker, so nothing sensitive is ever shown
  // on screen or pasted into a chat.

  if (p === '/gmail/app' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const id = String(body.client_id || '').trim();
    const secret = String(body.client_secret || '').trim();
    if (!id || !secret) return bad('Both the client id and the client secret are needed.');
    if (!/\.apps\.googleusercontent\.com$/.test(id)) {
      return bad('That does not look like a Google client id. It ends in .apps.googleusercontent.com');
    }
    await setSetting(env, 'gmail_client_id', id);
    await setSetting(env, 'gmail_client_secret', secret);
    return json({ ok: true, redirectUri: url.origin + '/api/admin/gmail/callback' });
  }

  if (p === '/gmail/start' && method === 'GET') {
    const conf = await gmailConfig(env);
    if (!conf.clientId || !conf.clientSecret) return bad('Save the client id and secret first.');
    const state = crypto.randomUUID();
    await setSetting(env, 'gmail_oauth_state', state + '|' + Date.now());
    const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    auth.searchParams.set('client_id', conf.clientId);
    auth.searchParams.set('redirect_uri', url.origin + '/api/admin/gmail/callback');
    auth.searchParams.set('response_type', 'code');
    auth.searchParams.set('scope', GMAIL_SCOPES);
    auth.searchParams.set('access_type', 'offline');
    auth.searchParams.set('prompt', 'consent');
    auth.searchParams.set('login_hint', env.ADMIN_EMAIL || '');
    auth.searchParams.set('state', state);
    return Response.redirect(auth.toString(), 302);
  }

  if (p === '/gmail/callback' && method === 'GET') {
    const done = (msg, ok) => Response.redirect(url.origin + '/admin#/settings?' +
      (ok ? 'connected=gmail' : 'error=' + encodeURIComponent(msg)), 302);
    const err = url.searchParams.get('error');
    if (err) return done(err === 'access_denied' ? 'You cancelled the Google approval.' : err, false);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const saved = await getSetting(env, 'gmail_oauth_state');
    await setSetting(env, 'gmail_oauth_state', null);
    if (!code || !saved || saved.split('|')[0] !== state) return done('That approval link was stale. Try Connect again.', false);
    if (Date.now() - Number(saved.split('|')[1] || 0) > 15 * 60 * 1000) return done('That approval took too long. Try Connect again.', false);
    const conf = await gmailConfig(env);
    try {
      const res = await exchangeCode(conf.clientId, conf.clientSecret, code, url.origin + '/api/admin/gmail/callback');
      await setSetting(env, 'gmail_refresh_token', res.refreshToken);
      if (res.account) await setSetting(env, 'gmail_email', res.account);
    } catch (e) {
      return done(e.message, false);
    }
    return done('', true);
  }

  if (p === '/gmail/test' && method === 'POST') {
    if (!(await gmailReady(env))) return bad('Gmail is not connected yet.');
    const conf = await gmailConfig(env);
    try {
      await sendMail(env, {
        to: env.ADMIN_EMAIL,
        subject: env.BUSINESS_NAME + ' back office: mail is working',
        text: 'This is the test message from the back office. Quotes will go out from ' +
          (conf.account || env.ADMIN_EMAIL) + ' and land in that Sent folder.',
        html: '<p>This is the test message from the back office.</p><p>Quotes will go out from <b>' +
          (conf.account || env.ADMIN_EMAIL) + '</b> and land in that Sent folder.</p>',
      });
    } catch (e) {
      return bad('Google refused the send: ' + e.message, 502);
    }
    return json({ ok: true, sentTo: env.ADMIN_EMAIL });
  }

  // --- connecting QuickBooks, same shape as Gmail ------------------------

  if (p === '/qbo/app' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const id = String(body.client_id || '').trim();
    const secret = String(body.client_secret || '').trim();
    if (!id || !secret) return bad('Both the client id and the client secret are needed.');
    await setSetting(env, 'qbo_client_id', id);
    await setSetting(env, 'qbo_client_secret', secret);
    await setSetting(env, 'qbo_sandbox', body.sandbox ? '1' : null);
    return json({ ok: true, redirectUri: url.origin + '/api/admin/qbo/callback' });
  }

  if (p === '/qbo/start' && method === 'GET') {
    const conf = await qbo.qboConfig(env);
    if (!conf.clientId || !conf.clientSecret) return bad('Save the client id and secret first.');
    const state = crypto.randomUUID();
    await setSetting(env, 'qbo_oauth_state', state + '|' + Date.now());
    const ep = await qbo.endpoints(env, conf.sandbox);
    const auth = new URL(ep.authorization_endpoint);
    auth.searchParams.set('client_id', conf.clientId);
    auth.searchParams.set('redirect_uri', url.origin + '/api/admin/qbo/callback');
    auth.searchParams.set('response_type', 'code');
    auth.searchParams.set('scope', qbo.QBO_SCOPES);
    auth.searchParams.set('state', state);
    return Response.redirect(auth.toString(), 302);
  }

  if (p === '/qbo/callback' && method === 'GET') {
    const done = (msg, ok) => Response.redirect(url.origin + '/admin#/settings?' +
      (ok ? 'connected=quickbooks' : 'error=' + encodeURIComponent(msg)), 302);
    const err = url.searchParams.get('error');
    if (err) return done(err === 'access_denied' ? 'You cancelled the QuickBooks approval.' : err, false);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const realmId = url.searchParams.get('realmId');
    const saved = await getSetting(env, 'qbo_oauth_state');
    await setSetting(env, 'qbo_oauth_state', null);
    if (!code || !saved || saved.split('|')[0] !== state) return done('That approval link was stale. Try Connect again.', false);
    if (!realmId) return done('QuickBooks did not say which company to use. Try Connect again.', false);
    const conf = await qbo.qboConfig(env);
    try {
      const res = await qbo.exchangeCode(env, conf, code, url.origin + '/api/admin/qbo/callback');
      await setSetting(env, 'qbo_refresh_token', res.refreshToken);
      await setSetting(env, 'qbo_realm_id', realmId);
      // Read the company back so the back office can show which one is wired
      // up, and so estimates are raised in the currency QuickBooks expects.
      const now = await qbo.qboConfig(env);
      const info = await qbo.companyInfo(env, now);
      await setSetting(env, 'qbo_company', info.name);
      await setSetting(env, 'qbo_currency', info.currency);
      await setSetting(env, 'qbo_tax_per_line', info.taxPerLine ? '1' : '0');
    } catch (e) {
      return done(e.message, false);
    }
    return done('', true);
  }

  // The owner picks his own tax code because only he knows whether A3D charges
  // OB, and at what rate. Guessing here would put a wrong number on a real
  // invoice, which is worse than putting none on at all.
  if (p === '/qbo/taxcodes' && method === 'GET') {
    const conf = await qbo.qboConfig(env);
    if (!conf.realmId) return bad('Connect QuickBooks first.');
    try {
      return json({ codes: await qbo.taxCodes(env, conf), chosen: conf.taxCode || '' });
    } catch (e) {
      return bad(e.message);
    }
  }

  if (p === '/qbo/taxcode' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '');
    // The quote total and the QuickBooks invoice have to agree to the cent, or
    // the customer pays one number while the books expect another. So the rate
    // the quote charges is taken from the code itself rather than typed in
    // twice and left to drift apart.
    if (!id) {
      await setSetting(env, 'qbo_tax_code', null);
      await setSetting(env, 'qbo_tax_code_name', null);
      await setSetting(env, 'tax_rate_pct', '0');
      return json({ ok: true, chosen: '', pct: 0 });
    }
    const conf = await qbo.qboConfig(env);
    const codes = await qbo.taxCodes(env, conf).catch(() => []);
    const hit = codes.find((c) => c.id === id);
    if (!hit) return bad('QuickBooks does not have that tax code.');
    await setSetting(env, 'qbo_tax_code', hit.id);
    await setSetting(env, 'qbo_tax_code_name', hit.name);
    await setSetting(env, 'tax_rate_pct', String(hit.pct || 0));
    return json({ ok: true, chosen: hit.id, name: hit.name, pct: hit.pct || 0 });
  }

  if (p === '/qbo/accounts' && method === 'GET') {
    const conf = await qbo.qboConfig(env);
    if (!conf.realmId) return bad('Connect QuickBooks first.');
    try { return json({ accounts: await qbo.accounts(env, conf) }); } catch (e) { return bad(e.message); }
  }

  // A bill from a statement: {vendor, date, due?, ref?, memo?, lines:[{description, amount, account}],
  // payments?:[{date, amount, bank}]}. account and bank are QuickBooks account ids or exact names.
  if (p === '/qbo/bill' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const conf = await qbo.qboConfig(env);
    if (!conf.realmId) return bad('Connect QuickBooks first.');
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length || lines.some((l) => !(Number(l.amount) > 0))) return bad('Every bill line needs an amount above zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ''))) return bad('Bill date must be YYYY-MM-DD.');
    try {
      const accs = await qbo.accounts(env, conf);
      const pick = (v) => {
        const s = String(v || '').trim();
        const hit = accs.find((a) => a.id === s) || accs.find((a) => a.name.toLowerCase() === s.toLowerCase());
        if (!hit) throw new Error('QuickBooks has no account called "' + s + '"');
        return hit.id;
      };
      // Every account is checked before anything is written, so a typo never leaves half a bill behind.
      const billLines = lines.map((l) => ({ description: l.description, amount: l.amount, accountId: pick(l.account) }));
      const pays = (Array.isArray(body.payments) ? body.payments : []).map((x) => ({ ...x, bankId: pick(x.bank) }));
      const vendor = await qbo.findOrCreateVendor(env, conf, body.vendor);
      const bill = await qbo.createBill(env, conf, {
        vendorId: vendor.id, date: body.date, due: body.due, ref: body.ref, memo: body.memo, lines: billLines,
      });
      const paid = [];
      for (const pay of pays) {
        const r = await qbo.payBill(env, conf, { vendorId: vendor.id, billId: bill.id, amount: pay.amount, date: pay.date, bankId: pay.bankId, note: pay.note });
        paid.push({ ...r, amount: Number(pay.amount), date: pay.date });
      }
      return json({ ok: true, vendor, bill, payments: paid });
    } catch (e) {
      return bad(e.message);
    }
  }

  // A statement as expenses: {vendor, owed_account?, date, ref?, memo?, lines:[{description, amount, account}],
  // payments?:[{date, amount, bank}]}. The lines are booked on the owed account (made if missing), so its
  // balance is what is still owed; each payment is a transfer from the bank into it.
  if (p === '/qbo/expense' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const conf = await qbo.qboConfig(env);
    if (!conf.realmId) return bad('Connect QuickBooks first.');
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length || lines.some((l) => !(Number(l.amount) > 0))) return bad('Every line needs an amount above zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ''))) return bad('Date must be YYYY-MM-DD.');
    try {
      const accs = await qbo.accounts(env, conf);
      const pick = (v) => {
        const s = String(v || '').trim();
        const hit = accs.find((a) => a.id === s) || accs.find((a) => a.name.toLowerCase() === s.toLowerCase());
        if (!hit) throw new Error('QuickBooks has no account called "' + s + '"');
        return hit.id;
      };
      const expLines = lines.map((l) => ({ description: l.description, amount: l.amount, accountId: pick(l.account) }));
      const pays = (Array.isArray(body.payments) ? body.payments : []).map((x) => ({ ...x, bankId: pick(x.bank) }));
      const vendor = body.vendor ? await qbo.findOrCreateVendor(env, conf, body.vendor) : null;
      const owed = await qbo.findOrCreateAccount(env, conf, body.owed_account || ('Owed to ' + (body.vendor || 'supplier')), 'Credit Card');
      const exp = await qbo.createExpense(env, conf, { payFromId: owed.id, vendorId: vendor && vendor.id, date: body.date, ref: body.ref, memo: body.memo, lines: expLines });
      const paid = [];
      for (const pay of pays) {
        const r = await qbo.transfer(env, conf, { fromId: pay.bankId, toId: owed.id, amount: pay.amount, date: pay.date, note: pay.note });
        paid.push({ ...r, amount: Number(pay.amount), date: pay.date });
      }
      return json({ ok: true, vendor, owed_account: owed, expense: exp, payments: paid });
    } catch (e) {
      return bad(e.message);
    }
  }

  // One share of an order billed to its own customer: {order_ref, customer, lines:[{description, qty, unit_cents}], tax?}.
  // The order stays one order in the back office; each share is its own QuickBooks invoice.
  if (p === '/qbo/split-invoice' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const conf = await qbo.qboConfig(env);
    if (!conf.realmId) return bad('Connect QuickBooks first.');
    const order = await env.DB.prepare('SELECT id, ref FROM orders WHERE ref = ?').bind(String(body.order_ref || '')).first();
    if (!order) return bad('No order ' + body.order_ref);
    const lines = (Array.isArray(body.lines) ? body.lines : []).map((l) => ({ description: String(l.description || ''), qty: Number(l.qty || 1), unit_cents: Math.round(Number(l.unit_cents)) }));
    if (!lines.length || lines.some((l) => !l.description || !(l.qty > 0) || !(l.unit_cents >= 0))) return bad('Bad invoice line');
    if (!String(body.customer || '').trim()) return bad('Customer name needed');
    try {
      const customerId = await qbo.findOrCreateCustomer(env, conf, { name: String(body.customer).trim() });
      const inv = await qbo.createInvoice(env, conf, {
        customerId, lines, ref: order.ref, currency: conf.currency || null,
        taxCode: body.tax === false ? null /* no OB: out of scope of tax */ : (conf.taxCode || null),
      });
      const pdf = await qbo.invoicePdf(env, conf, inv.id);
      let bin = ''; for (let i = 0; i < pdf.length; i += 0x8000) bin += String.fromCharCode.apply(null, pdf.subarray(i, i + 0x8000));
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(order.id, 'quickbooks', 'Invoice ' + inv.number + ' for ' + String(body.customer).trim() + ' (' + inv.total + ')').run();
      return json({ ok: true, customer_id: customerId, invoice: inv, pdf_b64: btoa(bin) });
    } catch (e) {
      return bad(e.message);
    }
  }

  if (p === '/qbo/disconnect' && method === 'POST') {
    // Tell Intuit we are done before forgetting our own copy, so the grant is
    // actually gone rather than merely forgotten on our side.
    const revoked = await qbo.revokeToken(env).catch(() => false);
    for (const k of ['qbo_client_id', 'qbo_client_secret', 'qbo_refresh_token', 'qbo_realm_id',
      'qbo_sandbox', 'qbo_company', 'qbo_currency', 'qbo_oauth_state',
      'qbo_tax_per_line', 'qbo_tax_code', 'qbo_tax_code_name',
      'qbo_access_token', 'qbo_access_expires', 'qbo_needs_reconnect']) {
      await setSetting(env, k, null);
    }
    return json({ ok: true, revoked });
  }

  if (p === '/gmail/disconnect' && method === 'POST') {
    for (const k of ['gmail_client_id', 'gmail_client_secret', 'gmail_refresh_token', 'gmail_email', 'gmail_oauth_state']) {
      await setSetting(env, k, null);
    }
    return json({ ok: true });
  }

  if (p === '/stats' && method === 'GET') {
    const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
    const [byStatus, recent, visits, topPages, referrers, series] = await Promise.all([
      env.DB.prepare('SELECT status, COUNT(*) n FROM orders GROUP BY status').all(),
      env.DB.prepare(
        `SELECT o.*, c.name customer_name FROM orders o JOIN customers c ON c.id = o.customer_id
         ORDER BY o.created_at DESC LIMIT 8`,
      ).all(),
      env.DB.prepare(
        'SELECT COUNT(*) views, COUNT(DISTINCT visitor) visitors FROM events WHERE day >= ?',
      ).bind(since).first(),
      env.DB.prepare(
        'SELECT path, COUNT(*) n FROM events WHERE day >= ? GROUP BY path ORDER BY n DESC LIMIT 8',
      ).bind(since).all(),
      env.DB.prepare(
        `SELECT referrer, COUNT(*) n FROM events WHERE day >= ? AND referrer IS NOT NULL
         GROUP BY referrer ORDER BY n DESC LIMIT 8`,
      ).bind(since).all(),
      env.DB.prepare(
        `SELECT day, COUNT(DISTINCT visitor) visitors FROM events WHERE day >= ?
         GROUP BY day ORDER BY day`,
      ).bind(since).all(),
    ]);
    const requests = await env.DB.prepare(
      "SELECT COUNT(*) n FROM orders WHERE created_at >= datetime('now', '-30 days')",
    ).first();
    return json({
      byStatus: byStatus.results,
      recent: recent.results,
      visits,
      topPages: topPages.results,
      referrers: referrers.results,
      series: series.results,
      requests30: requests.n,
      conversion: visits.visitors ? +(100 * requests.n / visits.visitors).toFixed(1) : 0,
    });
  }

  if (p === '/orders' && method === 'GET') {
    const status = url.searchParams.get('status');
    const q = url.searchParams.get('q');
    let sql = `SELECT o.*, c.name customer_name, c.email customer_email, c.company customer_company, c.phone customer_phone,
               (SELECT COUNT(*) FROM order_files f WHERE f.order_id = o.id) files,
               (SELECT q.total_cents FROM quotes q WHERE q.order_id = o.id AND q.status != 'draft' ORDER BY q.id DESC LIMIT 1) quote_cents
               FROM orders o JOIN customers c ON c.id = o.customer_id WHERE 1=1`;
    const binds = [];
    if (status && status !== 'all') { sql += ' AND o.status = ?'; binds.push(status); }
    if (q) {
      sql += ' AND (o.ref LIKE ? OR c.name LIKE ? OR c.email LIKE ? OR c.company LIKE ? OR o.notes LIKE ? OR c.phone LIKE ?)';
      binds.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY o.created_at DESC LIMIT 200';
    const rows = await env.DB.prepare(sql).bind(...binds).all();
    return json({ orders: rows.results });
  }

  // The "Put in QuickBooks" button, for orders paid before this existed or
  // when QuickBooks was not connected at the time.
  const booksMatch = p.match(/^\/orders\/(\d+)\/books$/);
  if (booksMatch && method === 'POST') {
    const res = await syncOrderBooks(env, Number(booksMatch[1]));
    if (res.state === 'off') return bad('QuickBooks is not connected. Connect it in Settings, Accounting.');
    if (res.state === 'error') return bad('QuickBooks said: ' + res.error);
    if (res.state === 'noprice') return bad('This order has no price yet. Set the agreed price first.');
    if (res.state === 'none') return bad('Mark the order paid or half paid first.');
    return json({ ok: true, books: res });
  }

  // The time calculator: the same planner with no order behind it, for "can I
  // have 500 by Friday?" before there is an order. Nothing is saved.
  if (p === '/plan' && (method === 'GET' || method === 'POST')) {
    const printers = await listPrinters(env);
    if (method === 'GET') return json({ printers, inputs: null, plan: null });
    const body = await request.json().catch(() => ({}));
    const inputs = readInputs(body, {}, printers);
    if (inputs.error) return bad(inputs.error);
    // "What if I had ten?": printers he does not own yet, on top of the ones picked.
    const extra = Math.max(0, Math.min(50, Math.round(Number(body.extra_printers)) || 0));
    for (let i = 1; i <= extra; i++) inputs.printers.push('Extra ' + i);
    return json({ printers, inputs, plan: planPrint(inputs) });
  }

  // The print planner. GET draws the saved plan again from "now" (or from its
  // own start time); POST works a plan out and, unless it is only a preview,
  // keeps it on the order.
  const planMatch = p.match(/^\/orders\/(\d+)\/plan$/);
  if (planMatch && (method === 'GET' || method === 'POST')) {
    const id = Number(planMatch[1]);
    const order = await env.DB.prepare('SELECT id, ref, quantity, due_date, print_plan FROM orders WHERE id = ?').bind(id).first();
    if (!order) return bad('No such order', 404);
    const printers = await listPrinters(env);
    await ensureWeighColumns(env);
    const weighed = (await env.DB.prepare("SELECT SUM(grams) g FROM order_files WHERE order_id = ? AND weigh_status = 'done'").bind(id).first())?.g || null;
    let saved = null;
    try { saved = order.print_plan ? JSON.parse(order.print_plan) : null; } catch { saved = null; }
    const orderQty = parseInt(String(order.quantity || '').replace(/[^\d]/g, ''), 10) || null;
    const answer = async (inputs) => {
      const plan = inputs ? planPrint(inputs) : null;
      return json({
        printers, inputs, plan, weighed: weighed ? Math.round(weighed * 100) / 100 : null, qty: orderQty, due: order.due_date || null,
        verdict: plan ? dueVerdict(plan, order.due_date) : null,
        stock: await stockCheck(env, id, (inputs && inputs.qty) || orderQty || 1),
      });
    };
    if (method === 'GET') {
      // A printer renamed or sold since the plan was saved drops out quietly.
      if (saved) {
        saved.printers = (saved.printers || []).filter((n) => printers.some((x) => x.name === n));
        if (!saved.printers.length) saved.printers = printers.map((x) => x.name);
      }
      return answer(saved);
    }
    const body = await request.json().catch(() => ({}));
    if (body.clear) {
      await env.DB.prepare('UPDATE orders SET print_plan = NULL WHERE id = ?').bind(id).run();
      return answer(null);
    }
    const inputs = readInputs(body, order, printers);
    if (inputs.error) return bad(inputs.error);
    // "Now" is pinned the moment the plan is made, so it reads the same tomorrow.
    if (!inputs.start) inputs.start = new Date().toISOString();
    if (!body.preview) {
      await env.DB.prepare('UPDATE orders SET print_plan = ? WHERE id = ?').bind(JSON.stringify(inputs), id).run();
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(id, 'note', planSummary(planPrint(inputs))).run();
    }
    return answer(inputs);
  }

  const orderMatch = p.match(/^\/orders\/(\d+)$/);
  if (orderMatch && method === 'GET') {
    const id = Number(orderMatch[1]);
    const order = await env.DB.prepare(
      `SELECT o.*, c.name customer_name, c.email customer_email, c.phone customer_phone,
              c.company customer_company, c.qbo_customer_id customer_qbo_id
       FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?`,
    ).bind(id).first();
    if (!order) return bad('No such order', 404);
    await ensureWeighColumns(env);
    const [files, events, quotes] = await Promise.all([
      env.DB.prepare('SELECT * FROM order_files WHERE order_id = ? ORDER BY id').bind(id).all(),
      env.DB.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY id DESC').bind(id).all(),
      env.DB.prepare('SELECT * FROM quotes WHERE order_id = ? ORDER BY id DESC').bind(id).all(),
    ]);
    const history = await env.DB.prepare(
      'SELECT id, ref, status, created_at FROM orders WHERE customer_id = ? AND id != ? ORDER BY id DESC LIMIT 10',
    ).bind(order.customer_id, id).all();
    const lines = quotes.results.length
      ? (await env.DB.prepare('SELECT * FROM quote_lines WHERE quote_id IN (SELECT id FROM quotes WHERE order_id = ?) ORDER BY quote_id, position').bind(id).all()).results
      : [];
    // The quote builder needs the price list and the tax rate so it can price a
    // line the moment it is picked, and show the same total the server will save.
    const priceList = await env.DB.prepare(
      'SELECT id, sku, name, description, unit_cents FROM price_list WHERE active = 1 ORDER BY position, id',
    ).all();
    const taxPct = Number((await env.DB.prepare("SELECT value FROM settings WHERE key = 'tax_rate_pct'").first())?.value || 0);
    return json({
      order, files: files.results, events: events.results, quotes: quotes.results, per_gram: await perGram(env),
      lines, history: history.results, gmail: await gmailReady(env),
      prices: priceList.results, taxPct,
    });
  }

  if (orderMatch && method === 'POST') {
    const id = Number(orderMatch[1]);
    const body = await request.json().catch(() => ({}));
    if (body.status) {
      if (!STATUSES.includes(body.status)) return bad('Unknown status');
      await env.DB.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(body.status, id).run();
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(id, 'status', `Moved to ${body.status}`).run();
      if (['approved', 'printing'].includes(body.status)) await pushJob(env, id);
      if (['lost', 'closed'].includes(body.status)) await cancelJob(env, id);
    }
    if (body.note) {
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(id, 'note', String(body.note).slice(0, 2000)).run();
    }
    if ('price' in body) {
      const cents = parsePrice(body.price);
      if (cents === false) return bad('That price does not look right.');
      await env.DB.prepare("UPDATE orders SET price_cents = ?, updated_at = datetime('now') WHERE id = ?").bind(cents, id).run();
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(id, 'note', cents == null ? 'Agreed price removed' : `Agreed price set to XCG ${(cents / 100).toFixed(2)}`).run();
    }
    if ('payment' in body) {
      const pay = body.payment === 'half' || body.payment === 'full' ? body.payment : null;
      await env.DB.prepare("UPDATE orders SET payment = ?, updated_at = datetime('now') WHERE id = ?").bind(pay, id).run();
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(id, 'status', pay === 'full' ? 'Paid in full' : pay === 'half' ? 'Paid half' : 'Payment cleared').run();
    }
    // Done and fully paid is finished: it moves to "paid" and off the to-do list.
    {
      const o = await env.DB.prepare('SELECT status, payment FROM orders WHERE id = ?').bind(id).first();
      if (o && o.status === 'delivered' && o.payment === 'full') {
        await env.DB.prepare("UPDATE orders SET status = 'paid', updated_at = datetime('now') WHERE id = ?").bind(id).run();
      }
    }
    // Money came in: the books hear about it straight away.
    let books = null;
    if (('payment' in body && body.payment) || body.status === 'paid') books = await syncOrderBooks(env, id);
    if ('due_date' in body) {
      if (body.due_date && !validDate(body.due_date)) return bad('That due date does not look right.');
      await env.DB.prepare("UPDATE orders SET due_date = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(body.due_date || null, id).run();
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(id, 'note', body.due_date ? `Due date set to ${body.due_date}` : 'Due date removed').run();
    }
    // An order filed on the wrong side can be moved across, and the move is
    // written into its history like any other change.
    if (body.mode === 'print' || body.mode === 'dev') {
      await env.DB.prepare("UPDATE orders SET mode = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(body.mode, id).run();
      await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
        .bind(id, 'note', body.mode === 'dev' ? 'Moved to Web & app dev' : 'Moved to 3D printing').run();
    }
    return json({ ok: true, books });
  }

  const fileMatch = p.match(/^\/files\/(\d+)$/);
  if (fileMatch && method === 'GET') {
    const row = await env.DB.prepare('SELECT * FROM order_files WHERE id = ?').bind(Number(fileMatch[1])).first();
    if (!row) return bad('No such file', 404);
    const obj = await env.FILES.get(row.r2_key);
    if (!obj) return bad('File missing from storage', 404);
    return new Response(obj.body, {
      headers: {
        'content-type': row.content_type || 'application/octet-stream',
        'content-disposition': `attachment; filename="${row.filename.replace(/"/g, '')}"`,
      },
    });
  }

  // A walk-in is a real customer too. Everything else in here starts from the
  // website form, which left the person standing at the counter with nowhere
  // to go. This is the same shape of order, typed in by hand.
  if (p === '/orders' && method === 'POST') {
    let body = {};
    let uploads = [];
    if ((request.headers.get('content-type') || '').includes('multipart/form-data')) {
      const form = await request.formData();
      for (const [k, v] of form.entries()) {
        if (k === 'files') uploads.push(v);
        else body[k] = v;
      }
    } else {
      body = await request.json().catch(() => ({}));
    }
    if (body.due_date && !validDate(body.due_date)) return bad('That due date does not look right.');
    const priceCents = parsePrice(body.price);
    if (priceCents === false) return bad('That price does not look right.');
    if (body.product) {
      const rest = String(body.notes || '').trim();
      body.notes = 'Order: ' + String(body.product).slice(0, 60) + (rest ? '\n' + rest : '');
    }
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (!name) return bad('A name is needed.');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad('That email address does not look right.');

    const customer = await upsertCustomer(env, {
      name,
      // Without an email there is nothing to match a customer on later, so a
      // placeholder keyed to the name keeps walk-ins from merging into one row.
      email: email || 'walkin+' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + PLACEHOLDER_DOMAIN,
      phone: body.phone || '',
      company: body.company || '',
    });
    // Print or dev decides which table on the Orders page it lands in.
    const mode = body.mode === 'dev' ? 'dev' : 'print';
    const order = await env.DB.prepare(
      `INSERT INTO orders (ref, customer_id, mode, material, colour, quantity, project_type, notes, source, due_date, price_cents)
       VALUES ('pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    ).bind(customer.id, mode, body.material || null, body.colour || null, body.quantity || null,
      mode === 'dev' ? (String(body.project_type || '').trim() || null) : null, body.notes || null,
      body.source === 'whatsapp' ? 'whatsapp' : 'counter', body.due_date || null, priceCents).first();
    const ref = `A3D-${String(order.id).padStart(4, '0')}`;
    await env.DB.prepare('UPDATE orders SET ref = ? WHERE id = ?').bind(ref, order.id).run();
    order.ref = ref;
    await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
      .bind(order.id, 'note', email === ASSISTANT ? 'Added by Claude from a WhatsApp order' : 'Added by hand in the back office').run();
    let saved = [];
    try {
      saved = await saveOrderFiles(env, order, uploads);
    } catch (e) {
      return json({ ok: true, id: order.id, ref, warning: 'The order was saved, but a file was not: ' + e.message });
    }
    return json({ ok: true, id: order.id, ref, files: saved.length });
  }

  const addFilesMatch = p.match(/^\/orders\/(\d+)\/files$/);
  if (addFilesMatch && method === 'POST') {
    const order = await env.DB.prepare('SELECT id, ref FROM orders WHERE id = ?').bind(Number(addFilesMatch[1])).first();
    if (!order) return bad('No such order', 404);
    const form = await request.formData().catch(() => null);
    if (!form) return bad('No files were sent.');
    let saved;
    try {
      saved = await saveOrderFiles(env, order, form.getAll('files'));
    } catch (e) {
      return bad(e.message);
    }
    if (!saved.length) return bad('No files were sent.');
    await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
      .bind(order.id, 'note', `${email === ASSISTANT ? 'Claude added' : 'Added'} ${saved.length} file${saved.length === 1 ? '' : 's'}: ${saved.map((f) => f.filename).join(', ')}`).run();
    return json({ ok: true, files: saved.length });
  }

  const delMatch = p.match(/^\/orders\/(\d+)$/);
  if (delMatch && method === 'DELETE') {
    const id = Number(delMatch[1]);
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
    if (!order) return bad('No such order', 404);
    await env.DB.batch(await orderDeleteStatements(env, [id]));
    return json({ ok: true, ref: order.ref });
  }

  if (p === '/customers' && method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT c.*, COUNT(o.id) orders, MAX(o.created_at) last_order
       FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
       GROUP BY c.id ORDER BY last_order DESC NULLS LAST LIMIT 200`,
    ).all();
    return json({ customers: rows.results });
  }

  const custMatch = p.match(/^\/customers\/(\d+)$/);
  if (custMatch && method === 'GET') {
    const id = Number(custMatch[1]);
    const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(id).first();
    if (!customer) return bad('No such customer', 404);
    const orders = await env.DB.prepare(
      'SELECT id, ref, status, created_at, material, quantity FROM orders WHERE customer_id = ? ORDER BY id DESC',
    ).bind(id).all();
    const spend = await env.DB.prepare(
      `SELECT COALESCE(SUM(q.total_cents), 0) total FROM quotes q
       JOIN orders o ON o.id = q.order_id WHERE o.customer_id = ? AND q.paid_at IS NOT NULL`,
    ).bind(id).first();
    return json({ customer, orders: orders.results, paidCents: spend ? spend.total : 0 });
  }

  // Deleting a customer takes their orders with it, because an order cannot
  // exist without its customer. Built for clearing out test customers; the
  // screen spells out how many orders go and warns loudly if any were paid.
  // QuickBooks is left alone, exactly as with deleting a single order.
  if (custMatch && method === 'DELETE') {
    const id = Number(custMatch[1]);
    const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(id).first();
    if (!customer) return bad('No such customer', 404);
    const orders = (await env.DB.prepare('SELECT id FROM orders WHERE customer_id = ?').bind(id).all()).results || [];
    const stmts = await orderDeleteStatements(env, orders.map((o) => o.id));
    stmts.push(env.DB.prepare('DELETE FROM customers WHERE id = ?').bind(id));
    await env.DB.batch(stmts);
    return json({ ok: true, name: customer.name, orders: orders.length });
  }

  // Searching his real QuickBooks by name, so an order can be pinned to the
  // customer card he already has rather than a lookalike this app invented.
  if (p === '/qbo/customers' && method === 'GET') {
    const conf = await qbo.qboConfig(env);
    if (!conf.realmId) return bad('Connect QuickBooks first.');
    try {
      return json({ customers: await qbo.searchCustomers(env, conf, url.searchParams.get('q') || '') });
    } catch (e) {
      return bad(e.message);
    }
  }

  const linkMatch = p.match(/^\/customers\/(\d+)\/qbo$/);
  if (linkMatch && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const qboId = String(body.qbo_customer_id || '').trim();
    await env.DB.prepare('UPDATE customers SET qbo_customer_id = ? WHERE id = ?')
      .bind(qboId || null, Number(linkMatch[1])).run();
    return json({ ok: true, qbo_customer_id: qboId });
  }

  if (p === '/prices' && method === 'GET') {
    await ensureWebColumn(env);
    const rows = await env.DB.prepare('SELECT * FROM price_list ORDER BY position, id').all();
    return json({ prices: rows.results });
  }

  if (p === '/prices' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    if (!Array.isArray(body.prices)) return bad('Expected a prices array');
    await ensureWebColumn(env);
    // A row sent without `web` keeps whatever it had, so an older tab of the
    // back office saving prices cannot quietly take everything off the site.
    const stmts = body.prices.map((row) =>
      env.DB.prepare('UPDATE price_list SET name = ?, description = ?, unit_cents = ?, active = ?, web = COALESCE(?, web) WHERE id = ?')
        .bind(row.name, row.description || null, row.unit_cents ?? null, row.active ? 1 : 0,
          row.web === undefined || row.web === null ? null : (row.web ? 1 : 0), row.id),
    );
    if (stmts.length) await env.DB.batch(stmts);
    return json({ ok: true });
  }

  if (p === '/prices/add' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim() || 'New item';
    const last = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) p FROM price_list').first();
    const row = await env.DB.prepare(
      'INSERT INTO price_list (sku, name, description, unit_cents, active, position) VALUES (?, ?, ?, ?, 1, ?) RETURNING *',
    ).bind(null, name, null, null, (last ? last.p : 0) + 1).first();
    return json({ ok: true, price: row });
  }

  const priceMatch = p.match(/^\/prices\/(\d+)$/);
  if (priceMatch && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM price_list WHERE id = ?').bind(Number(priceMatch[1])).run();
    return json({ ok: true });
  }

  const quoteMatch = p.match(/^\/orders\/(\d+)\/quote$/);
  if (quoteMatch && method === 'POST') {
    const orderId = Number(quoteMatch[1]);
    const body = await request.json().catch(() => ({}));
    const lines = Array.isArray(body.lines) ? body.lines : [];
    if (!lines.length) return bad('A quote needs at least one line');

    const order = await env.DB.prepare(
      `SELECT o.*, c.name customer_name, c.email customer_email FROM orders o
       JOIN customers c ON c.id = o.customer_id WHERE o.id = ?`,
    ).bind(orderId).first();
    if (!order) return bad('No such order', 404);

    const subtotal = lines.reduce((sum, l) => sum + Math.round(l.qty * l.unit_cents), 0);
    // OB is charged per quote, not per business. A company gets the 6%; a
    // friend doing a one-off does not. The default is to charge it, because
    // forgetting to add tax is the mistake that costs money later.
    const taxPct = body.tax === false
      ? 0
      : Number((await env.DB.prepare("SELECT value FROM settings WHERE key = 'tax_rate_pct'").first())?.value || 0);
    const tax = Math.round((subtotal * taxPct) / 100);
    const total = subtotal + tax;
    const days = Number((await env.DB.prepare("SELECT value FROM settings WHERE key = 'quote_validity_days'").first())?.value || 14);
    const validUntil = new Date(Date.now() + days * 864e5).toISOString();

    const quote = await env.DB.prepare(
      `INSERT INTO quotes (order_id, currency, subtotal_cents, tax_cents, total_cents, valid_until, status)
       VALUES (?, ?, ?, ?, ?, ?, 'draft') RETURNING *`,
    ).bind(orderId, env.CURRENCY || 'XCG', subtotal, tax, total, validUntil).first();

    await env.DB.batch(lines.map((l, i) =>
      env.DB.prepare(
        'INSERT INTO quote_lines (quote_id, description, qty, unit_cents, line_cents, position) VALUES (?, ?, ?, ?, ?, ?)',
      ).bind(quote.id, l.description, l.qty, l.unit_cents, Math.round(l.qty * l.unit_cents), i),
    ));

    // The QuickBooks estimate is the customer-facing quotation, numbered by
    // QuickBooks so the number on the email matches the number in his books.
    await syncEstimate(env, quote.id);

    let payment = null;
    if (body.withPaymentLink !== false) {
      try {
        payment = await createPayment(env, {
          amountCents: total,
          description: `${env.BUSINESS_NAME} ${order.ref}`,
          returnUrl: `${env.PUBLIC_ORIGIN}/thanks?status=`,
          customerRef: order.ref,
          expiresAt: validUntil.replace('Z', '+00:00'),
        });
        await env.DB.prepare('UPDATE quotes SET sentoo_uid = ?, sentoo_url = ?, sentoo_status = ? WHERE id = ?')
          .bind(payment.uid, payment.url, payment.mock ? 'mock' : 'issued', quote.id).run();
      } catch (err) {
        payment = { error: err.message };
      }
    }

    await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
      .bind(orderId, 'note', `Quote drafted, total ${(total / 100).toFixed(2)} ${env.CURRENCY}`).run();
    // An invoice made for a job already on the board must not send it back
    // to the quotes list, so that caller asks to keep the status.
    if (!body.keepStatus) {
      await env.DB.prepare("UPDATE orders SET status = 'quoted', updated_at = datetime('now') WHERE id = ?")
        .bind(orderId).run();
    }

    return json({ ok: true, quote, payment });
  }

  // --- invoice on request, and the PDFs to hand back to Adrian -------------
  // The order's own invoice, whichever way it was made: from a quote, or for
  // the agreed price when it was marked paid. This is what Adrian sends on.
  const orderInvMatch = p.match(/^\/orders\/(\d+)\/invoice\.pdf$/);
  if (orderInvMatch && method === 'GET') {
    const order = await env.DB.prepare(
      `SELECT o.ref, o.qbo_invoice_id, o.qbo_invoice_no, c.name customer_name, c.company customer_company
       FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?`,
    ).bind(Number(orderInvMatch[1])).first();
    if (!order) return bad('No such order', 404);
    const q = await env.DB.prepare('SELECT qbo_invoice_id, qbo_invoice_no FROM quotes WHERE order_id = ? AND qbo_invoice_id IS NOT NULL ORDER BY id DESC LIMIT 1')
      .bind(Number(orderInvMatch[1])).first();
    const id = (q && q.qbo_invoice_id) || order.qbo_invoice_id;
    const no = (q && q.qbo_invoice_no) || order.qbo_invoice_no || '';
    if (!id) return bad('This order has no invoice yet.', 404);
    try {
      const pdf = await qbo.invoicePdf(env, await qbo.qboConfig(env), id);
      const who = String(order.customer_company || order.customer_name || order.ref).replace(/[^\w .-]/g, '').trim();
      return new Response(pdf, { headers: { 'content-type': 'application/pdf', 'x-doc-number': String(no),
        'content-disposition': 'inline; filename="Invoice ' + no + ' ' + who + '.pdf"', 'cache-control': 'no-store' } });
    } catch (e) {
      return bad(e.message, 502);
    }
  }
  const invMatch = p.match(/^\/quotes\/(\d+)\/invoice$/);
  if (invMatch && method === 'POST') {
    try {
      const inv = await makeInvoice(env, Number(invMatch[1]));
      return json({ ok: true, invoice: { id: inv.id, number: inv.number, existed: Boolean(inv.existed) } });
    } catch (e) {
      return bad(e.message);
    }
  }
  const pdfMatch = p.match(/^\/quotes\/(\d+)\/pdf$/);
  if (pdfMatch && method === 'GET') {
    const quote = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(Number(pdfMatch[1])).first();
    if (!quote) return bad('No such quote', 404);
    const doc = url.searchParams.get('doc') === 'invoice' ? 'invoice' : 'estimate';
    const id = doc === 'invoice' ? quote.qbo_invoice_id : (quote.qbo_estimate_id || await syncEstimate(env, quote.id));
    if (!id) return bad(doc === 'invoice' ? 'This quote has no invoice yet.' : 'No QuickBooks estimate for this quote yet.');
    try {
      const conf = await qbo.qboConfig(env);
      const pdf = doc === 'invoice' ? await qbo.invoicePdf(env, conf, id) : await qbo.estimatePdf(env, conf, id);
      const fresh = await env.DB.prepare('SELECT qbo_estimate_no, qbo_invoice_no FROM quotes WHERE id = ?').bind(quote.id).first();
      const no = doc === 'invoice' ? fresh.qbo_invoice_no : fresh.qbo_estimate_no;
      return new Response(pdf, { headers: { 'content-type': 'application/pdf', 'x-doc-number': String(no || '') } });
    } catch (e) {
      return bad(e.message, 502);
    }
  }

  // --- send the quote to the customer -----------------------------------
  const sendMatch = p.match(/^\/quotes\/(\d+)\/send$/);
  if (sendMatch && method === 'POST') {
    const quoteId = Number(sendMatch[1]);
    const quote = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(quoteId).first();
    if (!quote) return bad('No such quote', 404);
    const order = await env.DB.prepare(
      `SELECT o.*, c.name customer_name, c.email customer_email FROM orders o
       JOIN customers c ON c.id = o.customer_id WHERE o.id = ?`,
    ).bind(quote.order_id).first();
    const lines = (await env.DB.prepare('SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY position').bind(quoteId).all()).results;

    // The payment link is always built from the quote total, so the amount
    // the customer pays cannot drift from the amount that was quoted.
    let payUrl = quote.sentoo_url;
    if (!payUrl) {
      try {
        const payment = await createPayment(env, {
          amountCents: quote.total_cents,
          description: env.BUSINESS_NAME + ' ' + order.ref,
          returnUrl: env.PUBLIC_ORIGIN + '/thanks?status=',
          customerRef: order.ref,
          expiresAt: quote.valid_until ? String(quote.valid_until).replace('Z', '+00:00') : undefined,
        });
        payUrl = payment.url;
        await env.DB.prepare('UPDATE quotes SET sentoo_uid = ?, sentoo_url = ?, sentoo_status = ? WHERE id = ?')
          .bind(payment.uid, payment.url, payment.mock ? 'mock' : 'issued', quoteId).run();
      } catch (err) {
        return bad('The payment link could not be created: ' + err.message, 502);
      }
    }

    if (!realEmail(order.customer_email)) {
      return bad('This customer has no email address, so there is nothing to send to. The payment link is ready: ' + payUrl, 400);
    }
    if (!(await gmailReady(env))) {
      return bad('Email is not connected yet. The payment link is ready: ' + payUrl, 503);
    }

    // Make sure the estimate exists before the email goes out, so the customer
    // sees the QuickBooks number and gets the QuickBooks PDF.
    const fresh = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(quoteId).first();
    let estimateId = fresh.qbo_estimate_id;
    if (!estimateId) estimateId = await syncEstimate(env, quoteId);
    const withNo = await env.DB.prepare('SELECT qbo_estimate_no FROM quotes WHERE id = ?').bind(quoteId).first();

    const body = quoteEmail({
      business: env.BUSINESS_NAME, order, customer: { name: order.customer_name }, quote,
      lines, payUrl, currency: quote.currency || env.CURRENCY || 'XCG',
      estimateNo: withNo && withNo.qbo_estimate_no,
    });

    const attachments = [];
    if (estimateId) {
      try {
        const conf = await qbo.qboConfig(env);
        const pdf = await qbo.estimatePdf(env, conf, estimateId);
        attachments.push({
          filename: 'Quote-' + ((withNo && withNo.qbo_estimate_no) || order.ref) + '.pdf',
          mimeType: 'application/pdf',
          bytes: pdf,
        });
      } catch (err) {
        // A missing PDF is not worth holding up the quote. The email still
        // carries the lines and the total in its own body.
        console.log('qbo pdf failed', err.message);
      }
    }

    try {
      await sendMail(env, {
        to: order.customer_email,
        subject: env.BUSINESS_NAME + ' quote ' + ((withNo && withNo.qbo_estimate_no) || order.ref),
        text: body.text,
        html: body.html,
        attachments,
      });
    } catch (err) {
      return bad('The quote could not be emailed: ' + err.message, 502);
    }

    await env.DB.prepare("UPDATE quotes SET status = 'sent', sent_at = datetime('now') WHERE id = ?").bind(quoteId).run();
    await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
      .bind(order.id, 'email', 'Quote emailed to ' + order.customer_email).run();
    await env.DB.prepare("UPDATE orders SET status = 'quoted', updated_at = datetime('now') WHERE id = ?")
      .bind(order.id).run();
    return json({ ok: true, payUrl });
  }

  // --- mark a quote paid by hand, for cash and bank transfers ------------
  const paidMatch = p.match(/^\/quotes\/(\d+)\/paid$/);
  if (paidMatch && method === 'POST') {
    const quoteId = Number(paidMatch[1]);
    const quote = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(quoteId).first();
    if (!quote) return bad('No such quote', 404);
    const how = (await request.json().catch(() => ({}))).how || 'marked paid by hand';
    await env.DB.prepare("UPDATE quotes SET status = 'paid', paid_at = datetime('now') WHERE id = ?").bind(quoteId).run();
    await env.DB.prepare("UPDATE orders SET status = 'paid', updated_at = datetime('now') WHERE id = ?").bind(quote.order_id).run();
    await env.DB.prepare('INSERT INTO order_events (order_id, kind, detail) VALUES (?, ?, ?)')
      .bind(quote.order_id, 'payment', how).run();
    await syncInvoice(env, quoteId, how);
    return json({ ok: true });
  }

  // --- ask Sentoo right now instead of waiting for the callback ---------
  const checkMatch = p.match(/^\/quotes\/(\d+)\/check$/);
  if (checkMatch && method === 'POST') {
    const quote = await env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(Number(checkMatch[1])).first();
    if (!quote || !quote.sentoo_uid) return bad('No payment to check', 404);
    try {
      const { status } = await fetchStatus(env, quote.sentoo_uid);
      const paid = await applyPaymentStatus(env, quote, status);
      return json({ ok: true, status, paid });
    } catch (err) {
      return bad('Sentoo did not answer: ' + err.message, 502);
    }
  }

  return bad('Unknown admin route', 404);
}

// -------------------------------------------------------------------- router

export default {
  // Runs on a cron. Sentoo's own docs warn that webhooks can be late, out of
  // order, or missing, so every few minutes we ask them about the payments we
  // are still waiting on. Whichever arrives first wins; applying a status
  // twice is a no-op.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(maybeSendBrief(env, Date.now(), {
      loadRows: () => todoRows(env),
      notify: (m) => notifyDevices(env, m),
    }).catch((err) => console.log('brief failed', err.message)));
    ctx.waitUntil(pullDone(env).catch((err) => console.log('stock sync failed', err.message)));
    ctx.waitUntil(maybeSendWeekly(env, Date.now(), {
      loadMoney: () => weeklyMoney(env),
      notify: (m) => notifyDevices(env, m),
    }).catch((err) => console.log('weekly failed', err.message)));
    ctx.waitUntil((async () => {
      const pending = await env.DB.prepare(
        `SELECT * FROM quotes
         WHERE sentoo_uid IS NOT NULL AND status != 'paid'
           AND (sentoo_status IS NULL OR sentoo_status NOT IN ('success', 'paid', 'expired', 'cancelled'))
           AND created_at >= datetime('now', '-30 days')
         LIMIT 25`,
      ).all();
      for (const quote of pending.results) {
        try {
          const { status } = await fetchStatus(env, quote.sentoo_uid);
          await applyPaymentStatus(env, quote, status);
        } catch (err) {
          console.log('poll failed for quote', quote.id, err.message);
        }
      }
    })());
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env, request) });
    }

    try {
      // Public
      if (path === '/api/quote-request' && request.method === 'POST') {
        const res = await handleQuoteRequest(request, env, ctx);
        return new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), ...corsHeaders(env, request) } });
      }
      if (path === '/api/e' && request.method === 'POST') {
        const res = await handleBeacon(request, env);
        return new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), ...corsHeaders(env, request) } });
      }
      if (path === '/api/prices' && request.method === 'GET') {
        const res = await handlePublicPrices(env);
        return new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), ...corsHeaders(env, request) } });
      }
      if (path === '/api/webhooks/sentoo' && request.method === 'POST') {
        return handleSentooWebhook(request, env);
      }
      if (path === '/api/health') {
        return json({ ok: true, mode: isMock(env) ? 'sentoo mock' : 'sentoo live' });
      }

      // Sign-in, and the files a Home Screen app needs
      if (path === '/sw.js') {
        return new Response(SERVICE_WORKER, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' } });
      }
      if (path === '/manifest.webmanifest') {
        return new Response(MANIFEST, { headers: { 'content-type': 'application/manifest+json' } });
      }
      if (path === '/api/push/key' && request.method === 'GET') {
        return json({ key: (await vapidKeys(env)).publicKey });
      }
      if (path === '/api/push/message' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        return json((await collectMessage(env, body.endpoint)) || {});
      }
      if (path === '/api/auth/session' && request.method === 'GET') {
        await ensureTables(env);
        return json({ configured: await pinConfigured(env), signedIn: Boolean(await whoIs(request, env)) });
      }
      if (path === '/api/auth/login' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        try {
          const cookie = await login(request, env, String(body.pin || ''));
          return json({ ok: true }, 200, { 'set-cookie': cookie });
        } catch (e) {
          if (e instanceof LoginError) return bad(e.message, e.status);
          throw e;
        }
      }
      if (path === '/api/auth/logout' && request.method === 'POST') {
        return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
      }

      // Admin
      if (path === '/admin' || path === '/admin/' || path.startsWith('/admin/')) {
        const who = await whoIs(request, env);
        const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
        if (!who) return new Response(LOGIN_HTML, { headers });
        return new Response(ADMIN_HTML, { headers });
      }
      if (path.startsWith('/api/slicer/')) {
        if (!(await slicerTokenOk(request, env))) return json({ error: 'Not authorised' }, 403);
        return slicerRoutes(request, env, url);
      }
      if (path.startsWith('/api/admin/')) {
        const who = await whoIs(request, env);
        if (!who) return json({ error: 'Not authorised' }, 403);
        return adminRoutes(request, env, url, who);
      }

      if (path === '/' || path === '') {
        return Response.redirect(new URL('/admin', request.url).toString(), 302);
      }
      return new Response('Not found', { status: 404 });
    } catch (err) {
      console.log('worker error', err.stack || err.message);
      return json({ error: 'Something broke on our side.' }, 500);
    }
  },
};
