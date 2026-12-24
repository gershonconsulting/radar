// functions/api/bridge-health.js (2026-12-24, app v1.32.0) - per-bridge verdicts for the signed-in account only.
import { json } from '../_lib/owner.js';
import { accountFromSession, callFunction } from '../_lib/server-hub.js';
export async function onRequestGet({ request, env }) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return json({ success: false, error: 'not configured' }, 500);
  const account = await accountFromSession(request, env);
  if (!account) return json({ success: false, error: 'not signed in' }, 401);
  try {
    const r = await callFunction(env, 'bridge-health', { query: { owner: account.owner } });
    return new Response(await r.text(), { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch (e) { return json({ success: false, error: 'unavailable' }, 502); }
}
