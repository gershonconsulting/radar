import { gaSubject, clientOf, personOf } from '../_shared/ga-subject.js';
// Report evidence and presentation only. No outreach, bridge mutations, or automatic disablement.
const ZONE = 'America/New_York';
const labeler = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const nyDay = (date: Date) => labeler.format(date);
export function shiftDay(day: string, count: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
export function validDay(day: string) {
  try { return /^\d{4}-\d{2}-\d{2}$/.test(day) && shiftDay(day, 0) === day; } catch { return false; }
}
export function nyMidnight(day: string) {
  const localMidnight = Date.parse(day + 'T00:00:00Z');
  let guess = localMidnight;
  // Re-evaluate the zone offset at the guessed instant, not at noon on the DST transition.
  for (let attempt = 0; attempt < 3; attempt++) {
    const p: Record<string, number> = {};
    for (const x of clock.formatToParts(new Date(guess))) p[x.type] = Number(x.value);
    const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    if (localAsUtc === localMidnight) return new Date(guess).toISOString();
    guess += localMidnight - localAsUtc;
  }
  throw new Error('Could not resolve New York midnight.');
}
const weekday = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
export function reportWindow(mode: 'daily' | 'weekly', now: Date, requested?: string) {
  const today = nyDay(now);
  const latest = mode === 'daily' ? shiftDay(today, -1) : shiftDay(today, -(weekday(today) || 7));
  const end = requested ?? latest;
  if (!validDay(end) || end > latest || (mode === 'weekly' && weekday(end) !== 0)) {
    throw new Error('Use a completed New York day (Sunday for weekly).');
  }
  const days = Array.from({length: 7}, (_, i) => shiftDay(end, i - 6));
  return { days, end, latest, from: nyMidnight(days[0]), until: nyMidnight(shiftDay(end, 1)) };
}

export type Target = { first_seen_at: string; radar_person: string | null; grade: string | null };
export type Bridge = { name: string; urn: string; active: boolean; connection: string | null; last_scraped_at: string | null; health: string | null };
const nameKey = (value?: string | null) => (value || '').trim().toLowerCase();
export function rankBridges(targets: Target[], bridges: Bridge[]) {
  const byName = new Map<string, Bridge[]>();
  for (const bridge of bridges) {
    if (!bridge.urn || !nameKey(bridge.name)) continue;
    const key = nameKey(bridge.name);
    byName.set(key, [...(byName.get(key) || []), bridge]);
  }
  const known = new Map<string, { label: string; urn: string; active: boolean; seen: number; icp: number; graded: number; lastScraped: string | null }>();
  for (const bucket of byName.values()) if (bucket.length === 1) {
    const b = bucket[0];
    known.set(nameKey(b.name), { label: b.name, urn: b.urn, active: b.active, seen: 0, icp: 0, graded: 0, lastScraped: b.last_scraped_at });
  }
  let unattributed = 0;
  for (const t of targets) {
    const b = known.get(nameKey(t.radar_person));
    if (!b) { unattributed++; continue; }
    b.seen++;
    if (/^[A-F]$/.test(t.grade || '')) b.graded++;
    if (/^[AB]$/.test(t.grade || '')) b.icp++;
  }
  const qualifying = [...known.values()].filter(x => x.icp > 0).sort((a, b) => b.icp - a.icp || b.seen - a.seen || a.urn.localeCompare(b.urn));
  const observed = [...known.values()].filter(x => x.seen > 0).sort((a, b) => b.seen - a.seen || b.icp - a.icp || a.urn.localeCompare(b.urn));
  return { qualifying, observed, unattributed };
}

export type Check = { checkId: string; day: string; outcome: 'matched' | 'zero' | 'incomplete' | 'failed'; personaVersion: string };
export function bridgeReviewPolicy({ active, connection, connectedOn, checks, personaVersion, through }: {
  active: boolean; connection: 'first' | 'not-first' | 'unknown'; connectedOn: string | null; checks: Check[]; personaVersion: string; through: string
}) {
  if (!active) return 'disabled-retain-history';
  if (connection === 'not-first') return 'invitation-review-only';
  if (connection !== 'first' || !connectedOn || !validDay(connectedOn) || !validDay(through) || !personaVersion || connectedOn > through) return 'insufficient-evidence';
  const eligible = checks.filter(c => c.checkId && c.personaVersion === personaVersion && validDay(c.day) && c.day >= connectedOn && c.day <= through);
  // A confirmed match at this persona revision prevents an unsupported unproductive label.
  if (eligible.some(c => c.outcome === 'matched')) return 'productive';
  const days = new Set<string>();
  const ids = new Set<string>();
  for (const c of eligible) if (c.outcome === 'zero' && !ids.has(c.checkId)) { ids.add(c.checkId); days.add(c.day); }
  const sorted = [...days].sort();
  return sorted.length >= 3 && sorted.at(-1)! >= shiftDay(sorted[0], 14) ? 'eligible-for-disable-review' : 'insufficient-evidence';
}

type Stat = { runs?: number; run_done?: number; saved?: number; salesnav_listed?: number; botdog_pushed?: number };
export type Account = { owner: string; label: string; targets: Target[]; bridges: Bridge[]; stats: Record<string, Stat> };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const cell = (value: unknown) => '<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0">' + esc(value) + '</td>';
const table = (body: string) => '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;table-layout:fixed;overflow-wrap:anywhere">' + body + '</table>';
const row = (values: unknown[]) => '<tr>' + values.map(cell).join('') + '</tr>';
const heading = (s: string) => '<h2 style="font-size:17px;margin:24px 0 8px">' + esc(s) + '</h2>';
const count = (x?: number) => Number.isFinite(Number(x)) && Number(x) > 0 ? Math.floor(Number(x)) : 0;
function graph(series: Array<{ label: string; value: number }>) {
  const max = Math.max(1, ...series.map(x => x.value));
  return table(series.map(({label, value}) => '<tr>' + cell(label) + '<td width="50%" style="padding:3px 8px"><div aria-hidden="true" style="background:#e2e8f0;border-radius:3px"><div style="background:#146a55;height:10px;width:' + Math.round(100 * value / max) + '%"></div></div></td>' + cell(value) + '</tr>').join(''));
}
export function renderReport(mode: 'daily' | 'weekly', accounts: Account[], days: string[]) {
  const end = days.at(-1)!;
  const period = mode === 'daily' ? end : days[0] + ' to ' + end;
  const scopedDays = mode === 'daily' ? [end] : days;
  const dateOf = (t: Target) => nyDay(new Date(t.first_seen_at));
  const qualified = (targets: Target[]) => targets.filter(x => /^[AB]$/.test(x.grade || '')).length;
  const visible = accounts.flatMap(a => a.targets);
  const graphRows = days.map(label => ({ label, value: visible.filter(t => dateOf(t) === label).length }));
  const overview = table(row(['Account', 'New', 'ICP A/B', 'Runs', 'Writes']) + accounts.map(a => {
    const fresh = a.targets.filter(t => scopedDays.includes(dateOf(t)));
    const total = (k: keyof Stat) => scopedDays.reduce((n, d) => n + count(a.stats[d]?.[k]), 0);
    return row([a.label, fresh.length, qualified(fresh), total('runs'), total('saved')]);
  }).join(''));
  const sections = accounts.map(a => {
    const fresh = a.targets.filter(t => scopedDays.includes(dateOf(t)));
    const { qualifying, observed, unattributed } = rankBridges(fresh, a.bridges);
    const rows = qualifying.slice(0, 5).map(b => row([b.label, b.icp, b.seen, b.active ? 'Active' : 'Disabled (retained)'])).join('');
    const best = observed[0];
    const low = observed.length > 1 ? observed.filter(x => x.seen === observed.at(-1)!.seen) : [];
    return heading(a.label + ' · bridge contributions') +
      (rows ? table(row(['Bridge', 'ICP A/B', 'New', 'Status']) + rows) : '<p>No attributable A/B matches in this period.</p>') +
      '<p>Highest observed volume: ' + (best ? esc(best.label + ' (' + best.seen + ')') : 'not observed') +
      '. Lowest nonzero observed volume: ' + (low.length ? esc(low.slice(0, 5).map(b => b.label).join(', ') + ' (' + low[0].seen + ' each)' + (low.length > 5 ? ' and ' + (low.length - 5) + ' more' : '')) : 'insufficient observations') +
      '. Unattributed or ambiguous: ' + unattributed + '.</p>';
  }).join('');
  const coverage = mode === 'weekly' ? '<p style="font-size:13px;color:#475569">Coverage: registered active/admin accounts only; browser activity not linked to a registered account is not included.</p>' : '';
  const subject = mode === 'daily'
    ? gaSubject('Radar', clientOf(accounts[0].label, accounts[0].owner), 'Daily review ' + period, [personOf(accounts[0].label)])
    : gaSubject('Radar', 'All clients', 'Weekly review ' + period, [accounts.length + ' accounts']);
  const html = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;color:#12211d;font-family:Arial,sans-serif"><div style="max-width:600px;margin:auto;padding:12px;overflow-wrap:anywhere;line-height:1.45"><h1 style="font-size:22px;margin:12px 0">Radar ' + (mode === 'daily' ? 'Daily Review' : 'Weekly Master') + '</h1><p>' + esc(period) + ' · New York time</p>' +
    heading('Account totals') + coverage + overview + heading('New prospects · 7-day trend') + graph(graphRows) +
    sections + '<p style="font-size:12px;color:#475569">New counts use first-seen dates. Writes include updates. A/B uses the current stored grade and bridge attribution uses the current recorded name; neither proves historical attribution or every persona matched. A zero contribution is not a completed bridge trial.</p></div></body></html>';
  return { subject, html };
}
