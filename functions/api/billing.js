// functions/api/billing.js (2026-12-29, app v1.35.0) - GET: the signed-in person's own plan, for the Billing page.
// Free, or paid with the next date. If anything is unavailable the page says Free: a plan never blocks Radar.
import { json, parseCookies, sb } from '../_lib/owner.js';
import { verify } from '../_lib/session.js';
import { accountFromSession } from '../_lib/server-hub.js';
import { TEAM_KEY, parseTeam, findMember } from '../_lib/team.js';
import { billing, billingAdmin } from '../_lib/billing.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') return json({ ok: false, error: 'method not allowed' }, 405);
  const acct = await accountFromSession(request, env);
  if (!acct) return json({ ok: false, error: 'unauthenticated' }, 401);
  try {
    let ref = acct.owner;
    if (acct.role !== 'owner') {
      const session = await verify(parseCookies(request.headers.get('Cookie')).radar_session, env.SESSION_SECRET);
      const rows = await sb(env, `config?owner_key=eq.${encodeURIComponent(acct.owner)}&key=eq.${TEAM_KEY}&select=value&limit=1`);
      ref += ':' + findMember(parseTeam(rows && rows[0] && rows[0].value), session).id;
    }
    const admin = (await billingAdmin(request, env)).status === 200;
    const { status, data } = await billing(env, { action: 'mine', product: 'radar', person_ref: ref, admin });
    if (status === 200 && data.ok) return json({ ...data, admin });
    return json({ ok: true, plan: 'free', admin });
  } catch (e) { return json({ ok: true, plan: 'free' }); }
}
