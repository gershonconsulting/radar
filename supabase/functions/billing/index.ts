// billing (v1, 2026-12-29) - paid users on Radar and Campaign ($200 a month per user, per platform).
// Rules: ../_shared/billing.js. Deploy with verify_jwt OFF: this file checks who is calling.
//   POST /billing/webhook   Stripe only, checked by its signature (STRIPE_WEBHOOK_SECRET).
//   POST /billing           Radar's own server only (x-radar-server). radar.gershon.ai/api/admin-billing decides who is an admin.
// Secrets (Supabase > Edge Functions > Secrets, never in code): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
// and BILLING_LIVE=on, without which a live key is refused.
import { billing, BillingError, readConfig, stripeClient } from '../_shared/billing.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAY = 'https://radar.gershon.ai/pay?k=';
const enc = encodeURIComponent;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function rest(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    method: init.method || 'GET',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.prefer ? { Prefer: init.prefer } : {}) },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
  });
  const text = await r.text();
  if (!r.ok) throw new Error('database ' + r.status);
  return text ? JSON.parse(text) : null;
}
const first = (rows: any) => (rows && rows[0]) || null;
const db = {
  people: () => rest('rpc/billing_people', { method: 'POST', body: {} }),
  rows: () => rest('billing_users?select=*&limit=1000'),
  row: async (p: string, ref: string) => first(await rest(`billing_users?product=eq.${enc(p)}&person_ref=eq.${enc(ref)}&select=*`)),
  rowByToken: async (t: string) => first(await rest(`billing_users?pay_token=eq.${enc(t)}&select=*`)),
  save: (product: string, person_ref: string, patch: Record<string, unknown>) => rest('billing_users?on_conflict=product,person_ref', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { product, person_ref, ...patch, updated_at: new Date().toISOString() }
  }),
  payer: async (live: boolean, email: string) => first(await rest(`billing_payers?livemode=eq.${live}&email=eq.${enc(email)}&select=customer_id`))?.customer_id || null,
  addPayer: async (livemode: boolean, email: string, customer_id: string) => {
    await rest('billing_payers?on_conflict=livemode,email', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: { livemode, email, customer_id } });
    return db.payer(livemode, email);
  },
  seen: async (id: string) => !!first(await rest(`billing_events?id=eq.${enc(id)}&select=id`)),
  remember: (id: string, type: string, outcome: string) => rest('billing_events?on_conflict=id', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: { id, type, outcome } }),
  audit: (entry: unknown) => rest('billing_audit', { method: 'POST', prefer: 'return=minimal', body: entry })
};

async function serverSecretOk(provided: string | null): Promise<boolean> {
  if (!provided || provided.length < 32) return false;
  try { return (await rest('rpc/radar_server_secret_ok', { method: 'POST', body: { p: provided } })) === true; } catch { return false; }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405);
  const config = readConfig({ key: Deno.env.get('STRIPE_SECRET_KEY'), webhookSecret: Deno.env.get('STRIPE_WEBHOOK_SECRET'), live: Deno.env.get('BILLING_LIVE') });
  const b = billing({ db, stripe: stripeClient(config.key), config, payUrl: (k: string) => PAY + k });
  try {
    if (new URL(req.url).pathname.endsWith('/webhook'))
      return json({ received: true, outcome: await b.webhook(await req.text(), req.headers.get('stripe-signature')) });
    if (!(await serverSecretOk(req.headers.get('x-radar-server')))) return json({ ok: false, error: 'unauthenticated' }, 401);
    const q = await req.json().catch(() => ({}));
    const actions: Record<string, () => Promise<unknown>> = {
      list: () => b.list(), mine: () => b.mine(q.product, q.person_ref, q.admin === true),
      'set-paid': () => b.setPaid(q), 'set-free': () => b.setFree(q), 'set-company': () => b.setCompany(q), 'create-prices': () => b.createPrices(q),
      offer: () => b.offer(q.token), pay: () => b.pay(q.token)
    };
    if (!Object.hasOwn(actions, q.action)) return json({ ok: false, error: 'unknown action' }, 400);
    return json({ ok: true, ...(await actions[q.action]() as object) });
  } catch (e) {
    if (e instanceof BillingError) {
      if ((e as any).stripe) console.error('stripe', JSON.stringify((e as any).stripe));
      return json({ ok: false, error: e.message }, (e as any).status);
    }
    console.error('billing failed', e instanceof Error ? e.message : 'error');
    return json({ ok: false, error: 'This could not be completed. Try again in a minute.' }, 500);
  }
});
