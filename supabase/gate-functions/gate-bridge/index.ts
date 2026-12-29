// gate-bridge — edge function in the LinkedIn Access Gate project (zywlzopoxhkbblembkja, "Cookie").
// Lets Radar's li-health function read the gate and pause an account WITHOUT the gate database
// password: this function uses the gate project's own injected SUPABASE_DB_URL.
// Auth: body.token must equal Vault secret 'li_health_bridge_token' (same value as Radar's Vault
// secret of the same name). Only the named queries below can run. verify_jwt OFF.
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });

export const QUERIES: Record<string, string> = {
  gateAccounts39: `select account_key, label, status, daily_cap, weekly_cap from li_gate_accounts where account_key not like '%-template' order by account_key;`,
  gateVolume39: `select account_key, max(ts) as last_action, count(*) filter (where ts > now()-interval '24 hours') as v24, count(*) filter (where decision='deny' and ts > now()-interval '24 hours') as denies_24 from li_gate_ledger group by 1;`,
  pause: `update li_gate_accounts set status='paused', notes = coalesce(notes,'') || $2, updated_at = now() where account_key=$1 and status not in ('paused','restricted') returning account_key;`,
  reopen: `update li_gate_accounts set status='open', daily_cap = case when coalesce(daily_cap,0)=0 then 45 else least(daily_cap,80) end, weekly_cap = case when coalesce(weekly_cap,0)=0 then 225 else least(weekly_cap,400) end, hourly_cap = case when coalesce(hourly_cap,0)=0 then 13 else least(hourly_cap,20) end, notes = coalesce(notes,'') || $2, updated_at = now() where account_key=$1 and status='paused' and updated_at < now()-interval '48 hours' and coalesce(notes,'') !~* 'do not reopen' returning account_key;`,
  gateAccounts11: `select account_key, label, status, restricted_until, daily_cap, weekly_cap, hourly_cap, notes, updated_at from li_gate_accounts order by account_key;`,
  gateVolume11: `select account_key, count(*) filter (where ts > now()-interval '24 hours') as v24, count(*) filter (where ts > now()-interval '7 days') as v7d, count(*) filter (where decision='deny' and ts > now()-interval '7 days') as denies_7d, max(ts) as last_action, count(*) as total_rows from li_gate_ledger group by account_key order by account_key;`,
  denyReasons: `select account_key, reason, count(*) as n, min(ts), max(ts) from li_gate_ledger where ts > now()-interval '7 days' and decision='deny' group by 1,2 order by 1,3 desc;`,
};

let cached: { v: string; at: number } | null = null;
async function expected(): Promise<string | null> {
  if (cached && Date.now() - cached.at < 300000) return cached.v;
  const r = await sql`select decrypted_secret from vault.decrypted_secrets where name='li_health_bridge_token' limit 1`;
  const v = r[0]?.decrypted_secret ?? null;
  if (v) cached = { v, at: Date.now() };
  return v;
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let b: any = {}; try { b = await req.json(); } catch { /* empty */ }
  const exp = await expected();
  if (!exp || !same(String(b.token ?? ''), exp)) return json({ error: 'forbidden' }, 403);
  const text = QUERIES[String(b.q ?? '')];
  if (!text) return json({ error: 'unknown query' }, 400);
  const params = Array.isArray(b.params) ? b.params.slice(0, 2).map(String) : [];
  try {
    const rows = Array.from(await sql.unsafe(text, params)).map((r: any) => { const o: any = { ...r }; for (const k in o) if (o[k] instanceof Date) o[k] = o[k].toISOString(); return o; });
    return json({ rows });
  } catch (e) { return json({ error: (e as Error).message }, 500); }
});
