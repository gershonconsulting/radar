// functions/_lib/server-hub.js (2026-12-24, app v1.32.0)
// Server-to-server calls to the Radar Supabase functions. The server secret lives ONLY in Supabase Vault
// (radar_server_secret, generated in the database). Pages reads it with its service key and sends it as
// x-radar-server. It is never sent to a browser and never written in this repository.
import { verify } from './session.js';
import { SUPABASE_URL, parseCookies, sb } from './owner.js';
import { TEAM_KEY, parseTeam, findMember } from './team.js';

const enc = encodeURIComponent;
let cached = { value: '', until: 0 };

export async function serverSecret(env, now = Date.now()) {
  if (cached.value && cached.until > now) return cached.value;
  const v = await sb(env, 'rpc/radar_server_secret', { method: 'POST', body: '{}' });
  if (typeof v !== 'string' || v.length < 32) throw new Error('server secret unavailable');
  cached = { value: v, until: now + 5 * 60 * 1000 };
  return v;
}
export function resetServerSecret() { cached = { value: '', until: 0 }; }

// { owner, role } from the verified LinkedIn session cookie, or null. Fails closed: a database error,
// a removed team member and a suspended / pending account are all "not signed in".
export async function accountFromSession(request, env) {
  if (!env.SESSION_SECRET) return null;
  const session = await verify(parseCookies(request.headers.get('Cookie')).radar_session, env.SESSION_SECRET);
  if (!session || !session.sub) return null;
  try {
    if (session.role) {
      if (!session.owner_key) return null;
      const [rows, acct] = await Promise.all([
        sb(env, `config?owner_key=eq.${enc(session.owner_key)}&key=eq.${TEAM_KEY}&select=value&limit=1`),
        sb(env, `users?owner_key=eq.${enc(session.owner_key)}&select=status&limit=1`)
      ]);
      const m = findMember(parseTeam(rows && rows[0] && rows[0].value), session);
      if (!m || (acct && acct[0] && acct[0].status === 'suspended')) return null;
      return { owner: session.owner_key, role: m.role };
    }
    const filters = [];
    if (session.owner_key) filters.push(`owner_key=eq.${enc(session.owner_key)}`);
    filters.push(`linkedin_sub=eq.${enc(session.sub)}`);
    for (const f of filters) {
      const u = await sb(env, `users?${f}&select=owner_key,status&limit=1`);
      if (u && u[0] && u[0].owner_key) {
        if (u[0].status === 'suspended' || u[0].status === 'pending') return null;
        return { owner: u[0].owner_key, role: 'owner' };
      }
    }
  } catch (e) { return null; }
  return null;
}

export async function callFunction(env, fn, { method = 'GET', query = {}, body } = {}) {
  const u = new URL(`${SUPABASE_URL}/functions/v1/${fn}`);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  const send = async () => fetch(u.toString(), {
    method,
    headers: { 'x-radar-server': await serverSecret(env), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let r = await send();
  if (r.status === 401) { resetServerSecret(); r = await send(); }   // the secret was rotated
  return r;
}
