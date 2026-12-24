// functions/api/hub/[[path]].js  (rewritten 2026-12-24, app v1.32.0)
// The web app's only door to the Radar hub. Every request needs a valid LinkedIn session cookie; the
// account and the role come from that session, never from the query or the body.
//   GET  /api/hub?callback=_cb[&action=…]  -> same JSONP answer as the Supabase hub, for the session's account
//   POST /api/hub { action, … }            -> same JSON answer, if the role allows the write
// Before: GET fell back to one default account without a session and returned stored API keys unmasked,
// and the browser called Supabase directly with a shared secret written in the page.
import { json } from '../../_lib/owner.js';
import { accountFromSession, callFunction } from '../../_lib/server-hub.js';
import { canHubWrite } from '../../_lib/team.js';

export const GET_ACTIONS = new Set(['', 'getSources', 'getBridges', 'getConfig', 'keyStatus', 'getBotdogCampaigns', 'botdogStatus', 'resolvePending', 'salesnavPending', 'salesnavBridgesPending']);
// Never from a browser, whatever the role: actions across accounts, and the extension's own bulk ingest.
export const BLOCKED_POST = new Set(['pushTargetsAll', 'inviteUser']);
const FORWARD_QUERY = ['cap'];

export function safeCallback(v) { return /^[A-Za-z_$][\w$]{0,40}$/.test(String(v || '')) ? String(v) : '_cb'; }
const jsonp = (cb, o, status) => new Response(`${cb}(${JSON.stringify(o)})`, { status, headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const pass = async r => new Response(await r.text(), { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export async function onRequest({ request, env }) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return json({ ok: false, error: 'not configured' }, 500);
  const url = new URL(request.url);
  const isGet = request.method === 'GET';
  if (!isGet && request.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405);
  const cb = safeCallback(url.searchParams.get('callback'));
  const fail = (error, status) => isGet ? jsonp(cb, { success: false, ok: false, error }, status) : json({ ok: false, saved: false, error }, status);

  const account = await accountFromSession(request, env);
  if (!account) return fail('not signed in', 401);

  try {
    if (isGet) {
      const action = url.searchParams.get('action') || '';
      if (!GET_ACTIONS.has(action)) return fail('unknown action', 400);
      const query = { callback: cb, action: action || undefined, owner: account.owner };
      for (const k of FORWARD_QUERY) if (url.searchParams.has(k)) query[k] = url.searchParams.get(k);
      return pass(await callFunction(env, 'hub', { query }));
    }
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return fail('cross-site request refused', 403);
    let p; try { p = JSON.parse(await request.text()); } catch (e) { return fail('bad JSON body', 400); }
    if (!p || typeof p !== 'object' || Array.isArray(p)) return fail('bad JSON body', 400);
    if (BLOCKED_POST.has(p.action) || Array.isArray(p.leads)) return fail('not allowed here', 403);
    if (!canHubWrite(account.role, p)) return fail('not allowed for ' + account.role, 403);
    // Whatever the page sends for these is ignored. Resend is one shared Gershon key kept on the server for every
    // account's reports; Pappers was removed (2026-12-24).
    const { secret, owner, resend_api_key, pappers_api_key, ...rest } = p;
    return pass(await callFunction(env, 'hub', { method: 'POST', body: { ...rest, owner: account.owner } }));
  } catch (e) {
    console.error('hub proxy', String((e && e.message) || e));
    return fail('Radar is not reachable right now, try again in a minute', 502);
  }
}
