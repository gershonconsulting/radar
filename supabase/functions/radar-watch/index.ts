// radar-watch - Radar Supabase edge function (project pkzeeqehwmtnqxdpdesl), verify_jwt OFF, two kinds of caller:
//   the Chrome extension (1.21.0+): POST { event: "extState", owner, linkedin, since, version } with this account's own key in
//     x-radar-ext. Saves a sign of life and whether LinkedIn is signed in (in / out / unknown). Never a cookie.
//   the database timer: POST { secret, dry? }. Vault secret li_health_cron_secret, the one li-health already uses.
import postgres from 'npm:postgres@3.4.5';
import { extCaller } from '../_shared/ext-token.ts';
import { sendResend } from '../_shared/resend.ts';
import { GATE_SQL, runWatch, WATCH_SQL } from './watch.ts';

const BRIDGE_URL = 'https://zywlzopoxhkbblembkja.supabase.co/functions/v1/gate-bridge';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS', 'Access-Control-Allow-Headers': 'content-type,x-radar-ext' };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
let db: any = null;
const sql = () => db ??= postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
const rows = async (text: string, params: unknown[] = []) => Array.from(await sql().unsafe(text, params)).map((r: any) => {
  const o: Record<string, any> = { ...r };
  for (const k in o) if (o[k] instanceof Date) o[k] = o[k].toISOString();
  return o;
});
const vault = async (name: string): Promise<string> => (await rows('select decrypted_secret as v from vault.decrypted_secrets where name=$1 limit 1', [name]))[0]?.v ?? '';
function same(a: string, b: string) { if (!a || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

const gate = async (text: string, params: unknown[] = []) => {
  const q = Object.entries(GATE_SQL).find(([, v]) => v === text)?.[0];
  if (!q) throw new Error('gate query not allowed');
  const r = await fetch(BRIDGE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000), body: JSON.stringify({ token: await vault('li_health_bridge_token'), q, params }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`HTTP ${r.status} ${j.error || ''}`.trim());
  return j.rows;
};
const send = async (payload: Record<string, unknown>, key: string) => {
  const k = Deno.env.get('RESEND_API_KEY') || (await rows("select value from config where key='resend_api_key' and value <> '' order by (owner_key='xTVW0K1qKi') desc limit 1"))[0]?.value;
  if (!k) return { ok: false, error: 'no Resend key' };
  const r = await sendResend(k, payload, { idempotencyKey: key, label: 'radar-watch' });
  return { ok: r.ok, id: r.id, error: r.error };
};

/** What the extension may say, and nothing else. */
export function cleanState(p: Record<string, unknown>, nowMs: number) {
  const since = Date.parse(String(p.since ?? ''));
  return {
    seen_at: new Date(nowMs).toISOString(),
    linkedin: p.linkedin === 'in' || p.linkedin === 'out' ? p.linkedin : 'unknown',
    since: new Date(Number.isFinite(since) && since <= nowMs ? since : nowMs).toISOString(),
    version: String(p.version ?? '').replace(/[^0-9.]/g, '').slice(0, 12),
  };
}
export async function handle(req: Request, save = (owner: string, v: string) => rows(WATCH_SQL.configSet, [owner, 'ext_state', v])) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let p: Record<string, unknown> = {};
  try { p = await req.json() ?? {}; } catch { return json({ error: 'bad JSON' }, 400); }
  try {
    if (p.event === 'extState') {
      const owner = String(p.owner ?? '');
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(owner) || await extCaller(owner, req.headers.get('x-radar-ext') ?? '') !== 'token') return json({ ok: false, error: 'unauthenticated' }, 401);
      await save(owner, JSON.stringify(cleanState(p, Date.now())));
      return json({ ok: true });
    }
    if (!same(String(p.secret ?? ''), await vault('li_health_cron_secret'))) return json({ error: 'forbidden' }, 403);
    return json(await runWatch({ now: () => Date.now(), dry: p.dry === true, radar: rows, gate, send }));
  } catch (e) { console.error('[radar-watch]', (e as Error).message); return json({ error: 'failed' }, 500); }
}
Deno.serve((req) => handle(req));
