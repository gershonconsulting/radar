/**
 * radar-watch - tells our team when a Radar account stops, and lets our own pause end by itself.
 * Called every 10 minutes in working hours (supabase/handoff/2026-12-29-radar-watch.sql). Rules: _shared/watch-logic.ts.
 * Only for the accounts listed in config li_watch_accounts of the default account ('all' = every active account, nothing =
 * nobody). While it is a list (a test), emails go to report@ only.
 * Emails go to the Gershon team only, never to a client. Nothing here talks to LinkedIn.
 */
import { clientOfStrict, gaSubject, personOf } from '../_shared/ga-subject.js';
import { esc, TZ } from '../_shared/watch-base.ts';
import { type Notice, planWatch, type WatchEvent, type WatchGate, type WatchUser } from '../_shared/watch-logic.ts';

type Row = Record<string, any>;
export type Deps = {
  now: () => number; dry: boolean;                              // dry = no email, no gate or config write
  radar: (sql: string, params?: unknown[]) => Promise<Row[]>;   // Radar database
  gate: (sql: string, params?: unknown[]) => Promise<Row[]>;    // LinkedIn gate, through gate-bridge (named queries only)
  send: (payload: Row, idempotencyKey: string) => Promise<{ ok: boolean; id?: string; error?: string }>;
};
export const DEFAULT_OWNER = 'xTVW0K1qKi';
export const FROM = 'GC LinkedIn Safety <alerts@gershon.ai>';

export const WATCH_TO = ['report@gershonconsulting.com', 'juliana.ravao@gershonconsulting.com'];
export const TEST_TO = ['report@gershonconsulting.com'];
const LOG = `lateral jsonb_array_elements(case when jsonb_typeof(a.detail->'log')='array' then a.detail->'log' else (a.detail->>'log')::jsonb end) e`;
export const WATCH_SQL = {
  users: `select u.owner_key, coalesce(nullif(u.display_name,''), u.owner_key) as name,
  (select count(*)::int from sources s where s.owner_key=u.owner_key and (s.category is null or s.category<>'suggested')) as sources,
  (select max(a.at) from activity_log a where a.owner_key=u.owner_key and a.action='sync_log') as last_run,
  (select value from config c where c.owner_key=u.owner_key and c.key='ext_state') as ext_state,
  (select value from config c where c.owner_key=u.owner_key and c.key='limits_pause_until') as pause_until,
  (select value from config c where c.owner_key=u.owner_key and c.key='li_watch_state') as watch_state
from users u where u.status='active' and ($1 = 'all' or u.owner_key = any(string_to_array($1, ','))) order by u.owner_key;`,
  events: `select distinct a.owner_key, e->>'ts' as ts, e->>'msg' as msg, (e->>'data')::jsonb->>'status' as status, (e->>'data')::jsonb->>'next' as next, (e->>'data')::jsonb->>'holdHours' as hold_hours
from activity_log a, ${LOG}
where a.action='sync_log' and a.at > now()-interval '30 days' and (a.detail->>'log') ~ '(linkedin:warning|run:interrupted)'
  and e->>'msg' in ('linkedin:warning','run:interrupted');`,
  configGet: `select value from config where owner_key=$1 and key=$2;`,
  configSet: `insert into config(owner_key, key, value, updated_at) values ($1,$2,$3,now()) on conflict (owner_key, key) do update set value=excluded.value, updated_at=now();`,
};
// Sent to gate-bridge by name; the gate runs its own copy of the same text.
export const GATE_SQL = {
  gateAccounts11: `select account_key, label, status, restricted_until, daily_cap, weekly_cap, hourly_cap, notes, updated_at from li_gate_accounts order by account_key;`,
  // Our own pause ends by itself. The conditions are in the query too, so nothing else can be reopened.
  reopen: `update li_gate_accounts set status='open', daily_cap = case when coalesce(daily_cap,0)=0 then 45 else least(daily_cap,80) end, weekly_cap = case when coalesce(weekly_cap,0)=0 then 225 else least(weekly_cap,400) end, hourly_cap = case when coalesce(hourly_cap,0)=0 then 13 else least(hourly_cap,20) end, notes = coalesce(notes,'') || $2, updated_at = now() where account_key=$1 and status='paused' and updated_at < now()-interval '48 hours' and coalesce(notes,'') !~* 'do not reopen' returning account_key;`,
};

const when = (v: string | null) => v ? new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(v)) + ' ET' : '';
const client = (n: Notice) => clientOfStrict([n.user.name, n.user.owner_key]);

export function describe(n: Notice): { what: string; short: string; next: string } {
  const p = n.problem;
  if (!p) return { what: n.was?.kind === 'signed_out' ? 'LinkedIn is signed in again on this computer.' : 'Radar is collecting again.', short: 'running again', next: 'Nothing to do.' };
  const since = when(p.since);
  switch (p.kind) {
    case 'signed_out': return { short: 'signed out of LinkedIn', what: `LinkedIn is signed out in this account's browser since ${since}.`, next: 'Sign in to LinkedIn again on that computer. Radar restarts by itself within about 30 minutes.' };
    case 'refused': return { short: `LinkedIn refused a request (${p.detail})`, what: `LinkedIn refused a request (${p.detail}) on ${since}. Radar stopped by itself to protect the account.`,
      next: p.person ? `Open LinkedIn on that computer and check for a warning before Radar restarts on ${when(p.restartAt)}.` : `Radar restarts by itself after ${when(p.restartAt)}. Please check LinkedIn for a warning before then.` };
    case 'paused': return { short: 'paused by our own brake', what: `Our own safety brake stopped this account (since ${since}).`,
      next: p.person ? `It will not restart by itself, because ${p.detail}. Check LinkedIn on that computer, then tell us if it can restart.` : `It restarts by itself after ${when(p.restartAt)}.` };
    case 'cut': return { short: 'runs cut off', what: `Radar was cut off 4 times on ${since} and stopped trying for the day.`, next: 'Leave Chrome open on that computer and do not reload the Radar extension while it is collecting.' };
    case 'norun': return { short: 'not collecting', what: `Chrome and the extension are on, but Radar has not collected since ${since}.`, next: 'Open the Radar extension on that computer and read the last line of its log.' };
    default: return { short: 'no sign of life', what: `Nothing received from this account's Radar extension since ${since}.`, next: 'Open Chrome on that computer and check that the Radar extension is on.' };
  }
}

export function renderWatch(notices: Notice[], problems: string[] = []) {
  const stopped = notices.filter((n) => n.type !== 'running'), running = notices.filter((n) => n.type === 'running');
  const lead = stopped.length ? stopped : running;
  const title = stopped.length || !running.length ? 'Radar stopped' : 'Radar running again';
  const subject = !lead.length ? gaSubject('Radar', 'All clients', 'Radar watch', ['⚠ check failed'])
    : lead.length === 1 ? gaSubject('Radar', client(lead[0]), title, [personOf(lead[0].user.name), (stopped.length ? '⚠ ' : '') + describe(lead[0]).short])
    : gaSubject('Radar', 'All clients', title, [`${stopped.length ? '⚠ ' : ''}${lead.length} accounts`]);
  const row = (n: Notice) => {
    const d = describe(n), c = n.type === 'running' ? '#0b6b3a' : n.problem?.person ? '#b42318' : '#b04a00';
    return `<tr><td style="padding:14px 0;border-bottom:1px solid #e5e9e7;font-size:14px;line-height:1.5;"><b style="color:${c};">${esc(personOf(n.user.name))} (${esc(client(n))})</b>${n.type === 'reminder' ? ' <span style="color:#b42318;">still stopped</span>' : ''}<br>${esc(d.what)}<br><b>Next:</b> ${esc(d.next)}</td></tr>`;
  };
  const html = `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#12211d;"><table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 12px;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;"><tr><td style="font-size:18px;font-weight:bold;padding-bottom:6px;">${lead.length ? title : 'Radar watch'}</td></tr>${[...stopped, ...running].map(row).join('')}${problems.map((p) => `<tr><td style="padding:14px 0;color:#b42318;font-size:14px;">${esc(p)}</td></tr>`).join('')}<tr><td style="padding-top:14px;font-size:12px;color:#4a5560;">Sent to the Gershon team only. One message when an account stops, one when it works again, and a reminder each working day while someone has to act.</td></tr></table></td></tr></table></body></html>`;
  return { subject, html };
}

export async function runWatch(d: Deps) {
  const nowMs = d.now(), problems: string[] = [];
  const scope = String((await d.radar(WATCH_SQL.configGet, [DEFAULT_OWNER, 'li_watch_accounts']))[0]?.value ?? '').replace(/\s/g, '');
  if (!scope) return { sent: false, off: true, checked: 0 };
  const to = scope === 'all' ? WATCH_TO : TEST_TO;
  const users = (await d.radar(WATCH_SQL.users, [scope])) as WatchUser[];
  const events = (await d.radar(WATCH_SQL.events)) as WatchEvent[];
  let gates: WatchGate[] = [];
  try { gates = (await d.gate(GATE_SQL.gateAccounts11)) as WatchGate[]; }
  catch (e) { problems.push(`The LinkedIn gate did not answer (${(e as Error).message}), so pauses could not be checked.`); }
  const plan = planWatch(users, gates, events, nowMs);

  const reopened: string[] = [];
  for (const r of plan.reopen) {
    if (d.dry) continue;
    try {
      const x = await d.gate(GATE_SQL.reopen, [r.account_key, ` | ${new Date(nowMs).toISOString().slice(0, 10)} reopened by the Radar watch: our own pause had lasted 48 hours and LinkedIn refused nothing in 30 days.`]);
      if (x.length) reopened.push(r.account_key);
    } catch (e) { problems.push(`${personOf(r.user.name)}: our pause ended but could not be lifted (${(e as Error).message}).`); }
  }
  // A technical failure is told once a day, not every 10 minutes.
  const day = new Date(nowMs).toISOString().slice(0, 10);
  let tellFailure = false;
  if (problems.length) {
    const last = (await d.radar(WATCH_SQL.configGet, [DEFAULT_OWNER, 'li_watch_failure_day']))[0]?.value;
    tellFailure = last !== day;
  }
  const summary = { scope, checked: users.length, notices: plan.notices.map((n) => ({ owner: n.user.owner_key, type: n.type, kind: n.problem?.kind ?? n.was?.kind })), reopen: plan.reopen.map((r) => r.account_key), reopened, problems };
  if (!plan.notices.length && !tellFailure) return { sent: false, ...summary };

  const mail = renderWatch(plan.notices, tellFailure ? problems : []);
  if (d.dry) return { sent: false, dry: true, ...summary, ...mail };
  const key = 'radar-watch-' + (plan.notices.map((n) => `${n.user.owner_key}:${n.type}:${n.problem?.key ?? n.was?.key}`).join('|') || 'failure') + ':' + day;
  const res = await d.send({ from: FROM, to, subject: mail.subject, html: mail.html }, 'rw-' + await digest(key));
  if (!res.ok) return { sent: false, error: res.error, ...summary };   // state not saved: tried again in 10 minutes
  for (const [owner, st] of Object.entries(plan.states)) await d.radar(WATCH_SQL.configSet, [owner, 'li_watch_state', st ? JSON.stringify(st) : '']);
  if (tellFailure) await d.radar(WATCH_SQL.configSet, [DEFAULT_OWNER, 'li_watch_failure_day', day]);
  return { sent: true, id: res.id, ...summary, subject: mail.subject };
}
async function digest(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
