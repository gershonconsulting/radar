// functions/api/bridge-stats.js (2026-12-11, app v1.31.0)
// Level-1 bridges at work + bridge invitations and their acceptance rate (Collections + Invitations pages).
// GET /api/bridge-stats        -> { ok, account: { owner_key, bridges, invites } }   (owner from the session only)
// GET /api/bridge-stats?all=1  -> also { accounts: [...], totals }  - admins only (same rule as /api/admin-campaigns)
// Read-only. Logic: functions/_lib/bridge-stats.js. The Supabase service key stays server-side.
import { verify } from '../_lib/session.js';
import { json, sb, parseCookies, ownerFromSession } from '../_lib/owner.js';
import { accountStats, totals, INVITES_SINCE } from '../_lib/bridge-stats.js';
import { isTestAccount } from '../../supabase/functions/_shared/test-accounts.js';

const enc = encodeURIComponent;
const PAGE = 1000;
// Only the sync_log rows that carry an invite event (about 1 in 4) - the log text is large.
const LOG_FILTER = `action=eq.sync_log&at=gte.${enc(INVITES_SINCE)}&${enc('detail->>log')}=like.${enc('*"invite:*')}`;

async function pages(env, path) {
  const out = [];
  for (let off = 0; off < 50000; off += PAGE) {
    const rows = await sb(env, `${path}&limit=${PAGE}&offset=${off}`);
    out.push(...(rows || []));
    if (!rows || rows.length < PAGE) break;
  }
  return out;
}

async function isAdmin(env, request) {
  const session = await verify(parseCookies(request.headers.get('Cookie')).radar_session, env.SESSION_SECRET);
  if (!session) return false;
  const admins = (env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  if (session.adm || admins.includes(String(session.email || '').toLowerCase())) return true;
  const f = [];
  if (session.owner_key && !session.role) f.push(`owner_key.eq.${session.owner_key}`);
  if (session.sub) f.push(`linkedin_sub.eq.${session.sub}`);
  if (session.email) f.push(`email.eq.${String(session.email).toLowerCase()}`);
  if (!f.length) return false;
  try {
    const u = await sb(env, `users?or=(${enc(f.join(','))})&select=is_admin,status&limit=1`);
    return !!(u && u[0] && u[0].is_admin && u[0].status !== 'suspended');
  } catch (e) { return false; }
}

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') return json({ ok: false, error: 'method not allowed' }, 405);
  if (!env.SUPABASE_SERVICE_KEY || !env.SESSION_SECRET) return json({ ok: false, error: 'not configured' }, 500);
  const owner = await ownerFromSession(request, env);
  if (!owner || owner.denied) return json({ ok: false, error: 'not signed in' }, 401);
  const wantAll = new URL(request.url).searchParams.get('all') === '1';
  const now = Date.now();
  try {
    if (!wantAll) {
      const o = enc(owner);
      const [bridges, logRows, config] = await Promise.all([
        pages(env, `bridges?owner_key=eq.${o}&select=active,connection,last_yield_at&order=id.asc`),
        pages(env, `activity_log?owner_key=eq.${o}&${LOG_FILTER}&select=at,detail&order=at.asc`),
        sb(env, `config?owner_key=eq.${o}&key=eq.bridge_invites&select=key,value`)
      ]);
      return json({ ok: true, generated_at: new Date(now).toISOString(), account: { owner_key: owner, ...accountStats({ bridges, logRows, config }, now) } });
    }
    if (!(await isAdmin(env, request))) return json({ ok: false, error: 'forbidden' }, 403);
    const [users, bridges, logRows, config] = await Promise.all([
      sb(env, 'users?select=owner_key,display_name,email'),
      pages(env, 'bridges?select=owner_key,active,connection,last_yield_at&order=id.asc'),
      pages(env, `activity_log?${LOG_FILTER}&select=owner_key,at,detail&order=at.asc`),
      sb(env, 'config?key=eq.bridge_invites&select=owner_key,key,value')
    ]);
    const by = (rows) => rows.reduce((m, r) => ((m[r.owner_key] = m[r.owner_key] || []).push(r), m), {});
    const B = by(bridges), L = by(logRows), C = by(config || []);
    const names = {}; (users || []).forEach(u => { names[u.owner_key] = u; });
    const keys = Array.from(new Set([...Object.keys(B), ...Object.keys(L)]))
      .filter(k => !isTestAccount(k, names[k] && names[k].display_name, names[k] && names[k].email));
    const accounts = keys.map(k => {
      const s = accountStats({ bridges: B[k] || [], logRows: L[k] || [], config: C[k] || [] }, now);
      delete s.invites.recent;
      return { owner_key: k, name: (names[k] && names[k].display_name) || k, ...s };
    }).sort((a, b) => (b.invites.invited - a.invites.invited) || (b.bridges.first_degree - a.bridges.first_degree));
    const mine = accounts.find(a => a.owner_key === owner);
    const own = accountStats({ bridges: B[owner] || [], logRows: L[owner] || [], config: C[owner] || [] }, now);
    return json({ ok: true, generated_at: new Date(now).toISOString(), account: { owner_key: owner, ...own }, accounts, totals: totals(accounts), has_own_row: !!mine });
  } catch (e) {
    return json({ ok: false, error: String(e && e.message || e) }, 500);
  }
}
