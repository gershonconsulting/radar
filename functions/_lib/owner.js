// functions/_lib/owner.js (2026-12-02, app v1.29.0)
// Resolves the Radar account (owner_key) for a request from the verified LinkedIn session cookie
// ONLY - never from the request body or query. Same rules as functions/api/botdog-setting.js:
// team members (v1.27.0) land on the account they were invited to; only Owner / Full may write.
import { verify } from './session.js';
import { TEAM_KEY, parseTeam, findMember, canEditSettings } from './team.js';

export const SUPABASE_URL = 'https://pkzeeqehwmtnqxdpdesl.supabase.co';
const enc = encodeURIComponent;

export const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach(p => { const [k, ...r] = p.trim().split('='); if (k) out[k.trim()] = r.join('=').trim(); });
  return out;
}

export async function sb(env, path, init = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json', ...(init.headers || {}) }
  });
  if (!r.ok) throw new Error('supabase ' + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// Returns the owner_key string, { denied: true } when a member's role may not write, or null.
export async function ownerFromSession(request, env, { write = false } = {}) {
  const session = await verify(parseCookies(request.headers.get('Cookie')).radar_session, env.SESSION_SECRET);
  if (!session || !session.sub) return null;
  if (session.role) {
    if (!session.owner_key) return null;
    const rows = await sb(env, `config?owner_key=eq.${enc(session.owner_key)}&key=eq.${TEAM_KEY}&select=value&limit=1`).catch(() => null);
    const m = findMember(parseTeam(rows && rows[0] && rows[0].value), session);
    if (!m) return null;
    if (write && !canEditSettings(m.role)) return { denied: true };
    return session.owner_key;
  }
  const filter = session.owner_key ? `owner_key=eq.${enc(session.owner_key)}` : `linkedin_sub=eq.${enc(session.sub)}`;
  try {
    const u = await sb(env, `users?${filter}&select=owner_key,status&limit=1`);
    if (u && u[0] && u[0].owner_key) {
      if (u[0].status === 'suspended' || u[0].status === 'pending') return null;
      return u[0].owner_key;
    }
  } catch (e) {}
  return session.owner_key || null;
}
