// node --experimental-strip-types tests/billing.test.mjs - paid users on Radar and Campaign (2026-12-29, v1.35.0)
// The real page API, the real Supabase function and the real rules, against a small stand-in for the database and Stripe.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sign } from '../functions/_lib/session.js';
import { readConfig, stateOf, verifySignature, form, STRIPE_VERSION } from '../supabase/functions/_shared/billing.js';

const SERVER = 'test-server-secret-0123456789abcdef0123', WH = 'whsec_test', ORIGIN = 'https://radar.gershon.ai';
let handler, env_ = {}, n = 0;
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://pkzeeqehwmtnqxdpdesl.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ...env_ }[k]) }, serve: f => { handler = f; } };

// ---- stand-in database ----
const PK = { billing_users: ['product', 'person_ref'], billing_payers: ['livemode', 'email'], billing_events: ['id'] };
const tables = {};
const PEOPLE = [
  { product: 'radar', person_ref: 'OWNERCLIENT', name: 'Pat Client (Acme)', email: 'pat@acme.test', account: 'OWNERCLIENT', company: null, status: 'active' },
  { product: 'radar', person_ref: 'OWNERCLIENT:m1', name: 'Sam Helper', email: null, account: 'OWNERCLIENT', company: null, status: 'invited' },
  { product: 'campaign', person_ref: 'team:t1', name: 'Pat Client', email: 'pat@acme.test', account: 'w1', company: 'Acme', status: 'active' }
];
let people = PEOPLE, dbDown = false;
const USERS = [
  { owner_key: 'OWNERADMIN', linkedin_sub: 'sub-admin', is_admin: true, status: 'active', display_name: 'Olivier' },
  { owner_key: 'OWNERCLIENT', linkedin_sub: 'sub-client', is_admin: false, status: 'active', display_name: 'Pat Client' },
  { owner_key: 'OWNEROLDADM', linkedin_sub: 'sub-old', is_admin: true, status: 'suspended', display_name: 'Old Admin' }
];
function rest(url, o) {
  if (dbDown) return new Response('down', { status: 500 });
  const u = new URL(url), t = u.pathname.split('/').pop(), body = o.body ? JSON.parse(o.body) : null;
  if (t === 'radar_server_secret') return Response.json(SERVER);
  if (t === 'radar_server_secret_ok') return Response.json(body.p === SERVER);
  if (t === 'billing_people') return Response.json(people);
  if (t === 'config') return Response.json([{ value: JSON.stringify([{ id: 'm1', name: 'Sam Helper', token: 'x'.repeat(24), role: 'full', sub: 'sub-sam' }]) }]);
  const rows = t === 'users' ? USERS : (tables[t] ||= []);
  if (o.method === 'POST') {
    const old = PK[t] && rows.find(r => PK[t].every(k => r[k] === body[k]));
    if (!old) rows.push({ ...(t === 'billing_users' ? { plan: 'free', livemode: false } : {}), ...body });
    else if (/merge/.test(o.headers.Prefer)) Object.assign(old, body);
    return new Response(null, { status: 201 });
  }
  const f = [...u.searchParams].filter(([, v]) => /^eq\./.test(v));
  return Response.json(rows.filter(r => f.every(([k, v]) => String(r[k]) === v.slice(3))).map(r => ({ ...r })));
}

// ---- stand-in Stripe ----
let S, calls;
const resetStripe = () => { S = { prices: [], customers: [], sessions: [], subs: [], idem: new Map(), live: false }; calls = []; };
resetStripe();
const obj = p => { const out = {}; for (const [k, v] of p) { const path = k.replace(/\]/g, '').split('['); let c = out; path.slice(0, -1).forEach(x => { c = c[x] ||= {}; }); c[path.at(-1)] = v; } return out; };
function stripe(url, o) {
  const u = new URL(url), path = u.pathname.slice(4), post = o.method === 'POST', p = obj(new URLSearchParams(post ? o.body : u.search));
  assert.equal(o.headers['Stripe-Version'], STRIPE_VERSION);
  assert.match(o.headers.Authorization, /^Bearer (sk|rk)_(test|live)_/);
  calls.push(`${o.method} ${path}`);
  const key = o.headers['Idempotency-Key'];
  if (key && S.idem.has(key)) { const [b, r] = S.idem.get(key); return b === o.body ? Response.json(r) : Response.json({ error: { type: 'idempotency_error' } }, { status: 400 }); }
  const make = (list, prefix, x) => { const r = { id: prefix + '_' + (++n), livemode: S.live, ...x }; list.push(r); if (key) S.idem.set(key, [o.body, r]); return Response.json(r); };
  const none = () => Response.json({ error: { type: 'invalid_request_error', code: 'resource_missing' } }, { status: 404 });
  let m;
  if (path === 'prices' && !post) return Response.json({ data: S.prices.filter(x => x.lookup_key === p.lookup_keys[0] && p.active === 'true').slice(0, 1) });
  if (path === 'prices') return make(S.prices, 'price', { lookup_key: p.lookup_key, unit_amount: Number(p.unit_amount), currency: p.currency, recurring: { interval: p.recurring.interval, interval_count: 1 }, product: p.product_data.name });
  if (path === 'customers' && post) return make(S.customers, 'cus', { email: p.email, name: p.name });
  if (path === 'checkout/sessions' && post) {
    assert.equal(p.mode, 'subscription'); assert(S.prices.some(x => x.id === p.line_items[0].price)); assert.equal(p.line_items[0].quantity, '1');
    assert(S.customers.some(c => c.id === p.customer)); assert.deepEqual(p.metadata, p.subscription_data.metadata);
    return make(S.sessions, 'cs', { status: 'open', url: 'https://checkout.stripe.com/c/pay/' + n, customer: p.customer, metadata: p.metadata, price: p.line_items[0].price, subscription: null, success_url: p.success_url, cancel_url: p.cancel_url });
  }
  if ((m = path.match(/^checkout\/sessions\/(cs_\d+)(\/expire)?$/))) {
    const s = S.sessions.find(x => x.id === m[1]); if (!s) return none();
    if (m[2]) { if (s.status !== 'open') return Response.json({ error: { type: 'invalid_request_error' } }, { status: 400 }); s.status = 'expired'; s.url = null; }
    return Response.json(s);
  }
  if ((m = path.match(/^subscriptions\/(sub_\d+)$/))) {
    const s = S.subs.find(x => x.id === m[1]); if (!s) return none();
    if (o.method === 'DELETE') s.status = 'canceled';
    if (post) { if ('cancel_at_period_end' in p) s.cancel_at_period_end = p.cancel_at_period_end === 'true'; if (p.cancel_at === '') s.cancel_at = null; }
    return Response.json(s);
  }
  throw new Error('unexpected Stripe call ' + o.method + ' ' + path);
}
const END = 1800000000;
// The payer pays with a test card on Stripe's page.
function payWithCard(session, status = 'active') {
  assert.equal(session.status, 'open');
  const s = { id: 'sub_' + (++n), object: 'subscription', livemode: S.live, status, cancel_at_period_end: false, cancel_at: null, metadata: session.metadata, items: { data: [{ current_period_end: END, price: { id: session.price } }] } };
  S.subs.push(s); session.status = 'complete'; session.url = null; session.subscription = s.id; return s;
}
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (url.startsWith('https://api.stripe.com/v1/')) return stripe(url, o);
  if (url.includes('/functions/v1/billing')) return handler(new Request(url, o));
  if (url.includes('/rest/v1/')) return rest(url, { headers: {}, ...o });
  throw new Error('unexpected address ' + url);
};
await import('../supabase/functions/billing/index.ts');
const adminApi = await import('../functions/api/admin-billing.js'), mineApi = await import('../functions/api/billing.js'), payPage = await import('../functions/pay.js');

const env = { SESSION_SECRET: 's', SUPABASE_SERVICE_KEY: 'k' };
const cookie = async (s, key = 's') => ({ Cookie: 'radar_session=' + await sign(s, key) });
const ADMIN = await cookie({ sub: 'sub-admin', owner_key: 'OWNERADMIN' }), CLIENT = await cookie({ sub: 'sub-client', owner_key: 'OWNERCLIENT' });
const call = async (headers, body, extra = {}) => {
  const r = await adminApi.onRequest({ env, request: new Request(ORIGIN + '/api/admin-billing', body ? { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...headers, ...extra }, body: JSON.stringify(body) } : { headers }) });
  return { status: r.status, ...(await r.json()) };
};
const RADAR = { product: 'radar', person_ref: 'OWNERCLIENT' }, CAMP = { product: 'campaign', person_ref: 'team:t1' };
const PAYER = { payer_name: 'Acme Accounts', payer_email: 'Accounts@Acme.test ' };
const line = async x => (await call(ADMIN)).people.find(y => y.product === x.product && y.person_ref === x.person_ref);
const mine = async h => (await mineApi.onRequest({ env, request: new Request(ORIGIN + '/api/billing', { headers: h }) })).json();
const open = async (url, method = 'GET') => payPage.onRequest({ env, request: new Request(url, { method }) });
const session = r => S.sessions.find(s => s.url === r.headers.get('location'));
const signed = (body, secret = WH, t = Math.floor(Date.now() / 1000)) => ({ 'stripe-signature': `t=${t},v0=${'0'.repeat(64)},v1=${createHmac('sha256', secret).update(t + '.' + body).digest('hex')}` });
const hook = async (type, object, { id = 'evt_' + (++n), livemode = S.live, secret } = {}) => {
  const body = JSON.stringify({ id, type, livemode, data: { object } });
  const r = await handler(new Request('https://pkzeeqehwmtnqxdpdesl.supabase.co/functions/v1/billing/webhook', { method: 'POST', body, headers: signed(body, secret) }));
  return { status: r.status, ...(await r.json()) };
};
const TEST_KEYS = { STRIPE_SECRET_KEY: 'rk_test_1', STRIPE_WEBHOOK_SECRET: WH };

// 1. before Stripe is connected: everybody is free, the page opens, nobody can be switched
{
  const d = await call(ADMIN);
  assert.equal(d.mode, 'off'); assert.equal(d.people.length, 3); assert(d.people.every(x => x.state === 'free'));
  assert.deepEqual(d.people.map(x => x.company), ['Acme', '', 'Acme']);
  assert.equal((await call(ADMIN, { action: 'set-paid', ...RADAR, ...PAYER })).status, 503);
  assert.equal((tables.billing_users || []).length, 0);
  assert.equal((await mine(CLIENT)).plan, 'free');
}
// 2. only an active admin may look or change
env_ = TEST_KEYS;
const outsiders = [{}, CLIENT, await cookie({ sub: 'sub-admin' }, 'forged'), await cookie({ sub: 'sub-client', owner_key: 'OWNERADMIN', adm: true, email: 'admin@x.test' }),
  await cookie({ sub: 'sub-admin', owner_key: 'OWNERCLIENT', role: 'full' }), await cookie({ sub: 'sub-old', owner_key: 'OWNEROLDADM', adm: true }), await cookie({ sub: "x')or(is_admin.eq.true" })];
for (const h of outsiders) {
  assert([401, 403].includes((await call(h)).status)); assert.equal((await call(h)).people, undefined);
  for (const action of ['set-paid', 'set-free', 'set-company', 'create-prices']) assert([401, 403].includes((await call(h, { action, ...RADAR, ...PAYER })).status));
}
assert.equal((await call(ADMIN, { action: 'set-paid', ...RADAR, ...PAYER }, { Origin: 'https://evil.test' })).status, 403, 'another website');
assert.equal((await call(ADMIN, { action: 'set-paid', ...RADAR, ...PAYER }, { 'Content-Type': 'text/plain' })).status, 403);
assert.equal((await call(ADMIN, { action: 'pay', ...RADAR })).status, 400);
dbDown = true; assert.equal((await call(ADMIN)).status, 503, 'fails closed'); dbDown = false;
for (const h of [{}, { 'x-radar-server': 'wrong-wrong-wrong-wrong-wrong-wrong' }])
  assert.equal((await handler(new Request('https://x.test/billing', { method: 'POST', headers: h, body: '{"action":"list"}' }))).status, 401);
assert.equal(calls.length, 0); assert.equal((tables.billing_users || []).length, 0, 'nothing was written by any of them');

// 3. switched to paid: a link, no charge, nothing sent, nothing said to the person
assert.equal((await call(ADMIN, { action: 'set-paid', ...RADAR, payer_email: 'not an email' })).status, 400);
assert.equal((await call(ADMIN, { action: 'set-paid', product: 'radar', person_ref: 'NOBODY', ...PAYER })).status, 404);
assert.equal((await call(ADMIN, { action: 'set-paid', product: 'constructor', person_ref: 'x', ...PAYER })).status, 400);
const a = await call(ADMIN, { action: 'set-paid', ...RADAR, ...PAYER });
assert.equal(a.state, 'waiting'); assert.match(a.pay_url, /^https:\/\/radar\.gershon\.ai\/pay\?k=[a-f0-9]{64}$/);
assert.equal((await line(RADAR)).state, 'waiting'); assert.equal((await line(RADAR)).payer_email, 'accounts@acme.test');
assert.equal((await line(CAMP)).state, 'free', 'the other platform is separate');
assert.equal((await mine(CLIENT)).plan, 'free'); assert.equal(S.sessions.length, 0);
// opening the link shows the price and changes nothing; the button goes to Stripe
const shown = await (await open(a.pay_url)).text();
assert.match(shown, /Radar, \$200 a month/); assert.match(shown, /Pat Client \(Acme\)/); assert.match(shown, /every month until it is cancelled/); assert.match(shown, /This is a test/);
assert.equal(S.sessions.length, 0);
const [c1, c2] = await Promise.all([open(a.pay_url, 'POST'), open(a.pay_url, 'POST')]);
assert.equal(c1.status, 303); assert.equal(c1.headers.get('location'), c2.headers.get('location')); assert.equal(S.sessions.length, 1, 'two clicks, one payment page');
assert.equal((await open(a.pay_url, 'POST')).headers.get('location'), c1.headers.get('location'));
assert.equal(S.prices[0].unit_amount, 20000); assert.equal(S.customers.length, 1);
assert.match(await (await open(ORIGIN + '/pay?k=done')).text(), /Payment received/);
for (const k of ['', 'x', 'f'.repeat(64)]) { assert.equal((await open(ORIGIN + '/pay?k=' + k)).status, 404); assert.equal((await open(ORIGIN + '/pay?k=' + k, 'POST')).status, 404); }

// 4. paid: only a signed message counts, and it is applied once
const cs = session(c1), sub = payWithCard(cs);
assert.equal((await hook('checkout.session.completed', { object: 'checkout.session', subscription: sub.id }, { secret: 'whsec_other' })).status, 400);
assert.equal((await line(RADAR)).state, 'waiting', 'an unsigned message changes nothing');
assert.equal((await hook('checkout.session.completed', { object: 'checkout.session', subscription: sub.id }, { id: 'evt_once' })).outcome, 'active');
assert.equal((await line(RADAR)).state, 'paid'); assert.equal((await line(RADAR)).period_end, new Date(END * 1000).toISOString()); assert.equal((await line(RADAR)).pay_url, null);
const before = calls.length;
assert.equal((await hook('checkout.session.completed', { object: 'checkout.session', subscription: sub.id }, { id: 'evt_once' })).outcome, 'repeated'); assert.equal(calls.length, before);
assert.match(await (await open(a.pay_url)).text(), /Already paid/); assert.match(await (await open(a.pay_url, 'POST')).text(), /Already paid/); assert.equal(S.sessions.length, 1);
assert.equal((await mine(CLIENT)).plan, 'free', 'a test payment is not shown to the client');
// a failed card later, then paid again; messages may come late or in any order
sub.status = 'past_due'; await hook('customer.subscription.updated', { object: 'subscription', id: sub.id, status: 'active' });
assert.equal((await line(RADAR)).state, 'problem');
sub.status = 'active'; await hook('customer.subscription.updated', { object: 'subscription', id: sub.id, status: 'past_due' });
assert.equal((await line(RADAR)).state, 'paid', 'the state is read from Stripe, not from the message');
assert.equal((await hook('customer.created', { object: 'customer' })).outcome, 'ignored');
assert.equal((await hook('customer.subscription.updated', { object: 'subscription', id: sub.id }, { livemode: true })).outcome, 'other mode');

// 5. back to free: no new charge, the paid month runs out; it can be undone until then
assert.equal((await call(ADMIN, { action: 'set-free', ...RADAR })).state, 'ending'); assert.equal(sub.cancel_at_period_end, true);
assert.equal((await line(RADAR)).ends_at, new Date(END * 1000).toISOString());
assert.equal((await call(ADMIN, { action: 'set-paid', ...RADAR })).state, 'paid'); assert.equal(sub.cancel_at_period_end, false); assert.equal((await line(RADAR)).state, 'paid');
sub.cancel_at = END; await hook('customer.subscription.updated', { object: 'subscription', id: sub.id }); assert.equal((await line(RADAR)).state, 'ending', 'ended on a date in Stripe itself');
await call(ADMIN, { action: 'set-paid', ...RADAR }); assert.equal(sub.cancel_at, null); assert.equal((await line(RADAR)).state, 'paid');
await call(ADMIN, { action: 'set-free', ...RADAR }); sub.status = 'canceled'; await hook('customer.subscription.deleted', { object: 'subscription', id: sub.id });
assert.equal((await line(RADAR)).state, 'free'); assert.equal((await open(a.pay_url)).status, 404);

// 6. paid a second time: the old subscription's late messages change nothing, the payer keeps one Stripe customer
const b = await call(ADMIN, { action: 'set-paid', ...RADAR, ...PAYER }); assert.notEqual(b.pay_url, a.pay_url);
await hook('customer.subscription.deleted', { object: 'subscription', id: sub.id }); assert.equal((await line(RADAR)).state, 'waiting');
const s2 = session(await open(b.pay_url, 'POST')); assert.equal(S.customers.length, 1); assert.equal(s2.customer, cs.customer);
// who pays changes while a payment page is open: the page is closed and the old link stops
const c = await call(ADMIN, { action: 'set-paid', ...RADAR, payer_name: '', payer_email: 'other@acme.test' });
assert.equal(s2.status, 'expired'); assert.equal((await open(b.pay_url)).status, 404); assert.equal((await open(c.pay_url)).status, 200);
// paid at the very moment the admin changes something: the payment wins and the admin is told
const s3 = session(await open(c.pay_url, 'POST')), sub3 = payWithCard(s3);
assert.equal((await call(ADMIN, { action: 'set-free', ...RADAR })).status, 409); assert.equal((await line(RADAR)).state, 'paid'); assert.equal(sub3.cancel_at_period_end, false);
// a second running subscription is flagged, never silently kept or dropped
const twin = { ...sub3, id: 'sub_' + (++n) }; S.subs.push(twin); await hook('customer.subscription.created', { object: 'subscription', id: twin.id });
assert.match((await line(RADAR)).problem, /Two subscriptions/); assert.equal((await line(RADAR)).state, 'paid');
twin.status = 'canceled'; await hook('customer.subscription.deleted', { object: 'subscription', id: twin.id }); assert.equal((await line(RADAR)).state, 'paid');
// someone removed from the platform while still charged stays on the page and can be stopped
people = PEOPLE.slice(1);
const gone = (await call(ADMIN)).gone; assert.equal(gone.length, 1); assert.equal(gone[0].name, 'Pat Client (Acme)'); assert.equal(gone[0].state, 'paid');
assert.equal((await call(ADMIN, { action: 'set-free', ...RADAR })).state, 'ending'); people = PEOPLE;

// a card that keeps failing: back to free stops it at once
const f0 = await call(ADMIN, { action: 'set-paid', product: 'radar', person_ref: 'OWNERCLIENT:m1', ...PAYER }), f1 = payWithCard(session(await open(f0.pay_url, 'POST')), 'past_due');
await hook('customer.subscription.updated', { object: 'subscription', id: f1.id }); assert.equal((await line({ product: 'radar', person_ref: 'OWNERCLIENT:m1' })).state, 'problem');
assert.equal((await call(ADMIN, { action: 'set-free', product: 'radar', person_ref: 'OWNERCLIENT:m1' })).state, 'free'); assert.equal(f1.status, 'canceled');

// 7. Campaign and a Radar helper are billed on their own; a cancelled wait leaves nothing behind
const d = await call(ADMIN, { action: 'set-paid', ...CAMP, ...PAYER }); assert.match(await (await open(d.pay_url)).text(), /Campaign, \$200 a month/);
const s4 = session(await open(d.pay_url, 'POST')); assert.deepEqual(s4.metadata, { gershon_product: 'campaign', gershon_person: 'team:t1' }); assert.equal(s4.customer, cs.customer);
assert.equal((await call(ADMIN, { action: 'set-free', ...CAMP })).state, 'free'); assert.equal(s4.status, 'expired'); assert.equal((await open(d.pay_url)).status, 404);
assert.equal((await call(ADMIN, { action: 'set-company', product: 'radar', person_ref: 'OWNERCLIENT:m1', company: '  Acme   Labs ' })).company, 'Acme Labs');
assert.equal((await line({ product: 'radar', person_ref: 'OWNERCLIENT:m1' })).company, 'Acme Labs');
assert(tables.billing_audit.every(x => x.actor) && tables.billing_audit.some(x => x.actor === 'Olivier' && x.action === 'paid'));

// 8. going live: a live key alone is refused; then everybody starts free again and no price is created by itself
env_ = { ...TEST_KEYS, STRIPE_SECRET_KEY: 'rk_live_1' };
{ const x = await call(ADMIN); assert.equal(x.mode, 'off'); assert.match(x.why, /not switched on/); assert.equal((await hook('customer.subscription.updated', { object: 'subscription', id: sub3.id })).status, 503); }
env_.BILLING_LIVE = 'on'; resetStripe(); S.live = true;
{
  const x = await call(ADMIN); assert.equal(x.mode, 'live'); assert.equal(x.prices_ready, false); assert(x.people.every(y => y.state === 'free')); assert.equal(x.gone.length, 0);
  assert.equal(x.people.find(y => y.person_ref === 'OWNERCLIENT:m1').company, 'Acme Labs', 'the companies stay');
  assert.equal((await call(ADMIN, { action: 'set-paid', ...RADAR, ...PAYER })).status, 503); assert.equal(S.prices.length, 0);
  await call(ADMIN, { action: 'create-prices' }); await call(ADMIN, { action: 'create-prices' }); assert.equal(S.prices.length, 2); assert.equal((await call(ADMIN)).prices_ready, true);
  const y = await call(ADMIN, { action: 'set-paid', ...RADAR, ...PAYER }); assert.doesNotMatch(await (await open(y.pay_url)).text(), /This is a test/);
  const live = payWithCard(session(await open(y.pay_url, 'POST'))); await hook('customer.subscription.created', { object: 'subscription', id: live.id });
  assert.deepEqual(await mine(CLIENT), { ok: true, plan: 'paid', amount: 200, period_end: new Date(END * 1000).toISOString(), ends_at: null, admin: false });
  assert.equal((await mine(await cookie({ sub: 'sub-sam', owner_key: 'OWNERCLIENT', role: 'full' }))).plan, 'free', 'a helper sees their own plan');
  S.prices[1].unit_amount = 9900; assert.equal((await call(ADMIN, { action: 'set-paid', ...CAMP, ...PAYER })).status, 409, 'a wrong price is never used');
}
// 9. small rules
assert.equal(readConfig({ key: 'pk_live_1', webhookSecret: WH, live: 'on' }).mode, 'off'); assert.match(readConfig({ key: 'sk_test_1' }).why, /signing secret/);
assert.equal(stateOf({ plan: 'free' }), 'free'); assert.equal(form({ a: { b: [{ c: 1 }] }, d: null }).toString(), 'a%5Bb%5D%5B0%5D%5Bc%5D=1');
const old = Math.floor(Date.now() / 1000) - 400; assert.equal(await verifySignature('x', signed('x', WH, old)['stripe-signature'], WH), false, 'an old message');
assert.equal(await verifySignature('x', signed('y')['stripe-signature'], WH), false); assert.equal(await verifySignature('x', '', WH), false);
// 10. nothing for free users is blocked or sold: the old untracked payment link is gone, and the plan is never used to block
const app = readFileSync(new URL('../app/app.html', import.meta.url), 'utf8');
assert(!/buy\.stripe\.com|Upgrade to Pro ↗/.test(app)); assert.match(readFileSync(new URL('../functions/api/me.js', import.meta.url), 'utf8'), /plan: 'pro',\s*\n\s*user:/);
for (const f of ['../functions/_lib/billing.js', '../functions/api/billing.js', '../functions/pay.js', '../app/admin-billing.html', '../supabase/functions/billing/index.ts', '../supabase/functions/_shared/billing.js'])
  assert(!/(sk|rk)_(test|live)_[A-Za-z0-9]{8}|whsec_[A-Za-z0-9]{8}/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), 'no key in ' + f);
console.log('billing: all checks passed');
