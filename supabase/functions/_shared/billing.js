// supabase/functions/_shared/billing.js (2026-12-29) - paid users on Radar and Campaign, $200 a month each.
// All the rules, with the database and Stripe passed in, so tests/billing.test.mjs runs them without either.
//
// plan  = what the administrator chose (free | paid). No row = free. Nothing in Radar or Campaign is blocked by it.
// state = what is true today, from plan + the Stripe subscription (stateOf below).
// Stripe tells us about payments through signed messages only; each one makes us read the subscription again from
// Stripe, so late, repeated or out-of-order messages all end in the same, current state.

export const AMOUNT = 20000;            // US cents, per user, per month, per platform
export const STRIPE_VERSION = '2025-03-31.basil';
export const PRODUCTS = {
  radar: { name: 'Radar, one user', lookup: 'radar_user_monthly_usd_200' },
  campaign: { name: 'Campaign, one user', lookup: 'campaign_user_monthly_usd_200' }
};
const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused']);
const EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed']);

export class BillingError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// ---- configuration: which Stripe mode the keys belong to ----
export function readConfig({ key = '', webhookSecret = '', live = '' } = {}) {
  key = String(key || '').trim(); webhookSecret = String(webhookSecret || '').trim();
  const m = key.match(/^(?:sk|rk)_(test|live)_/);
  const off = why => ({ mode: 'off', why, live: false, key: '', webhookSecret });
  if (!key) return off('Stripe is not connected yet.');
  if (!m) return off('The Stripe key is not a secret or restricted key.');
  if (m[1] === 'live' && live !== 'on') return off('A live Stripe key is set, but live payments are not switched on.');
  if (!/^whsec_/.test(webhookSecret)) return off('The Stripe signing secret is missing, so payments could not be recorded.');
  return { mode: m[1], why: '', live: m[1] === 'live', key, webhookSecret };
}

// ---- Stripe over HTTPS ----
export function form(params, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, name, out); else out.append(name, String(v));
  }
  return out;
}
export function stripeClient(key, fetcher = fetch) {
  return async (method, path, params, idempotencyKey) => {
    const q = method === 'GET' && params ? '?' + form(params) : '';
    const r = await fetcher('https://api.stripe.com/v1/' + path + q, {
      method,
      headers: {
        Authorization: 'Bearer ' + key, 'Stripe-Version': STRIPE_VERSION,
        ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
      },
      ...(method === 'POST' ? { body: form(params || {}).toString() } : {}),
      signal: AbortSignal.timeout(15000)
    });
    const body = await r.json().catch(() => null);
    if (!r.ok) {
      const e = new BillingError('Stripe refused the request. Nothing was charged.', 502);
      e.stripe = { status: r.status, code: body?.error?.code || '', type: body?.error?.type || '' };   // never the key or the message
      throw e;
    }
    return body;
  };
}

// ---- Stripe-Signature, checked on the untouched body ----
// Same rules as NexaShare's src/referrals.js: v1 only, five minutes, constant-time, several signatures while a secret is rolled.
export async function verifySignature(body, header, secret, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = String(header).split(',').map(p => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; });
  const t = (parts.find(([k]) => k === 't') || [])[1];
  if (!/^\d+$/.test(t || '') || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(t + '.' + body)));
  const hex = [...mac].map(b => b.toString(16).padStart(2, '0')).join('');
  return parts.filter(([k]) => k === 'v1').some(([, v]) => {
    if (!/^[a-f0-9]{64}$/.test(v)) return false;
    let d = 0; for (let i = 0; i < 64; i++) d |= hex.charCodeAt(i) ^ v.charCodeAt(i);
    return d === 0;
  });
}

// ---- what is true today ----
const EMPTY = { plan: 'free', payer_name: null, payer_email: null, pay_token: null, checkout_session_id: null, subscription_id: null, subscription_status: null, period_end: null, ends_at: null, problem: null };
// A row written while testing says nothing once the live key is in (and the other way round): only the company stays.
export function current(row, live) {
  if (!row) return { ...EMPTY, company: null };
  return live === null || row.livemode === live ? row : { ...row, ...EMPTY };   // null = Stripe is off: show what is recorded
}
export const subscribed = row => LIVE_STATUSES.has(row.subscription_status);
export function stateOf(row) {
  if (subscribed(row)) {
    if (row.subscription_status !== 'active' && row.subscription_status !== 'trialing') return 'problem';
    return row.ends_at ? 'ending' : 'paid';
  }
  return row.plan === 'paid' ? 'waiting' : 'free';
}

const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const normEmail = v => String(v ?? '').trim().toLowerCase();
export const isEmail = v => v.length <= 254 && /^[^\s@,;"'<>]+@[^\s@,;"'<>]+\.[a-z]{2,}$/.test(v);
function newToken() {
  const b = new Uint8Array(32); crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
const iso = s => (s ? new Date(s * 1000).toISOString() : null);
const idOf = v => (v && typeof v === 'object' ? v.id : v) || null;

// db: { people(), row(product, ref), rows(), rowByToken(token), save(product, ref, patch), payer(live, email),
//       addPayer(live, email, id), seen(eventId), remember(eventId, type, outcome), audit(entry) }
export function billing({ db, stripe, config, payUrl }) {
  const mode = config.mode === 'off' ? null : config.live;
  const need = () => { if (config.mode === 'off') throw new BillingError(config.why, 503); };
  const product = p => { if (!Object.hasOwn(PRODUCTS, p)) throw new BillingError('Unknown platform.'); return p; };
  const read = async (p, ref) => current(await db.row(p, ref), mode);

  async function person(p, ref) {
    const found = (await db.people()).find(x => x.product === p && x.person_ref === ref);
    if (!found) throw new BillingError('This person no longer has access.', 404);
    return found;
  }

  async function findPrice(p) {
    const list = await stripe('GET', 'prices', { lookup_keys: [PRODUCTS[p].lookup], active: true, limit: 1 });
    const price = list.data && list.data[0];
    if (!price) return null;
    if (price.unit_amount !== AMOUNT || price.currency !== 'usd' || price.recurring?.interval !== 'month' || (price.recurring.interval_count || 1) !== 1)
      throw new BillingError('The Stripe price is not $200 a month. No payment page was opened.', 409);
    return price.id;
  }
  async function createPrice(p) {
    return (await findPrice(p)) || (await stripe('POST', 'prices', {
      currency: 'usd', unit_amount: AMOUNT, recurring: { interval: 'month' }, lookup_key: PRODUCTS[p].lookup, product_data: { name: PRODUCTS[p].name }
    }, 'price:' + PRODUCTS[p].lookup)).id;
  }
  // In live mode a price is only ever created on purpose, with createPrices below.
  async function priceFor(p) {
    const id = config.live ? await findPrice(p) : await createPrice(p);
    if (!id) throw new BillingError('The live prices have not been created yet.', 503);
    return id;
  }

  async function customerFor(row) {
    const known = await db.payer(config.live, row.payer_email);
    if (known) return known;
    const c = await stripe('POST', 'customers', { email: row.payer_email, name: row.payer_name || undefined }, `customer:${row.payer_email}:${row.payer_name || ''}`);
    return db.addPayer(config.live, row.payer_email, c.id);
  }

  // The subscription as Stripe has it now, written on the person it was bought for.
  async function applySubscription(id, actor = 'Stripe') {
    const s = await stripe('GET', 'subscriptions/' + encodeURIComponent(id));
    const p = s.metadata?.gershon_product, ref = s.metadata?.gershon_person;
    if (!Object.hasOwn(PRODUCTS, p || '') || !ref) return 'not ours';
    if (s.livemode !== config.live) return 'other mode';
    const raw = await db.row(p, ref);
    if (!raw) return 'unknown person';
    const row = current(raw, config.live);
    const live = LIVE_STATUSES.has(s.status);
    if (row.subscription_id !== s.id) {
      if (!live) return 'older subscription';                                   // an earlier one ended: nothing changes
      if (subscribed(row)) {                                                    // two running at once: say so, change nothing
        await db.save(p, ref, { problem: 'Two subscriptions are running for this person. One must be cancelled in Stripe.' });
        await db.audit({ actor, product: p, person_ref: ref, action: 'second subscription', detail: { subscription: s.id } });
        return 'second subscription';
      }
    }
    const item = s.items?.data?.[0];
    const periodEnd = s.current_period_end || item?.current_period_end || null;
    await db.save(p, ref, {
      livemode: config.live, subscription_id: s.id, subscription_status: s.status, checkout_session_id: null, problem: null,
      period_end: iso(periodEnd), ends_at: live ? iso(s.cancel_at || (s.cancel_at_period_end ? periodEnd : null)) : null,
      ...(live ? {} : { plan: 'free', pay_token: null })                        // it is over: free again
    });
    if (row.subscription_status !== s.status || row.subscription_id !== s.id)
      await db.audit({ actor, product: p, person_ref: ref, action: 'subscription ' + s.status, detail: { subscription: s.id } });
    return s.status;
  }

  // Closes a payment page that is still open. If it was just paid, records that first and stops the change.
  async function closeCheckout(row, p, ref) {
    if (!row.checkout_session_id) return;
    const id = 'checkout/sessions/' + encodeURIComponent(row.checkout_session_id);
    let s = await stripe('GET', id);
    if (s.status === 'open') {
      try { s = await stripe('POST', id + '/expire'); } catch (e) { s = await stripe('GET', id); if (s.status === 'open') throw e; }
    }
    if (s.status === 'complete') {
      if (idOf(s.subscription)) await applySubscription(idOf(s.subscription));
      if (subscribed(await read(p, ref))) throw new BillingError('A payment for this person has just come in. Look at the list again before you change anything.', 409);
    }
    await db.save(p, ref, { checkout_session_id: null });
  }

  async function linked(token) {
    if (!/^[a-f0-9]{64}$/.test(String(token || '')) || config.mode === 'off') return null;
    const raw = await db.rowByToken(token);
    return raw && raw.livemode === config.live && raw.plan === 'paid' ? raw : null;
  }

  return {
    async list() {
      const [people, rows] = await Promise.all([db.people(), db.rows()]);
      const byKey = new Map(rows.map(r => [r.product + ' ' + r.person_ref, r]));
      let pricesReady = config.mode !== 'off';
      if (config.live) pricesReady = (await Promise.all(Object.keys(PRODUCTS).map(findPrice))).every(Boolean);
      return {
        mode: config.mode, why: config.why, amount: AMOUNT / 100, prices_ready: pricesReady,
        people: people.map(x => {
          const key = x.product + ' ' + x.person_ref, r = current(byKey.get(key), mode); byKey.delete(key);
          return view(x, r);
        }),
        // Someone who lost access but still has a running subscription must stay visible, or it is charged unseen.
        gone: [...byKey.values()].map(r => [r, current(r, mode)]).filter(([, r]) => subscribed(r) || r.plan === 'paid')
          .map(([raw, r]) => view({ product: raw.product, person_ref: raw.person_ref, name: raw.person_name || 'Removed person', email: null, account: null, company: null, status: 'removed' }, r))
      };
      function view(x, r) {
        const state = stateOf(r);
        return { ...x, company_set: r.company || null, state, plan: r.plan, payer_name: r.payer_name, payer_email: r.payer_email,
          period_end: r.period_end, ends_at: r.ends_at, problem: r.problem, pay_url: state === 'waiting' && r.pay_token ? payUrl(r.pay_token) : null };
      }
    },

    // What the person sees about their own plan. A payment that is only being asked for is not mentioned to them.
    async mine(p, ref, isAdmin = false) {
      const r = await read(product(p), String(ref || '')), state = stateOf(r);
      const paid = state !== 'free' && state !== 'waiting' && (config.live || isAdmin);
      return paid ? { plan: 'paid', amount: AMOUNT / 100, period_end: r.period_end, ends_at: r.ends_at } : { plan: 'free' };
    },

    async setPaid({ actor, product: p, person_ref: ref, payer_name, payer_email }) {
      need(); product(p); ref = String(ref || '');
      const who = await person(p, ref), row = await read(p, ref);
      if (subscribed(row)) {                                                    // already paying: only undo a planned end
        if (row.ends_at) {
          // Whichever way the end was planned: at period end (this page) or on a date (Stripe's own screens).
          const s = await stripe('GET', 'subscriptions/' + encodeURIComponent(row.subscription_id));
          await stripe('POST', 'subscriptions/' + encodeURIComponent(row.subscription_id),
            s.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: '' });
        }
        await db.save(p, ref, { plan: 'paid', changed_by: actor, changed_at: new Date().toISOString() });
        await applySubscription(row.subscription_id, actor);
        await db.audit({ actor, product: p, person_ref: ref, action: 'keep paid' });
        return { state: 'paid' };
      }
      const email = normEmail(payer_email), name = clean(payer_name, 120);
      if (!isEmail(email)) throw new BillingError('Enter the email address of whoever pays.');
      await priceFor(p);                                                        // fails here, before a link exists, not on the payer's screen
      await closeCheckout(row, p, ref);
      const token = newToken();
      await db.save(p, ref, { ...EMPTY, plan: 'paid', person_name: who.name, livemode: config.live, payer_email: email, payer_name: name || null, pay_token: token, changed_by: actor, changed_at: new Date().toISOString() });
      await db.audit({ actor, product: p, person_ref: ref, action: 'paid', detail: { payer: email, mode: config.mode } });
      return { state: 'waiting', pay_url: payUrl(token) };
    },

    async setFree({ actor, product: p, person_ref: ref }) {
      product(p); ref = String(ref || '');
      const row = await read(p, ref);
      const by = { plan: 'free', changed_by: actor, changed_at: new Date().toISOString() };
      if (subscribed(row)) {
        need();
        // Paid up: the paid month runs out. Payment failed: stop now, so Stripe no longer tries to collect it.
        const path = 'subscriptions/' + encodeURIComponent(row.subscription_id);
        if (stateOf(row) === 'problem') await stripe('DELETE', path);
        else await stripe('POST', path, { cancel_at_period_end: true });
        await db.save(p, ref, by);
        await applySubscription(row.subscription_id, actor);
      } else {
        if (row.checkout_session_id) { need(); await closeCheckout(row, p, ref); }
        await db.save(p, ref, { ...EMPTY, ...by });
      }
      await db.audit({ actor, product: p, person_ref: ref, action: 'free' });
      return { state: stateOf(await read(p, ref)) };
    },

    async setCompany({ actor, product: p, person_ref: ref, company }) {
      product(p); ref = String(ref || ''); await person(p, ref);
      const v = clean(company, 120) || null;
      await db.save(p, ref, { company: v });
      await db.audit({ actor, product: p, person_ref: ref, action: 'company', detail: { company: v } });
      return { company: v };
    },

    async createPrices({ actor }) {
      need();
      for (const p of Object.keys(PRODUCTS)) await createPrice(p);
      await db.audit({ actor, action: 'prices created', detail: { mode: config.mode } });
      return { ok: true };
    },

    // What a payment link is for, before anybody pays: { message: 'closed' | 'paid' } or { product, name, amount }.
    // Opening it changes nothing, so a mail program that opens links by itself does no harm.
    async offer(token) {
      const raw = await linked(token);
      if (!raw) return { message: 'closed' };
      if (subscribed(raw)) return { message: 'paid' };
      return { product: raw.product === 'radar' ? 'Radar' : 'Campaign', name: raw.person_name || '', amount: AMOUNT / 100, test: !config.live };
    },

    // The payer pressed the button: { url } of Stripe's payment page, or { message } when there is nothing to pay.
    async pay(token) {
      const raw = await linked(token);
      if (!raw) return { message: 'closed' };
      const p = raw.product, ref = raw.person_ref;
      if (subscribed(raw)) return { message: 'paid' };
      if (raw.checkout_session_id) {
        const s = await stripe('GET', 'checkout/sessions/' + encodeURIComponent(raw.checkout_session_id));
        if (s.status === 'open' && s.url) return { url: s.url };
        if (s.status === 'complete') {
          if (idOf(s.subscription)) await applySubscription(idOf(s.subscription));
          if (subscribed(await read(p, ref))) return { message: 'paid' };
        }
      }
      const meta = { gershon_product: p, gershon_person: ref };
      const [price, customer] = [await priceFor(p), await customerFor(raw)];
      // The key repeats for two clicks at the same moment, so both get the same page and nobody can pay twice.
      const s = await stripe('POST', 'checkout/sessions', {
        mode: 'subscription', customer, client_reference_id: `${p}:${ref}`.slice(0, 200), line_items: [{ price, quantity: 1 }],
        metadata: meta, subscription_data: { metadata: meta }, success_url: payUrl('done'), cancel_url: payUrl(token)
      }, `pay:${token}:${raw.checkout_session_id || 'first'}`);
      await db.save(p, ref, { checkout_session_id: s.id });
      return { url: s.url };
    },

    // A message from Stripe. Throws only when Stripe should send it again.
    async webhook(body, signature, now = Date.now()) {
      if (config.mode === 'off') throw new BillingError('Payments are not switched on.', 503);
      if (!await verifySignature(body, signature, config.webhookSecret, now)) throw new BillingError('Invalid signature', 400);
      let e; try { e = JSON.parse(body); } catch { throw new BillingError('Invalid message', 400); }
      if (!e?.id || !EVENTS.has(e.type)) return 'ignored';
      if (e.livemode !== config.live) return 'other mode';
      if (await db.seen(e.id)) return 'repeated';
      const o = e.data?.object || {};
      const sub = o.object === 'subscription' ? o.id : idOf(o.subscription);
      const outcome = sub ? await applySubscription(sub) : 'no subscription';
      await db.remember(e.id, e.type, outcome);
      return outcome;
    }
  };
}
