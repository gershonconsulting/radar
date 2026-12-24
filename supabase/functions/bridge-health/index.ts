// Radar — bridge health (v2, 2026-12-24). Read-only companion to `hub`: the public.bridge_health view for ONE
// account: per-bridge yield, run counts, last productive date and a verdict, plus a per-source rollup.
// v2: called only by the web app's server (/api/bridge-health) with the x-radar-server secret. v1 answered
// anyone, and fell back to a default account when no owner was given.
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Server secret (2026-12-24): lives only in Supabase Vault (radar_server_secret) and is checked in the database.
// It replaces the shared value that used to be written here and in the browser. Fails closed.
async function serverSecretOk(provided: unknown): Promise<boolean> {
  const p = String(provided ?? '');
  if (p.length < 32) return false;
  try {
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/radar_server_secret_ok`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p }) });
    return r.ok && (await r.json()) === true;
  } catch { return false; }
}
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function sb(path: string) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
  const text = await r.text();
  if (!r.ok) throw new Error(`supabase ${r.status}: ${text.slice(0, 180)}`);
  return text ? JSON.parse(text) : null;
}
Deno.serve(async (req) => {
  if (req.method !== 'GET') return json({ success: false, error: 'method not allowed' }, 405);
  if (!(await serverSecretOk(req.headers.get('x-radar-server')))) return json({ success: false, error: 'unauthenticated' }, 401);
  const own = String(new URL(req.url).searchParams.get('owner') || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(own)) return json({ success: false, error: 'owner required' }, 400);
  try {
    const rows = await sb(`bridge_health?owner_key=eq.${encodeURIComponent(own)}&order=targets.desc&limit=5000`);
    const bridges = (rows || []).map((b: any) => ({
      id: b.id, source: b.source, name: b.name, urn: b.urn, active: b.active, connection: b.connection, verdict: b.verdict,
      health_reason: b.health_reason, targets: b.targets || 0, scrape_runs: b.scrape_runs || 0, empty_runs: b.empty_runs || 0,
      last_scraped_at: b.last_scraped_at, last_yield_at: b.last_yield_at, last_collected: b.last_collected, added_date: b.added_date,
    }));
    const bySource = new Map<string, any>();
    for (const b of bridges) {
      const k = b.source || '(none)';
      const s = bySource.get(k) || { source: k, bridges: 0, productive: 0, dead: 0, targets: 0 };
      s.bridges++; s.targets += b.targets;
      if (b.verdict === 'productive') s.productive++;
      if (b.verdict === 'filter_ignored' || b.verdict === 'invalid_urn' || b.verdict === 'not_first_degree') s.dead++;
      bySource.set(k, s);
    }
    const counts: Record<string, number> = {};
    for (const b of bridges) counts[b.verdict] = (counts[b.verdict] || 0) + 1;
    return json({ success: true, bridges, sources: Array.from(bySource.values()).sort((a, b) => b.targets - a.targets), counts, total: bridges.length });
  } catch (e) { console.error('bridge-health', String((e as Error).message || e)); return json({ success: false, error: 'unavailable' }, 500); }
});
