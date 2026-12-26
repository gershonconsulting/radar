// radar-gate v4 — Radar's per-action permission check against the shared LinkedIn gate.
// v4 (2026-12-26): a paused or restricted account is always refused, even while the bypass switch below is on.
// v3 (2026-12-24): source now in this repo; extension 1.20 sends its account's own key (x-radar-ext, _shared/ext-token.ts).
//   Older extensions keep their shared value (only its fingerprint is kept, in hub/keys.ts) until the account is switched over.
// v2: BYPASS SWITCH. config(owner xTVW0K1qKi, key gate_enforce). Anything other than 'true' => the
// gate VOLUMES are not enforced: every call of an open account returns allow:true (reason gate_bypassed). The gate is still
// called (non-dry) so volume telemetry keeps flowing, but its verdict is ignored.
// To re-impose limits: update config set value='true' where key='gate_enforce'. No redeploy needed.
import { extCaller } from '../_shared/ext-token.ts';
import { extValueOk } from '../hub/keys.ts';
import { gateAccount, isPaused, PAUSE_RECHECK_HOURS } from '../_shared/gate-status.ts';
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SOLO_OWNER = 'xTVW0K1qKi';
const GATE_CHECK = 'https://zywlzopoxhkbblembkja.supabase.co/functions/v1/linkedin-gate/check';
const ACTIONS = new Set(['salesnav_search_page', 'bridge_discovery', 'profile_view']);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-radar-ext' };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function gateEnforced(): Promise<boolean> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/config?owner_key=eq.${SOLO_OWNER}&key=eq.gate_enforce&select=value`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
    const rows: any[] = await r.json();
    return !!rows?.[0] && String(rows[0].value).trim().toLowerCase() === 'true';
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ allow: false, reason: 'method_not_allowed' }, 405);
  let p: any = {};
  try { p = JSON.parse(await req.text()); } catch { return json({ allow: false, reason: 'bad_json' }, 400); }
  const owner = (p.owner && String(p.owner)) || SOLO_OWNER;
  const caller = await extCaller(owner, req.headers.get('x-radar-ext'));
  if (caller === 'refused' || (caller === 'legacy' && !(await extValueOk(p.secret)))) return json({ allow: false, reason: 'unauthenticated' }, 401);
  const account = gateAccount(owner);
  const action = ACTIONS.has(String(p.gate_action)) ? String(p.gate_action) : 'salesnav_search_page';
  const units = Math.min(Math.max(parseInt(String(p.units ?? 1), 10) || 1, 1), 50);
  const dryRun = p.dry_run === true;
  const enforce = await gateEnforced();

  if (!dryRun) {
    try {
      await fetch(`${SB_URL}/rest/v1/gate_clients?on_conflict=owner_key`, {
        method: 'POST',
        headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ owner_key: owner, ext_version: String(p.ext_version || ''), seen_at: new Date().toISOString() }]),
      });
    } catch (_) { /* never block on bookkeeping */ }
  }

  let d: any = null;
  try {
    const r = await fetch(GATE_CHECK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app: 'radar', account, action, units, dry_run: dryRun }),
    });
    d = await r.json();
  } catch (e) {
    if (enforce) return json({ allow: false, reason: 'gate_unreachable', retry_after_seconds: 900, account, action, units, detail: String(e).slice(0, 120) });
  }

  if (isPaused(d)) {
    return json({ allow: false, reason: d.account_status === 'paused' ? 'account_paused' : 'account_restricted',
      retry_after_seconds: Math.max(Number(d.retry_after_seconds) || 0, PAUSE_RECHECK_HOURS * 3600), next_earliest_in_seconds: null,
      allowance: 0, account, action, units, dry_run: dryRun, account_status: d.account_status ?? null, enforced: enforce });
  }
  if (!enforce) {
    return json({ allow: true, reason: 'gate_bypassed', retry_after_seconds: null, next_earliest_in_seconds: null,
      allowance: d?.allowance ?? null, gate_would_allow: d ? !!d.allow : null, gate_reason: d?.reason ?? null,
      account, action, units, dry_run: dryRun, account_status: d?.account_status ?? null, enforced: false });
  }
  return json({
    allow: !!d.allow, reason: d.reason ?? null,
    retry_after_seconds: d.retry_after_seconds ?? null, next_earliest_in_seconds: d.next_earliest_in_seconds ?? null,
    allowance: d.allowance ?? null, account, action, units, dry_run: dryRun, account_status: d.account_status ?? null, enforced: true,
  });
});
