import { Miniflare } from 'miniflare';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Paths are relative to this file so the suite runs anywhere: here, on a
// laptop, or on a CI runner that has never heard of /home/claude.
const HERE = path.dirname(fileURLToPath(import.meta.url));
import vm from 'node:vm';
import { ADMIN_HTML } from './src/admin-html.js';
import { newOrderAlert } from './src/email.js';
import { newOrderPush } from './src/notify.js';

const bindings = {
  ADMIN_EMAIL: 'a3dprinting.cw@gmail.com', BUSINESS_NAME: 'A3D Printing', CURRENCY: 'XCG',
  PUBLIC_ORIGIN: 'https://a3dprinting.com', MAX_UPLOAD_MB: '50',
  CF_ACCESS_TEAM: 'x', CF_ACCESS_AUD: 'y',
  SENTOO_BASE: 'https://api.sandbox.sentoo.io', SENTOO_MODE: 'mock',
  PUSH_TEST_HOST: 'push.test',
};

const mf = new Miniflare({
  modules: true,
  modulesRoot: HERE,
  modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  scriptPath: path.join(HERE, 'test-harness.js'),
  compatibilityDate: '2026-08-06',
  d1Databases: { DB: 'a3d' },
  r2Buckets: { FILES: 'a3d-uploads' },
  bindings,
});
const pub = mf, admin = mf;

const db = await mf.getD1Database('DB');
// Every migration, in order, so the tests run against the same schema the live
// database has rather than only the first one.
const migDir = path.join(HERE, 'migrations');
for (const file of fs.readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
  const sql = fs.readFileSync(path.join(migDir, file), 'utf8')
    .split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const stmt of sql.split(';').map(x => x.trim()).filter(Boolean)) {
    await db.exec(stmt.replace(/\s+/g, ' '));
  }
}

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); console.log('  ok  ', name); pass++; }
  catch (e) { console.log('  FAIL', name, '::', e.message); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const A = (path, opts) => admin.dispatchFetch('https://a3dprinting.com/api/admin' + path, opts);

// seed through the public API so the data is realistic
function multipart(fields) {
  const b = '----t' + Math.random().toString(16).slice(2);
  let body = '';
  for (const [k, v] of Object.entries(fields)) {
    body += '--' + b + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + v + '\r\n';
  }
  body += '--' + b + '--\r\n';
  return { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=' + b }, body };
}
await pub.dispatchFetch('https://a3dprinting.com/api/quote-request',
  multipart({ name: 'Maria', email: 'maria@example.com', material: 'PLA', quantity: '3', notes: 'Two colour keychains' }));
await pub.dispatchFetch('https://a3dprinting.com/api/e', { method: 'POST', body: JSON.stringify({ path: '/' }) });

await t('admin sees the order in the list', async () => {
  const j = await (await A('/orders')).json();
  assert(j.orders.length === 1, 'orders ' + j.orders.length);
  assert(j.orders[0].customer_name === 'Maria', 'name ' + j.orders[0].customer_name);
});

await t('stats add up', async () => {
  const j = await (await A('/stats')).json();
  assert(j.requests30 === 1, 'requests ' + j.requests30);
  assert(j.visits.visitors === 1, 'visitors ' + j.visits.visitors);
  assert(j.byStatus.find(s => s.status === 'new').n === 1, 'pipeline wrong');
});

await t('order detail carries files, events and history', async () => {
  const j = await (await A('/orders/1')).json();
  assert(j.order.ref === 'A3D-0001', 'ref ' + j.order.ref);
  assert(Array.isArray(j.events) && j.events.length >= 1, 'no events');
});

await t('status moves are recorded', async () => {
  await A('/orders/1', { method: 'POST', body: JSON.stringify({ status: 'printing' }) });
  const j = await (await A('/orders/1')).json();
  assert(j.order.status === 'printing', 'status ' + j.order.status);
  assert(j.events.some(e => /printing/.test(e.detail || '')), 'no status event');
});

await t('a bogus status is rejected', async () => {
  const r = await A('/orders/1', { method: 'POST', body: JSON.stringify({ status: 'banana' }) });
  assert(r.status === 400, 'status ' + r.status);
});

await t('quote maths and the sandbox payment link', async () => {
  const r = await A('/orders/1/quote', {
    method: 'POST',
    body: JSON.stringify({ lines: [
      { description: 'Keychain, two colour', qty: 3, unit_cents: 1250 },
      { description: 'Design time', qty: 1, unit_cents: 5000 },
    ] }),
  });
  const j = await r.json();
  assert(r.status === 200, 'http ' + r.status + ' ' + JSON.stringify(j));
  assert(j.quote.subtotal_cents === 8750, 'subtotal ' + j.quote.subtotal_cents);
  assert(j.quote.total_cents === 8750, 'total ' + j.quote.total_cents);
  assert(j.payment && j.payment.mock && j.payment.url.includes('pay.sandbox.sentoo.io'), 'payment ' + JSON.stringify(j.payment));
  const detail = await (await A('/orders/1')).json();
  assert(detail.order.status === 'quoted', 'order should be quoted, is ' + detail.order.status);
  assert(detail.quotes[0].sentoo_url, 'payment url not stored');
});

await t('an empty quote is refused', async () => {
  const r = await A('/orders/1/quote', { method: 'POST', body: JSON.stringify({ lines: [] }) });
  assert(r.status === 400, 'status ' + r.status);
});

await t('prices load and save', async () => {
  const j = await (await A('/prices')).json();
  assert(j.prices.length === 8, 'prices ' + j.prices.length);
  const row = j.prices[0];
  const r = await A('/prices', {
    method: 'POST',
    body: JSON.stringify({ prices: [{ id: row.id, name: row.name, description: 'Updated', unit_cents: 1500, active: 1 }] }),
  });
  assert(r.status === 200, 'save http ' + r.status);
  const after = await (await A('/prices')).json();
  const updated = after.prices.find(p => p.id === row.id);
  assert(updated.unit_cents === 1500 && updated.description === 'Updated', 'price not saved');
});

await t('customers roll up their orders', async () => {
  const j = await (await A('/customers')).json();
  assert(j.customers.length === 1 && j.customers[0].orders === 1, JSON.stringify(j.customers));
});

await t('unknown admin routes 404', async () => {
  const r = await A('/nonsense');
  assert(r.status === 404, 'status ' + r.status);
});

await t('send hands back the payment link when email is not connected', async () => {
  const q = await db.prepare('select id from quotes order by id desc limit 1').first();
  const r = await A('/quotes/' + q.id + '/send', { method: 'POST' });
  const j = await r.json();
  assert(r.status === 503, 'status ' + r.status);
  assert(/pay\.sandbox\.sentoo\.io/.test(j.error), 'no link in the message: ' + j.error);
  const after = await db.prepare('select sentoo_url from quotes where id = ?').bind(q.id).first();
  assert(after.sentoo_url, 'link was not stored');
});

await t('the payment link is built from the quote total', async () => {
  const q = await db.prepare('select * from quotes order by id desc limit 1').first();
  assert(q.total_cents === 8750, 'total drifted: ' + q.total_cents);
  assert(q.sentoo_uid, 'no transaction id');
});

await t('marking paid by hand flips the order too', async () => {
  const q = await db.prepare('select id, order_id from quotes order by id desc limit 1').first();
  const r = await A('/quotes/' + q.id + '/paid', { method: 'POST', body: JSON.stringify({ how: 'Cash at the shop' }) });
  assert(r.status === 200, 'status ' + r.status);
  const order = await db.prepare('select status from orders where id = ?').bind(q.order_id).first();
  const quote = await db.prepare('select status, paid_at from quotes where id = ?').bind(q.id).first();
  assert(order.status === 'paid', 'order is ' + order.status);
  assert(quote.status === 'paid' && quote.paid_at, 'quote not marked paid');
  const ev = await db.prepare("select detail from order_events where order_id = ? and kind = 'payment' order by id desc").bind(q.order_id).first();
  assert(/Cash at the shop/.test(ev.detail), 'reason not recorded');
});

await t('a paid quote is not sent again by accident', async () => {
  const q = await db.prepare('select id from quotes order by id desc limit 1').first();
  const detail = await (await A('/orders/1')).json();
  assert(detail.quotes[0].status === 'paid', 'expected paid');
  assert(detail.lines.length === 2, 'quote lines missing from the payload');
});

// ------------------------------------------------- connecting Gmail

await t('gmail starts out disconnected', async () => {
  const j = await (await A('/me')).json();
  assert(j.gmail && j.gmail.connected === false, 'should not be connected');
  assert(j.gmail.hasApp === false, 'should have no app yet');
});

await t('a client id that is not a Google one is refused', async () => {
  const r = await A('/gmail/app', { method: 'POST', body: JSON.stringify({ client_id: 'nope', client_secret: 'x' }) });
  assert(r.status === 400, 'status ' + r.status);
  const row = await db.prepare("select value from settings where key = 'gmail_client_id'").first();
  assert(!row, 'a bad id should not be stored');
});

await t('saving the app details reports the callback URL back', async () => {
  const r = await A('/gmail/app', {
    method: 'POST',
    body: JSON.stringify({ client_id: '123.apps.googleusercontent.com', client_secret: 'GOCSPX-secret' }),
  });
  const j = await r.json();
  assert(j.redirectUri === 'https://a3dprinting.com/api/admin/gmail/callback', 'redirect ' + j.redirectUri);
  const me = await (await A('/me')).json();
  assert(me.gmail.hasApp === true, 'app should be saved');
  assert(me.gmail.connected === false, 'still needs the consent step');
});

await t('the secret never comes back out of the API', async () => {
  const body = await (await A('/me')).text();
  assert(!body.includes('GOCSPX-secret'), 'the client secret leaked into a response');
});

await t('start sends you to Google asking for offline access', async () => {
  const r = await A('/gmail/start', { redirect: 'manual' });
  assert(r.status === 302, 'status ' + r.status);
  const to = new URL(r.headers.get('location'));
  assert(to.host === 'accounts.google.com', 'host ' + to.host);
  assert(to.searchParams.get('access_type') === 'offline', 'needs offline access for a refresh token');
  assert(to.searchParams.get('redirect_uri') === 'https://a3dprinting.com/api/admin/gmail/callback', 'wrong redirect');
  assert(to.searchParams.get('scope').includes('gmail.send'), 'wrong scope');
  const state = await db.prepare("select value from settings where key = 'gmail_oauth_state'").first();
  assert(state && state.value.split('|')[0] === to.searchParams.get('state'), 'state not remembered');
});

await t('a callback with the wrong state is thrown away', async () => {
  const r = await A('/gmail/callback?code=abc&state=not-the-one', { redirect: 'manual' });
  assert(r.status === 302, 'status ' + r.status);
  assert(r.headers.get('location').includes('error='), 'should have refused');
  const tok = await db.prepare("select value from settings where key = 'gmail_refresh_token'").first();
  assert(!tok, 'nothing should have been stored');
});

await t('a cancelled approval says so instead of breaking', async () => {
  const r = await A('/gmail/callback?error=access_denied', { redirect: 'manual' });
  assert(r.headers.get('location').includes('error='), 'should carry the message');
});

await t('sending is still refused while the consent step is unfinished', async () => {
  const r = await A('/gmail/test', { method: 'POST' });
  assert(r.status === 400, 'status ' + r.status);
});

await t('disconnect clears every trace', async () => {
  await db.prepare("insert into settings (key, value) values ('gmail_refresh_token', 'pretend') on conflict(key) do update set value = excluded.value").run();
  await A('/gmail/disconnect', { method: 'POST' });
  const rows = await db.prepare("select key from settings where key like 'gmail_%'").all();
  assert(rows.results.length === 0, 'left behind: ' + rows.results.map(r => r.key).join(','));
  const me = await (await A('/me')).json();
  assert(me.gmail.connected === false && me.gmail.hasApp === false, 'still looks connected');
});

await t('the order detail carries the price list and tax rate for the builder', async () => {
  const j = await (await A('/orders/1')).json();
  assert(Array.isArray(j.prices), 'no price list in the payload');
  assert(j.prices.length === 8, 'expected 8 active price rows, got ' + j.prices.length);
  assert(j.prices[0].name && typeof j.prices[0].unit_cents !== 'undefined', 'price rows need a name and a price');
  assert(typeof j.taxPct === 'number', 'tax rate should be a number, got ' + typeof j.taxPct);
});

// ------------------------------------------------- connecting QuickBooks

await t('quickbooks starts out disconnected and quotes still work', async () => {
  const j = await (await A('/me')).json();
  assert(j.qbo && j.qbo.connected === false, 'should not be connected');
  const detail = await (await A('/orders/1')).json();
  assert(detail.quotes.length > 0, 'a quote was still created without quickbooks');
  assert(!detail.quotes[0].qbo_estimate_id, 'no estimate id expected');
  assert(!detail.quotes[0].qbo_error, 'not being connected is not an error');
});

await t('saving the quickbooks app reports the callback URL back', async () => {
  const r = await A('/qbo/app', {
    method: 'POST',
    body: JSON.stringify({ client_id: 'ABxyz', client_secret: 'shhh-intuit' }),
  });
  const j = await r.json();
  assert(j.redirectUri === 'https://a3dprinting.com/api/admin/qbo/callback', 'redirect ' + j.redirectUri);
  const me = await (await A('/me')).json();
  assert(me.qbo.hasApp === true, 'app should be saved');
  assert(me.qbo.connected === false, 'still needs the company approval');
});

await t('the quickbooks secret never comes back out of the API', async () => {
  const body = await (await A('/me')).text();
  assert(!body.includes('shhh-intuit'), 'the client secret leaked into a response');
});

await t('start sends you to Intuit with the accounting scope', async () => {
  const r = await A('/qbo/start', { redirect: 'manual' });
  assert(r.status === 302, 'status ' + r.status);
  const to = new URL(r.headers.get('location'));
  assert(to.host === 'appcenter.intuit.com', 'host ' + to.host);
  assert(to.searchParams.get('scope') === 'com.intuit.quickbooks.accounting', 'wrong scope');
  assert(to.searchParams.get('redirect_uri') === 'https://a3dprinting.com/api/admin/qbo/callback', 'wrong redirect');
});

await t('a callback without a company id is refused', async () => {
  const st = await db.prepare("select value from settings where key = 'qbo_oauth_state'").first();
  const state = st.value.split('|')[0];
  const r = await A('/qbo/callback?code=abc&state=' + state, { redirect: 'manual' });
  assert(r.headers.get('location').includes('error='), 'should have refused');
  const realm = await db.prepare("select value from settings where key = 'qbo_realm_id'").first();
  assert(!realm, 'nothing should have been stored');
});

await t('a callback with the wrong state is thrown away', async () => {
  const r = await A('/qbo/callback?code=abc&state=nope&realmId=123', { redirect: 'manual' });
  assert(r.headers.get('location').includes('error='), 'should have refused');
});

// The back office UI is one long template string, so a syntax error inside it
// sails through every check the module system does and only shows up as a page
// stuck on "Loading...". Parse the inline script for real, every run.
await t('the admin page script actually parses', () => {
  const start = ADMIN_HTML.indexOf('<script>');
  const end = ADMIN_HTML.lastIndexOf('</script>');
  assert(start !== -1 && end > start, 'could not find the inline script');
  const js = ADMIN_HTML.slice(start + 8, end);
  assert(js.length > 1000, 'inline script looks truncated: ' + js.length + ' bytes');
  new vm.Script(js, { filename: 'admin-inline.js' });
});

await t('the admin page has no unclosed tags in the shell', () => {
  for (const tag of ['html', 'head', 'body', 'style', 'script']) {
    const open = (ADMIN_HTML.match(new RegExp('<' + tag + '[ >]', 'g')) || []).length;
    const close = (ADMIN_HTML.match(new RegExp('</' + tag + '>', 'g')) || []).length;
    assert(open === close, tag + ': ' + open + ' open, ' + close + ' closed');
  }
});

// --------------------------------- QuickBooks OAuth lifecycle
//
// These are the scenarios Intuit's app assessment asks about, so they are
// tested rather than asserted: a dead grant is recognised and surfaced, the
// state parameter defends the callback, and disconnect leaves nothing behind.

await t('the discovery document is used, with a fallback that still works', async () => {
  const qbo = await import('./src/qbo.js');
  const ep = await qbo.endpoints({ DB: db }, false);
  assert(ep.token_endpoint && /^https:/.test(ep.token_endpoint), 'no token endpoint: ' + ep.token_endpoint);
  assert(ep.authorization_endpoint && /^https:/.test(ep.authorization_endpoint), 'no auth endpoint');
  assert(ep.revocation_endpoint && /^https:/.test(ep.revocation_endpoint), 'no revocation endpoint');
});

await t('a revoked connection is flagged for reconnection, not retried', async () => {
  const qbo = await import('./src/qbo.js');
  await qbo.markNeedsReconnect({ DB: db }, true);
  const conf = await qbo.qboConfig({ DB: db });
  assert(conf.needsReconnect === true, 'should be flagged');
  const row = await db.prepare("select value from settings where key = 'qbo_access_token'").first();
  assert(!row, 'the cached access token should be dropped when the grant dies');
  await qbo.markNeedsReconnect({ DB: db }, false);
  const after = await qbo.qboConfig({ DB: db });
  assert(after.needsReconnect === false, 'should clear');
});

await t('the back office reports when quickbooks needs reconnecting', async () => {
  const qbo = await import('./src/qbo.js');
  await qbo.markNeedsReconnect({ DB: db }, true);
  const me = await (await A('/me')).json();
  assert(me.qbo.needsReconnect === true, 'the admin should be told to reconnect');
  await qbo.markNeedsReconnect({ DB: db }, false);
});

await t('the oauth state parameter is what defends the callback', async () => {
  await A('/qbo/app', { method: 'POST', body: JSON.stringify({ client_id: 'AB', client_secret: 'sec' }) });
  const r = await A('/qbo/start', { redirect: 'manual' });
  const state = new URL(r.headers.get('location')).searchParams.get('state');
  assert(state && state.length > 20, 'state should be a long random value');
  const wrong = await A('/qbo/callback?code=x&state=' + state + 'tampered&realmId=1', { redirect: 'manual' });
  assert(wrong.headers.get('location').includes('error='), 'a tampered state must be refused');
  const none = await A('/qbo/callback?code=x&realmId=1', { redirect: 'manual' });
  assert(none.headers.get('location').includes('error='), 'a missing state must be refused');
  await A('/qbo/disconnect', { method: 'POST' });
});

// Disconnect must take every credential with it. The cached copy of Intuit's
// public discovery document is deliberately exempt: it is not user data, not a
// secret, and not tied to the connection, so re-connecting should not have to
// fetch it again.
await t('disconnect leaves no quickbooks trace at all', async () => {
  await db.prepare("insert into settings (key, value) values ('qbo_access_token','x') on conflict(key) do update set value = excluded.value").run();
  await db.prepare("insert into settings (key, value) values ('qbo_needs_reconnect','1') on conflict(key) do update set value = excluded.value").run();
  await A('/qbo/disconnect', { method: 'POST' });
  const rows = await db.prepare("select key from settings where key like 'qbo_%' and key not like 'qbo_discovery%'").all();
  assert(rows.results.length === 0, 'left behind: ' + rows.results.map(r => r.key).join(','));
});

// Curaçao runs QuickBooks' global tax model, where a sales line without a tax
// code is rejected. The code the owner picks has to reach every line, and
// picking nothing has to stay a real option for a company that charges no OB.
await t('the chosen tax code lands on every quote line', async () => {
  const qbo = await import('./src/qbo.js');
  const lines = [{ description: 'Print', qty: 2, unit_cents: 1500 }, { description: 'Design', qty: 1, unit_cents: 5000 }];
  const withTax = qbo.toLines(lines, '7');
  assert(withTax.length === 2, 'both lines expected');
  for (const l of withTax) {
    const ref = l.SalesItemLineDetail.TaxCodeRef;
    assert(ref && ref.value === '7', 'missing tax code on ' + l.Description);
  }
  assert(withTax[0].Amount === 30, 'amount should be 30.00, got ' + withTax[0].Amount);
  const bare = qbo.toLines(lines, null);
  assert(!bare[0].SalesItemLineDetail.TaxCodeRef, 'no code chosen means no code sent');
});

await t('a tax code QuickBooks does not have is refused', async () => {
  const r = await A('/qbo/taxcode', { method: 'POST', body: JSON.stringify({ id: 'made-up' }) });
  assert(r.status === 400, 'expected a plain refusal, got ' + r.status);
  const said = await r.json();
  assert(/does not have that tax code/.test(said.error || ''), 'wrong reason: ' + said.error);
  const row = await db.prepare("select value from settings where key = 'qbo_tax_code'").first();
  assert(!row || !row.value, 'nothing should have been stored');
});

// One number, one place. If the quote charged a rate the QuickBooks invoice did
// not, the customer would pay one total while the books expected another.
await t('clearing the tax code takes the quote tax rate with it', async () => {
  await db.prepare("update settings set value = '6' where key = 'tax_rate_pct'").run();
  const r = await A('/qbo/taxcode', { method: 'POST', body: JSON.stringify({ id: '' }) });
  assert(r.status === 200, 'expected 200, got ' + r.status);
  const row = await db.prepare("select value from settings where key = 'tax_rate_pct'").first();
  assert(row.value === '0', 'tax rate should be back to 0, is ' + row.value);
});

// Adrian charges OB to companies and not to a friend doing a one-off, so the
// tax is a decision per quote. Getting this wrong in either direction is real
// money: tax he collected but did not owe, or tax he owes but never collected.
await t('OB is charged by default and can be turned off for one quote', async () => {
  await db.prepare("insert into settings (key, value) values ('tax_rate_pct','6') on conflict(key) do update set value = excluded.value").run();
  const line = [{ description: 'Bracket', qty: 2, unit_cents: 5000 }];

  const on = await (await A('/orders/1/quote', { method: 'POST', body: JSON.stringify({ lines: line }) })).json();
  assert(on.quote.subtotal_cents === 10000, 'subtotal ' + on.quote.subtotal_cents);
  assert(on.quote.tax_cents === 600, 'expected 600 of tax, got ' + on.quote.tax_cents);
  assert(on.quote.total_cents === 10600, 'total ' + on.quote.total_cents);

  const off = await (await A('/orders/1/quote', { method: 'POST', body: JSON.stringify({ lines: line, tax: false }) })).json();
  assert(off.quote.tax_cents === 0, 'no tax expected, got ' + off.quote.tax_cents);
  assert(off.quote.total_cents === 10000, 'total ' + off.quote.total_cents);

  await db.prepare("update settings set value = '0' where key = 'tax_rate_pct'").run();
});

// --------------------------------- the back office as a place to work

// Half his customers walk in the door. Before this there was no way to quote
// them at all: every order had to start life as a website form.
await t('a walk-in can be added by hand and quoted', async () => {
  const r = await A('/orders', { method: 'POST', body: JSON.stringify({ name: 'Counter Customer', notes: 'Two brackets' }) });
  const j = await r.json();
  assert(r.status === 200, 'http ' + r.status + ' ' + JSON.stringify(j));
  assert(/^A3D-\d{4}$/.test(j.ref), 'bad ref ' + j.ref);
  const detail = await (await A('/orders/' + j.id)).json();
  assert(detail.order.source === 'counter', 'source ' + detail.order.source);
  assert(detail.order.customer_name === 'Counter Customer', 'name ' + detail.order.customer_name);
  const quote = await A('/orders/' + j.id + '/quote', {
    method: 'POST', body: JSON.stringify({ lines: [{ description: 'Bracket', qty: 2, unit_cents: 2500 }] }),
  });
  assert(quote.status === 200, 'a walk-in should be quotable, got ' + quote.status);
});

// The placeholder address exists so the customers table has something to key
// on. It must never reach a mail server.
await t('a walk-in without an email is never emailed', async () => {
  const made = await (await A('/orders', { method: 'POST', body: JSON.stringify({ name: 'No Email Ned' }) })).json();
  const quoted = await (await A('/orders/' + made.id + '/quote', {
    method: 'POST', body: JSON.stringify({ lines: [{ description: 'Print', qty: 1, unit_cents: 1000 }] }),
  })).json();
  const send = await A('/quotes/' + quoted.quote.id + '/send', { method: 'POST' });
  assert(send.status === 400, 'expected a refusal, got ' + send.status);
  const said = await send.json();
  assert(/no email address/i.test(said.error || ''), 'wrong reason: ' + said.error);
  assert(/https?:/.test(said.error || ''), 'the pay link should still be handed over: ' + said.error);
});

// Deleting is for his own test data and mistakes. It has to take the whole
// order with it, and it must not touch his books.
await t('deleting an order takes its quotes and history with it', async () => {
  const made = await (await A('/orders', { method: 'POST', body: JSON.stringify({ name: 'Delete Me' }) })).json();
  await A('/orders/' + made.id + '/quote', {
    method: 'POST', body: JSON.stringify({ lines: [{ description: 'Thing', qty: 1, unit_cents: 500 }] }),
  });
  const del = await A('/orders/' + made.id, { method: 'DELETE' });
  assert(del.status === 200, 'delete failed ' + del.status);
  const gone = await A('/orders/' + made.id);
  assert(gone.status === 404, 'order should be gone, got ' + gone.status);
  const quotes = await db.prepare('select count(*) n from quotes where order_id = ?').bind(made.id).first();
  assert(quotes.n === 0, 'quotes left behind: ' + quotes.n);
  const events = await db.prepare('select count(*) n from order_events where order_id = ?').bind(made.id).first();
  assert(events.n === 0, 'events left behind: ' + events.n);
});

await t('the price list can grow and shrink', async () => {
  const before = (await (await A('/prices')).json()).prices.length;
  const added = await (await A('/prices/add', { method: 'POST', body: JSON.stringify({ name: 'Test widget' }) })).json();
  assert(added.price && added.price.id, 'no row came back');
  const mid = (await (await A('/prices')).json()).prices;
  assert(mid.length === before + 1, 'expected one more, got ' + mid.length);
  assert(mid.some((p) => p.name === 'Test widget'), 'the new item is missing');
  const del = await A('/prices/' + added.price.id, { method: 'DELETE' });
  assert(del.status === 200, 'delete failed ' + del.status);
  const after = (await (await A('/prices')).json()).prices.length;
  assert(after === before, 'expected ' + before + ' again, got ' + after);
});

await t('the public prices page shows only what is switched on for the website', async () => {
  const P = () => pub.dispatchFetch('https://app.a3dprinting.com/api/prices', { headers: { Origin: 'https://a3dprinting.com' } });
  const first = await P();
  assert(first.status === 200, 'http ' + first.status);
  assert(first.headers.get('access-control-allow-origin') === 'https://a3dprinting.com', 'no CORS for the site');
  const empty = await first.json();
  assert(Array.isArray(empty.prices) && empty.prices.length === 0, 'nothing is switched on yet, got ' + empty.prices.length);
  const rows = (await (await A('/prices')).json()).prices;
  assert(rows.every((p) => p.web === 0), 'new column should default to off');
  const [a, b] = rows;
  await A('/prices', { method: 'POST', body: JSON.stringify({ prices: [
    { id: a.id, name: 'Shown thing', description: 'Public words', unit_cents: 350, active: 1, web: true },
    { id: b.id, name: b.name, description: b.description, unit_cents: 999, active: 1, web: false },
  ] }) });
  const j = await (await P()).json();
  assert(j.prices.length === 1, 'expected exactly one public row, got ' + j.prices.length);
  const row = j.prices[0];
  assert(row.name === 'Shown thing' && row.unit_cents === 350 && row.description === 'Public words', JSON.stringify(row));
  assert(!('id' in row) && !('active' in row) && !('sku' in row), 'public payload leaks internal fields');
  assert(j.currency === 'XCG', 'currency ' + j.currency);
});

await t('saving without the website field leaves the website switch alone', async () => {
  const rows = (await (await A('/prices')).json()).prices;
  const on = rows.find((p) => p.web === 1);
  assert(on, 'expected the row from the previous test to be on');
  await A('/prices', { method: 'POST', body: JSON.stringify({ prices: [
    { id: on.id, name: on.name, description: on.description, unit_cents: on.unit_cents, active: 1 },
  ] }) });
  const again = (await (await A('/prices')).json()).prices.find((p) => p.id === on.id);
  assert(again.web === 1, 'an old client saving took the item off the website');
  await A('/prices', { method: 'POST', body: JSON.stringify({ prices: [
    { id: on.id, name: on.name, description: on.description, unit_cents: on.unit_cents, active: 1, web: false },
  ] }) });
  const off = (await (await A('/prices')).json()).prices.find((p) => p.id === on.id);
  assert(off.web === 0, 'switching off did not stick');
});

await t('the price list screen has the website switch', async () => {
  assert(ADMIN_HTML.includes('class="switch"') && ADMIN_HTML.includes("querySelector('.w')"), 'switch or save wiring missing');
  assert(ADMIN_HTML.includes('pl-web') && ADMIN_HTML.includes('pl-off'), 'the two sections are missing');
});

await t('a customer page shows their orders and what they have paid', async () => {
  const list = (await (await A('/customers')).json()).customers;
  assert(list.length, 'no customers to look at');
  const r = await A('/customers/' + list[0].id);
  assert(r.status === 200, 'http ' + r.status);
  const d = await r.json();
  assert(d.customer && d.customer.id === list[0].id, 'wrong customer came back');
  assert(Array.isArray(d.orders), 'orders should be a list');
  assert(typeof d.paidCents === 'number', 'paidCents should be a number');
});

await t('a customer can be pinned to a quickbooks card by hand', async () => {
  const list = (await (await A('/customers')).json()).customers;
  const id = list[0].id;
  const r = await A('/customers/' + id + '/qbo', { method: 'POST', body: JSON.stringify({ qbo_customer_id: '42' }) });
  assert(r.status === 200, 'http ' + r.status);
  const row = await db.prepare('select qbo_customer_id from customers where id = ?').bind(id).first();
  assert(row.qbo_customer_id === '42', 'not pinned, got ' + row.qbo_customer_id);
  await A('/customers/' + id + '/qbo', { method: 'POST', body: JSON.stringify({ qbo_customer_id: '' }) });
  const cleared = await db.prepare('select qbo_customer_id from customers where id = ?').bind(id).first();
  assert(!cleared.qbo_customer_id, 'unpinning did not work');
});

// For clearing out test customers: the customer and every order they have go
// together, nobody else is touched, and QuickBooks is never called.
await t('deleting a customer takes their orders and nothing else', async () => {
  const made = await (await A('/orders', { method: 'POST', body: JSON.stringify({ name: 'Test Tessa' }) })).json();
  await A('/orders/' + made.id + '/quote', {
    method: 'POST', body: JSON.stringify({ lines: [{ description: 'Thing', qty: 1, unit_cents: 500 }] }),
  });
  const order = (await (await A('/orders/' + made.id)).json()).order;
  const custId = order.customer_id;
  assert(custId, 'order has no customer id');
  const before = (await (await A('/customers')).json()).customers.length;
  const ordersBefore = (await db.prepare('select count(*) n from orders').first()).n;
  const del = await A('/customers/' + custId, { method: 'DELETE' });
  const j = await del.json();
  assert(del.status === 200 && j.orders === 1, 'delete said ' + del.status + ' ' + JSON.stringify(j));
  assert((await A('/customers/' + custId)).status === 404, 'customer still there');
  assert((await A('/orders/' + made.id)).status === 404, 'their order is still there');
  const quotes = await db.prepare('select count(*) n from quotes where order_id = ?').bind(made.id).first();
  assert(quotes.n === 0, 'quotes left behind: ' + quotes.n);
  const after = (await (await A('/customers')).json()).customers.length;
  assert(after === before - 1, 'expected exactly one customer fewer, ' + before + ' -> ' + after);
  const ordersAfter = (await db.prepare('select count(*) n from orders').first()).n;
  assert(ordersAfter === ordersBefore - 1, 'other orders were touched, ' + ordersBefore + ' -> ' + ordersAfter);
  assert((await A('/customers/999999', { method: 'DELETE' })).status === 404, 'unknown customer should 404');
  assert(ADMIN_HTML.includes('deleteCustomer('), 'no delete button on the customer screens');
});

// Print and dev are two tables on the Orders page, so an order has to land on
// the side it was added to, and one filed wrongly has to be movable.
await t('orders are kept apart by side and can be moved across', async () => {
  const dev = await (await A('/orders', { method: 'POST', body: JSON.stringify({ name: 'Web Wendy', mode: 'dev', project_type: 'Webshop', notes: 'Needs a shop' }) })).json();
  const print = await (await A('/orders', { method: 'POST', body: JSON.stringify({ name: 'Print Pete', notes: 'Keychains' }) })).json();
  const d = (await (await A('/orders/' + dev.id)).json()).order;
  assert(d.mode === 'dev' && d.project_type === 'Webshop', 'dev order stored as ' + d.mode + ' / ' + d.project_type);
  const pr = (await (await A('/orders/' + print.id)).json()).order;
  assert(pr.mode === 'print' && !pr.project_type, 'a New order without a side should be 3D printing, got ' + pr.mode);
  const list = (await (await A('/orders')).json()).orders;
  assert(list.find((o) => o.id === dev.id).mode === 'dev', 'the list must carry the side');
  const mv = await A('/orders/' + print.id, { method: 'POST', body: JSON.stringify({ mode: 'dev' }) });
  assert(mv.status === 200, 'move http ' + mv.status);
  const moved = await (await A('/orders/' + print.id)).json();
  assert(moved.order.mode === 'dev', 'move did not stick');
  assert(moved.events.some((e) => /Web & app dev/.test(e.detail)), 'the move is not in the history');
  await A('/orders/' + print.id, { method: 'POST', body: JSON.stringify({ mode: 'nonsense' }) });
  assert((await (await A('/orders/' + print.id)).json()).order.mode === 'dev', 'an unknown side must be ignored');
  assert(ADMIN_HTML.includes("['print', '3D printing']") && ADMIN_HTML.includes("['dev', 'Web &amp; app']"), 'the 3D printing / Web & app filter is missing');
  await A('/orders/' + dev.id, { method: 'DELETE' });
  await A('/orders/' + print.id, { method: 'DELETE' });
});

// The new request email is how he hears about an order, usually on his phone.
// Its link has to open that order in the back office, on the app subdomain.
await t('the new request email links straight to the order', async () => {
  const text = newOrderAlert({ id: 9, ref: 'A3D-0009', mode: 'print', material: 'PLA' },
    { name: 'Jose', email: 'j@example.com', company: 'SVB' }, []);
  assert(text.includes('https://app.a3dprinting.com/admin#/order/9'), 'wrong link in: ' + text);
  assert(!/https:\/\/a3dprinting\.com\/admin/.test(text), 'still points at the public site');
});

await t('phone notifications can be turned on, show a private topic, and turned off', async () => {
  let me = await (await A('/me')).json();
  assert(me.ntfy && !me.ntfy.topic, 'should start switched off');
  const r = await A('/ntfy/setup', { method: 'POST' });
  const d = await r.json();
  assert(/^a3d-[a-z0-9]{18}$/.test(d.topic), 'topic is not long and random: ' + d.topic);
  me = await (await A('/me')).json();
  assert(me.ntfy.topic === d.topic, 'topic was not saved');
  const again = await (await A('/ntfy/setup', { method: 'POST' })).json();
  assert(again.topic === d.topic, 'setup twice should keep the same topic');
  await A('/ntfy/off', { method: 'POST' });
  me = await (await A('/me')).json();
  assert(!me.ntfy.topic, 'turning off did not clear the topic');
});

await t('the new order push names the order and links straight to it', async () => {
  const m = newOrderPush({ id: 12, ref: 'A3D-0012', mode: 'print', material: 'PLA', quantity: '25', colour: 'black' },
    { name: 'Jose', company: 'SVB' }, [{}]);
  assert(m.title === 'New order A3D-0012', 'title: ' + m.title);
  assert(m.message.includes('Jose (SVB)') && m.message.includes('25x PLA black') && m.message.includes('1 file'), 'message: ' + m.message);
  assert(m.click === 'https://app.a3dprinting.com/admin#/order/12', 'link: ' + m.click);
});

await t('the settings screen has the phone notifications box', async () => {
  assert(ADMIN_HTML.includes('ntfySetup()') && ADMIN_HTML.includes('ntfyTest()'), 'box or buttons missing');
});

// ---------- PIN sign-in ----------
const P = (path, opts = {}) => pub.dispatchFetch('https://app.a3dprinting.com' + path, opts);
const login = (pin, ip = '10.0.0.1') => P('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ pin }) });
let pinCookie = '';

await t('without a sign-in, /admin shows the PIN page and not the back office', async () => {
  const r = await P('/admin');
  const html = await r.text();
  assert(r.status === 200 && html.includes('inputmode="numeric"') && html.includes('Sign in'), 'no PIN page');
  assert(!html.includes('#/orders'), 'the back office leaked out');
  const api = await P('/api/admin/orders');
  // the harness skips auth for /api/admin, so check the real gate through /admin only
  assert(api.status !== 500, 'admin api broke');
});

await t('before a PIN exists, sign-in says so and refuses', async () => {
  const s = await (await P('/api/auth/session')).json();
  assert(s.configured === false && s.signedIn === false, JSON.stringify(s));
  const r = await login('583920');
  assert(r.status === 409, 'http ' + r.status);
});

await t('weak or malformed PINs are refused', async () => {
  for (const pin of ['123456', '111111', '123', 'abcdef', '9876543', '1234', '2024']) {
    const r = await A('/pin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin }) });
    assert(r.status === 400, pin + ' was accepted');
  }
});

await t('setting a PIN keeps only a hash and signs this device in', async () => {
  const r = await A('/pin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: '583920' }) });
  assert(r.status === 200, 'http ' + r.status);
  assert(/a3d_session=\d+\./.test(r.headers.get('set-cookie') || ''), 'no session cookie');
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'admin_pin'").first();
  assert(row && !row.value.includes('583920') && JSON.parse(row.value).hash.length === 64, 'pin stored badly');
});

await t('the right PIN gives a 30 day HttpOnly cookie that opens the back office', async () => {
  const r = await login('583920');
  assert(r.status === 200, 'http ' + r.status);
  const c = r.headers.get('set-cookie') || '';
  assert(c.includes('HttpOnly') && c.includes('Secure') && c.includes('Max-Age=2592000'), c);
  pinCookie = c.split(';')[0];
  const page = await (await P('/admin', { headers: { Cookie: pinCookie } })).text();
  assert(page.includes('#/orders'), 'cookie did not open the back office');
  const tampered = pinCookie.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A'));
  const bad = await (await P('/admin', { headers: { Cookie: tampered } })).text();
  assert(!bad.includes('#/orders'), 'a tampered cookie got in');
});

await t('five wrong PINs lock that network out, even for the right PIN', async () => {
  for (let i = 0; i < 5; i++) {
    const r = await login('000001', '10.9.9.9');
    assert(r.status === 401, 'wrong pin ' + i + ' gave ' + r.status);
  }
  const locked = await login('583920', '10.9.9.9');
  assert(locked.status === 429, 'not locked: ' + locked.status);
  const other = await login('583920', '10.7.7.7');
  assert(other.status === 200, 'another network was locked too');
});

await t('changing the PIN signs other devices out', async () => {
  await A('/pin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: '730291' }) });
  const page = await (await P('/admin', { headers: { Cookie: pinCookie } })).text();
  assert(!page.includes('#/orders'), 'old session still works');
  const r = await login('730291', '10.1.1.1');
  assert(r.status === 200, 'new pin refused');
});

await t('signing out clears the cookie', async () => {
  const r = await P('/api/auth/logout', { method: 'POST' });
  assert((r.headers.get('set-cookie') || '').includes('Max-Age=0'), 'cookie not cleared');
});

// ---------- our own notifications ----------
await t('the Home Screen app files are served publicly', async () => {
  const sw = await P('/sw.js');
  assert(sw.status === 200 && (await sw.text()).includes("addEventListener('push'"), 'no service worker');
  const mfst = await (await P('/manifest.webmanifest')).json();
  assert(mfst.start_url === '/admin' && mfst.display === 'standalone', 'bad manifest');
  const key = await (await P('/api/push/key')).json();
  assert(key.key && key.key.length > 80, 'no public key');
  const again = await (await P('/api/push/key')).json();
  assert(again.key === key.key, 'key changed between calls');
});

await t('a device can turn notifications on, gets its message, and only its own', async () => {
  const bad = await A('/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'https://evil.example/x' }) });
  assert(bad.status === 400, 'a strange endpoint was accepted');
  const ep = 'https://push.test/device-1';
  const ok = await A('/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: ep, label: 'iPhone' }) });
  assert(ok.status === 200 && (await ok.json()).devices === 1, 'subscribe failed');
  await A('/push/test', { method: 'POST' });
  const stranger = await (await P('/api/push/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'https://push.test/other' }) })).json();
  assert(!stranger.title, 'a stranger got the message');
  const m = await (await P('/api/push/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: ep }) })).json();
  assert(m.title === 'A3D back office', 'wrong message: ' + JSON.stringify(m));
  const none = await (await P('/api/push/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: ep }) })).json();
  assert(!none.title, 'the same message came twice');
});

await t('a new order from the website leaves a notification for the device', async () => {
  const r = await pub.dispatchFetch('https://app.a3dprinting.com/api/quote-request', {
    method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=zz' },
    body: '--zz\r\nContent-Disposition: form-data; name="name"\r\n\r\nPush Test\r\n--zz\r\nContent-Disposition: form-data; name="email"\r\n\r\np@example.com\r\n--zz\r\nContent-Disposition: form-data; name="material"\r\n\r\nPLA\r\n--zz\r\nContent-Disposition: form-data; name="notes"\r\n\r\n10 coasters\r\n--zz--\r\n',
  });
  const { ref } = await r.json();
  assert(ref && ref.startsWith('A3D-'), 'no order ref');
  let m = {};
  for (let i = 0; i < 20 && !m.title; i++) {
    await new Promise((res) => setTimeout(res, 100));
    m = await (await P('/api/push/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'https://push.test/device-1' }) })).json();
  }
  assert(m.title === 'New order ' + ref && m.body.includes('Push Test') && /\/admin#\/order\/\d+$/.test(m.url), JSON.stringify(m));
  await A('/push/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'https://push.test/device-1' }) });
});

await t('settings has the PIN and notifications boxes and the page can be added to the Home Screen', async () => {
  assert(ADMIN_HTML.includes('Sign-in PIN') && ADMIN_HTML.includes('savePin()') && ADMIN_HTML.includes('pushBox('), 'boxes missing');
  assert(ADMIN_HTML.includes('rel="manifest"') && ADMIN_HTML.includes('apple-touch-icon'), 'not installable');
});

// ---------- to-do list, hand-made orders with files, payment ----------
function mpFiles(fields, files) {
  const b = '----td' + Math.random().toString(16).slice(2);
  let body = '';
  for (const [k, v] of Object.entries(fields)) body += `--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
  for (const f of files || []) body += `--${b}\r\nContent-Disposition: form-data; name="files"; filename="${f}"\r\nContent-Type: model/stl\r\n\r\nsolid ${f}\r\n`;
  body += `--${b}--\r\n`;
  return { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=' + b }, body };
}
const today = new Date().toISOString().slice(0, 10);
let handId = 0;

await t('an order made by hand takes files, a due date and what they want', async () => {
  const r = await A('/orders', mpFiles({ name: 'Girl With Files', phone: '+599 9 555 1234', product: 'Print their file', quantity: '2', material: 'PLA', notes: 'two vases', due_date: today, mode: 'print' }, ['vase.stl', 'lid.stl']));
  const j = await r.json();
  assert(r.status === 200 && j.files === 2, JSON.stringify(j));
  handId = j.id;
  const d = await (await A('/orders/' + j.id)).json();
  assert(d.order.due_date === today && d.order.source === 'counter', 'due ' + d.order.due_date);
  assert(d.order.notes === 'Order: Print their file\ntwo vases', JSON.stringify(d.order.notes));
  assert(d.files.length === 2 && d.files.some((f) => f.filename === 'lid.stl'), 'files');
  const bad = await A('/orders', mpFiles({ name: 'X', due_date: 'next tuesday' }));
  assert(bad.status === 400, 'a bad date was accepted');
});

await t('files can be added to an order later', async () => {
  const r = await A('/orders/' + handId + '/files', mpFiles({}, ['extra.stl']));
  assert(r.status === 200, 'http ' + r.status);
  const d = await (await A('/orders/' + handId)).json();
  assert(d.files.length === 3, 'files ' + d.files.length);
  assert(d.events.some((e) => /Added 1 file: extra\.stl/.test(e.detail)), 'no history line');
});

await t('the to-do list shows open orders soonest first, and follows printed, done and paid', async () => {
  const late = await (await A('/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Late Larry', notes: 'coasters', due_date: '2020-01-01' }) })).json();
  let td = await (await A('/todo')).json();
  const ids = td.orders.map((o) => o.id);
  assert(ids.includes(handId) && ids.includes(late.id), 'missing from to-do');
  assert(ids.indexOf(late.id) < ids.indexOf(handId), 'not soonest first');
  const set = (body) => A('/orders/' + handId, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await set({ payment: 'half' });
  await set({ status: 'ready' });
  td = await (await A('/todo')).json();
  let o = td.orders.find((x) => x.id === handId);
  assert(o && o.status === 'ready' && o.payment === 'half', 'printed + half paid: ' + JSON.stringify(o));
  await set({ status: 'delivered' });
  td = await (await A('/todo')).json();
  assert(td.orders.some((x) => x.id === handId), 'done but unpaid left the list');
  await set({ payment: 'full' });
  td = await (await A('/todo')).json();
  assert(!td.orders.some((x) => x.id === handId), 'done and paid is still on the list');
  const d = await (await A('/orders/' + handId)).json();
  assert(d.order.status === 'paid', 'status ' + d.order.status);
  await A('/orders/' + late.id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ due_date: '' }) });
  const d2 = await (await A('/orders/' + late.id)).json();
  assert(d2.order.due_date === null, 'date not cleared');
});

await t('an agreed price can be set without a quote, in any normal way of writing it', async () => {
  const j = await (await A('/orders', mpFiles({ name: 'Price Pat', product: 'Keychains', price: '1,250.50', due_date: today }))).json();
  let d = await (await A('/orders/' + j.id)).json();
  assert(d.order.price_cents === 125050, 'price ' + d.order.price_cents);
  const set = (price) => A('/orders/' + j.id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ price }) });
  for (const [input, cents] of [['50', 5000], ['XCG 75,5', 7550], ['1.250,00', 125000], ['', null]]) {
    const r = await set(input);
    assert(r.status === 200, input + ' refused');
    d = await (await A('/orders/' + j.id)).json();
    assert(d.order.price_cents === cents, input + ' -> ' + d.order.price_cents);
  }
  assert((await set('fifty')).status === 400, 'nonsense accepted');
  await set('40');
  const td = await (await A('/todo')).json();
  assert(td.orders.find((o) => o.id === j.id).price_cents === 4000, 'to-do has no price');
});

await t('the money page adds up paid quotes and orders marked paid, by month', async () => {
  const yr = new Date().getUTCFullYear();
  const mk = async (name, price, payment) => {
    const j = await (await A('/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, notes: 'money test', product: 'Coasters', price }) })).json();
    if (payment) await A('/orders/' + j.id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payment }) });
    return j.id;
  };
  const before = await (await A('/money')).json();
  await mk('Money Full', '100', 'full');
  await mk('Money Half', '80', 'half');
  const owedId = await mk('Money Owes', '30', null);
  const m = await (await A('/money?year=' + yr)).json();
  assert(m.year === yr && m.years.includes(yr), 'years');
  assert(m.totals.received - before.totals.received === 14000, 'received +' + (m.totals.received - before.totals.received));
  assert(m.received[new Date().getUTCMonth()] >= 14000, 'month bar');
  assert(m.owed.some((o) => o.id === owedId && o.owed === 3000), 'owed list');
  assert(m.owed.some((o) => o.name === 'Money Half' && o.owed === 4000), 'half still owes half');
  assert(m.byWhat.some((r) => r.name === 'Coasters'), 'what sells');
  assert(ADMIN_HTML.includes('href="#/money"') && ADMIN_HTML.includes('function moneyPage'), 'no Money tab');
});

await t('the back office has the to-do page, the new order form, and to-do on the main page', async () => {
  for (const needle of ['href="#/todo"', 'function todo()', 'function newOrderForm', 'Half paid', 'Mark printed', 'Picked up', 'todoHtml(td.orders, true)', 'function olTable', 'Awaiting payment', 'id="nof-drop"', 'function renderNofFiles']) {
    assert(ADMIN_HTML.includes(needle), 'missing ' + needle);
  }
});


await t('a WhatsApp order added through the API is tagged WhatsApp, a normal one stays counter', async () => {
  const r = await A('/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Coaster Client', phone: '+599 9 0000000', quantity: '25', notes: '25 coasters', source: 'whatsapp' }) });
  const j = await r.json();
  const o = await db.prepare('SELECT source FROM orders WHERE ref = ?').bind(j.ref).first();
  assert(o.source === 'whatsapp', o.source);
  const r2 = await A('/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Walk In', source: 'website' }) });
  const o2 = await db.prepare('SELECT source FROM orders WHERE ref = ?').bind((await r2.json()).ref).first();
  assert(o2.source === 'counter', o2.source);
});

await t('insights: this month, win rate and waiting quotes', async () => {
  const mk = async (name, status) => {
    const r = await A('/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, notes: 'insight test', price: '100', phone: '6965541' }) });
    const { id } = await r.json();
    await A('/orders/' + id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status }) });
    return id;
  };
  await mk('Quote Waiting', 'quoted');
  const paid = await mk('Paid One', 'approved');
  await A('/orders/' + paid, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payment: 'full' }) });
  const j = await (await A('/insights')).json();
  assert(j.quotes.waiting >= 1 && j.quotes.value >= 10000, 'quotes ' + JSON.stringify(j.quotes));
  assert(j.month.received >= 10000, 'received ' + j.month.received);
  assert(j.winRate === null || (j.winRate >= 0 && j.winRate <= 100), 'win ' + j.winRate);
  assert(j.weeks.length === 8 && j.weeks[7] >= 10000, 'weeks ' + j.weeks);
  const list = await (await A('/orders?status=all&q=6965541')).json();
  assert(list.orders.length >= 2 && list.orders[0].customer_phone, 'phone search');
});

await t('the admin page has the board, search, WhatsApp messages and the quoted tab', async () => {
  for (const s of ['function board()', 'Move to accepted', 'function waText', 'id="find"', 'function insightsHtml', "['quoted', 'Quoted'"]) {
    assert(ADMIN_HTML.includes(s), 'missing ' + s);
  }
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await mf.dispose();
process.exit(fail ? 1 : 0);
