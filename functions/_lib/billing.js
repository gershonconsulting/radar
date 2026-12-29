// functions/_lib/billing.js (2026-12-29, app v1.35.0) - who may change a plan, and the call to the billing function.
import { verify } from './session.js';
import { parseCookies, sb } from './owner.js';
import { callFunction } from './server-hub.js';
import { CLIENT_NAMES } from './admin-campaigns.js';

const enc = encodeURIComponent;

// Stricter than the other admin pages, because this one moves money: only an active account marked admin in the
// database NOW, bound to this LinkedIn identity. The cookie's own admin stamp, an email address and someone else's
// account opened as a team member are never enough. Fails closed.
export async function billingAdmin(request, env) {
  if (!env.SESSION_SECRET || !env.SUPABASE_SERVICE_KEY) return { status: 500 };
  const session = await verify(parseCookies(request.headers.get('Cookie')).radar_session, env.SESSION_SECRET);
  if (!session || !session.sub) return { status: 401 };
  if (session.role) return { status: 403 };
  try {
    const u = await sb(env, `users?linkedin_sub=eq.${enc(session.sub)}&is_admin=eq.true&status=eq.active&select=owner_key,display_name&limit=1`);
    return u && u[0] ? { status: 200, actor: u[0].display_name || u[0].owner_key } : { status: 403 };
  } catch (e) { return { status: 503 }; }
}

export async function billing(env, body) {
  const r = await callFunction(env, 'billing', { method: 'POST', body });
  const data = await r.json().catch(() => null);
  return { status: r.status, data: data || { ok: false, error: 'Payments are not installed yet.' } };
}

// The company of each line: typed by the administrator, else the Campaign workspace, else Radar's own list of
// client names, else the name in brackets after the person's name.
export function companyOf(x) {
  if (x.company_set) return x.company_set;
  if (x.company) return x.company;
  if (x.product === 'radar' && Object.hasOwn(CLIENT_NAMES, x.account || '')) return CLIENT_NAMES[x.account];
  const m = String(x.name || '').match(/\(([^()]+)\)\s*$/);
  return m ? m[1].trim() : '';
}
