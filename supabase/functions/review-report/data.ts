import { nyMidnight, shiftDay } from './model.ts';
import type { Account, Bridge, Target } from './model.ts';

const base = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
export class ReportDataError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
export async function read(path: string, body?: object) {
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

export type User = { owner_key: string; display_name: string | null; status: string; is_admin: boolean };
export type ReportWindow = { days: string[]; end: string; from: string; until: string };
export async function listReportUsers(owner?: string): Promise<User[]> {
  const ownerFilter = owner ? '&owner_key=eq.' + q(owner) : '';
  const users = await readAll<User>('users', 'select=owner_key,display_name,status,is_admin&order=owner_key.asc&or=(status.eq.active,is_admin.eq.true)' + ownerFilter);
  const selected = [...new Map(users.filter(u => u.owner_key && (u.status === 'active' || u.is_admin === true) && (!owner || u.owner_key === owner))
    .map(u => [u.owner_key, u])).values()];
  if (selected.length > 100) throw new ReportDataError('report account limit exceeded', 503);
  return selected;
}
export async function loadReportAccount(u: User, mode: 'daily' | 'weekly', win: ReportWindow): Promise<Account> {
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
  return { owner: u.owner_key, label: u.display_name || 'Unnamed account', targets, bridges, stats: Object.fromEntries(stats) };
}
export async function loadReportAccounts(mode: 'daily' | 'weekly', win: ReportWindow, owner?: string): Promise<Account[]> {
  if (mode === 'daily' && !owner) throw new ReportDataError('owner required', 400);
  const users = await listReportUsers(mode === 'daily' ? owner : undefined);
  if (mode === 'daily' && users.length !== 1) throw new ReportDataError('owner not found or not active', 404);
  const accounts: Account[] = [];
  for (const u of users) accounts.push(await loadReportAccount(u, mode, win));
  return accounts;
}
