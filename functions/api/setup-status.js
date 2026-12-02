// functions/api/setup-status.js (2026-12-02, app v1.29.0)
// The signed-in account's onboarding checklist (6 items) + the state of each onboarding link, for the
// Onboarding page checklist and the Settings green checks (app/setup-checks.js). Owner from the session only.
// Logic: supabase/functions/_shared/onboarding-checklist.js (shared with the weekly onboarding-report email).
//
// GET /api/setup-status -> { success, checklist: { items, done, total, complete }, icp, prospects_list, bridges_list, bridge_invites, fresh_days }
import { json, sb, ownerFromSession } from '../_lib/owner.js';
import { loadOnboardingData, buildChecklist, FRESH_DAYS } from '../../supabase/functions/_shared/onboarding-checklist.js';

export async function onRequest({ request, env }) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return json({ success: false, error: 'not configured' }, 500);
  if (request.method !== 'GET') return json({ success: false, error: 'method not allowed' }, 405);
  const owner = await ownerFromSession(request, env);
  if (!owner || owner.denied) return json({ success: false, error: 'not signed in' }, 401);
  try {
    const data = await loadOnboardingData(path => sb(env, path), owner);
    const cl = buildChecklist(data);
    return json({
      success: true, fresh_days: FRESH_DAYS,
      checklist: { items: cl.items, done: cl.done, total: cl.total, complete: cl.complete },
      icp: cl.links.icp, prospects_list: cl.links.prospects_list, bridges_list: cl.links.bridges_list,
      bridge_invites: cl.bridge_invites
    });
  } catch (e) {
    return json({ success: false, error: String(e && e.message || e) }, 500);
  }
}
