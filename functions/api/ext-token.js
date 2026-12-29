// functions/api/ext-token.js (2026-12-24, app v1.34.0) - the signed-in account's own key for its Chrome extension (1.20+).
// Account holder only: a team member's Chrome must not collect for this account.
import { json, sb } from '../_lib/owner.js';
import { accountFromSession } from '../_lib/server-hub.js';
export async function onRequestGet({ request, env }) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return json({ ok: false, error: 'not configured' }, 500);
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin') return json({ ok: false, error: 'cross-site request refused' }, 403);
  const account = await accountFromSession(request, env);
  if (!account) return json({ ok: false, error: 'not signed in' }, 401);
  if (account.role !== 'owner') return json({ ok: false, error: 'account holder only' }, 403);
  try {
    const token = await sb(env, 'rpc/radar_ext_token', { method: 'POST', body: JSON.stringify({ o: account.owner }) });
    if (typeof token !== 'string' || token.length !== 64) throw new Error('no token');
    return json({ ok: true, owner: account.owner, token });
  } catch (e) { console.error('ext-token', String((e && e.message) || e)); return json({ ok: false, error: 'unavailable' }, 502); }
}
