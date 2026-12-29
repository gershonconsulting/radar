// functions/api/admin-billing.js (2026-12-29, app v1.35.0) - the "Plans and payments" admin page.
// GET  -> { ok, mode: off|test|live, why, amount, prices_ready, people: [...], gone: [...] }
// POST -> { action: 'set-paid' { product, person_ref, payer_name, payer_email } | 'set-free' | 'set-company' | 'create-prices' }
// Admins only, checked again on every request (functions/_lib/billing.js). Nothing is ever sent to a client from here.
import { json } from '../_lib/owner.js';
import { billing, billingAdmin, companyOf } from '../_lib/billing.js';

const ACTIONS = new Set(['set-paid', 'set-free', 'set-company', 'create-prices']);

export async function onRequest({ request, env }) {
  if (!['GET', 'POST'].includes(request.method)) return json({ ok: false, error: 'method not allowed' }, 405);
  const who = await billingAdmin(request, env);
  if (who.status !== 200) return json({ ok: false, error: who.status === 401 ? 'unauthenticated' : who.status === 403 ? 'forbidden' : 'unavailable' }, who.status);
  try {
    if (request.method === 'GET') {
      const { status, data } = await billing(env, { action: 'list' });
      for (const k of ['people', 'gone']) if (Array.isArray(data[k])) data[k] = data[k].map(x => ({ ...x, company: companyOf(x) }));
      return json(data, status);
    }
    // Another website cannot press these buttons for a signed-in admin.
    if (request.headers.get('Origin') !== new URL(request.url).origin || !/^application\/json\b/i.test(request.headers.get('Content-Type') || ''))
      return json({ ok: false, error: 'forbidden' }, 403);
    const b = await request.json().catch(() => null);
    if (!b || !ACTIONS.has(b.action)) return json({ ok: false, error: 'unknown action' }, 400);
    const { status, data } = await billing(env, {
      action: b.action, actor: who.actor, product: String(b.product || ''), person_ref: String(b.person_ref || ''),
      payer_name: b.payer_name, payer_email: b.payer_email, company: b.company
    });
    return json(data, status);
  } catch (e) { return json({ ok: false, error: 'This could not be completed. Try again in a minute.' }, 500); }
}
