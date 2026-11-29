import { nyMidnight, reportWindow, renderReport, shiftDay } from './model.ts';
import type { Account, Bridge, Target } from './model.ts';

// Preview-only entry point. No Resend, existing cron, or production writes.
const base = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

function sameSecret(actual: string, expected: string) {
  const left = new TextEncoder().encode(actual);
  const right = new TextEncoder().encode(expected);
  let different = left.length ^ right.length;
  for (let i = 0; i < right.length; i++) different |= right[i] ^ (left[i] || 0);
  return different === 0;
}
async function read(path: string, body?: object) {
  const response = await fetch(base + '/rest/v1/' + path, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(10000), headers: {
      apikey: key!, Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json'
    }, body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) throw new Error('report data unavailable: ' + response.status);
  return response.json();
}
const q = encodeURIComponent;
async function readAll<T>(path: string, query: string): Promise<T[]> {
  const rows: T[] = [];
  const pageSize = 200;
  for (let offset = 0; offset < 20000; offset += pageSize) {
    const page = await read(path + '?' + query + '&limit=' + pageSize + '&offset=' + offset);
    if (!Array.isArray(page)) throw new Error('unexpected report result');
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new Error('report data limit exceeded; no partial preview emitted');
}

type User = { owner_key: string; display_name: string | null; status: string; is_admin: boolean };
export async function handler(request: Request, now = new Date()) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const secret = Deno.env.get('RADAR_REVIEW_REPORT_SECRET');
  if (!base || !key || !secret || secret.length < 32) return json({ error: 'report preview not configured' }, 503);
  if (!sameSecret(request.headers.get('x-radar-review-secret') || '', secret)) return json({ error: 'unauthorized' }, 401);
  let input: Record<string, unknown>;
  try {
    input = await request.json();
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error();
  } catch { return json({ error: 'expected report preview object' }, 400); }
  const {mode, date, owner} = input;
  if ((mode !== 'daily' && mode !== 'weekly') ||
      (mode === 'daily' && (typeof owner !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(owner))) ||
      (mode === 'weekly' && owner !== undefined) ||
      (date !== undefined && typeof date !== 'string') ||
      Object.keys(input).some(k => !['mode', 'date', 'owner'].includes(k))) {
    return json({ error: 'expected mode, optional completed date, and owner for daily previews only' }, 400);
  }
  let win;
  try { win = reportWindow(mode, now, date as string | undefined); }
  catch { return json({ error: 'use a completed New York day (Sunday for weekly)' }, 400); }
  try {
    const ownerFilter = mode === 'daily' ? '&owner_key=eq.' + q(owner as string) : '';
    const users = await readAll<User>('users', 'select=owner_key,display_name,status,is_admin&order=owner_key.asc&or=(status.eq.active,is_admin.eq.true)' + ownerFilter);
    const selected = [...new Map(users.filter(u => u.owner_key && (u.status === 'active' || u.is_admin === true) && (mode === 'weekly' || u.owner_key === owner))
      .map(u => [u.owner_key, u])).values()];
    if (mode === 'daily' && selected.length !== 1) return json({ error: 'owner not found or not active' }, 404);
    if (mode === 'weekly' && selected.length > 100) return json({ error: 'weekly review account limit exceeded; narrow collection outside preview' }, 503);
    const accounts: Account[] = [];
    for (const u of selected) {
      const o = 'owner_key=eq.' + q(u.owner_key);
      const [targets, bridges, stats] = await Promise.all([
        readAll<Target>('targets', 'select=first_seen_at,radar_person,grade&' + o + '&first_seen_at=gte.' + q(win.from) + '&first_seen_at=lt.' + q(win.until) + '&order=id.asc'),
        readAll<Bridge>('bridges', 'select=name,urn,active,connection,last_scraped_at,health&' + o + '&order=urn.asc'),
        Promise.all((mode === 'daily' ? [win.end] : win.days).map(async day => {
          const data = await read('rpc/radar_daily_stats', { p_owner: u.owner_key, p_start: nyMidnight(day), p_end: nyMidnight(shiftDay(day, 1)) });
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('no verified Radar stats');
          return [day, data];
        }))
      ]);
      accounts.push({ owner: u.owner_key, label: u.display_name || 'Unnamed account', targets, bridges, stats: Object.fromEntries(stats) });
    }
    const rendered = renderReport(mode, accounts, win.days);
    return new Response(rendered.html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Report-Subject': encodeURIComponent(rendered.subject), 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }
    });
  } catch {
    return json({ error: 'could not verify complete report data' }, 502);
  }
}
Deno.serve((request: Request) => handler(request));
