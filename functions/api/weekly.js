// functions/api/weekly.js - GET /api/weekly: one week's prospects per account for the weekly board
// (dash.gershon.ai). Read-only; only the board's signature opens it (_lib/dash-auth.js). Counts only,
// never a prospect's name.
import { dashAuthorized, weekFrom } from '../_lib/dash-auth.js';
import { json, sb } from '../_lib/owner.js';
import { boardWeek, weekRows } from '../_lib/dash-weekly.js';

const PAGE = 1000;
async function all(env, path) {
  const out = [];
  for (let off = 0; off < 200000; off += PAGE) {
    const rows = await sb(env, `${path}&order=id.asc&limit=${PAGE}&offset=${off}`) || [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  if (!(await dashAuthorized(request.headers.get('authorization'), 'radar'))) return json({ error: 'unauthorized' }, 401);
  const w = weekFrom(request.url);
  if (!w) return json({ error: 'start and end must be a Monday-to-Sunday week' }, 400);
  if (!env.SUPABASE_SERVICE_KEY) return json({ error: 'not configured' }, 503);
  const targets = (from, to) => all(env, `targets?select=owner_key,grade&collected_date=gte.${from}&collected_date=lt.${to}`);
  try {
    const [users, sources, now, before] = await Promise.all([
      sb(env, 'users?select=owner_key,display_name,email,status'), all(env, 'sources?select=owner_key,category'), targets(w.start, w.after), targets(w.prevStart, w.start)
    ]);
    return json(boardWeek(weekRows({ users, sources, now, before }), new Date().toISOString().slice(0, 10) > w.end));
  } catch (e) { console.error('dash weekly failed', e && e.message); return json({ error: 'failed' }, 500); }
}
