/**
 * Radar watch - pure logic (2026-12-29, Olivier: "We should not have any radar on pause", "sends us a message when
 * something is wrong"). One account = at most one main problem, one email when it starts, one when Radar works again,
 * and a reminder each working day while a person has to act. No I/O: tests/radar-watch.test.mjs runs it with Node.
 *
 * How long each stop lasts:
 *   daily / hourly limit    the extension restarts by itself (next hour or next day), nothing to report
 *   our own pause           ends by itself after 48 hours (or at its own end date)
 *   LinkedIn 403 / 429      the extension waits 48 hours, then restarts by itself; the account is never reopened from here
 *   LinkedIn 401, check page, "do not reopen" note, or a pause after a recent refusal: a person decides
 *   signed out of LinkedIn  restarts once someone has signed in again on that computer
 */
import { accountKeyOf, H, workingHoursBetween } from './li-health-logic.ts';

export const PAUSE_HOURS = 48;            // our own pause without an end date
export const SILENT_WORKING_HOURS = 30;   // Mon-Fri hours without a sign of life
export const REMIND_WORKING_HOURS = 24;
export const REFUSAL_MEMORY_DAYS = 30;    // a refusal this recent = never reopen automatically

export type WatchUser = {
  owner_key: string; name: string; sources: number; last_run: string | null;
  ext_state?: string | null; pause_until?: string | null; watch_state?: string | null;
};
export type WatchEvent = { owner_key: string; ts: string; msg: string; status?: string | null; next?: string | null; hold_hours?: string | null };
export type WatchGate = { account_key: string; status: string; restricted_until?: string | null; notes?: string | null; updated_at?: string | null };
export type Kind = 'signed_out' | 'refused' | 'paused' | 'cut' | 'norun' | 'silent';
export type Problem = {
  kind: Kind; key: string; since: string; restartAt: string | null; person: boolean; detail: string; reopen?: boolean;
};
export type Open = { kind: Kind; key: string; since: string; restartAt: string | null; sentAt: string; person?: boolean; detail?: string };

const ms = (v: unknown) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? t : 0; };
const iso = (t: number) => new Date(t).toISOString();
export function parseJson<T>(v: unknown): T | null { try { const o = JSON.parse(String(v ?? '')); return o && typeof o === 'object' ? o as T : null; } catch { return null; } }
/** 401 or a LinkedIn check page: the person has to look at the account first. */
export const needsPerson = (status: unknown) => String(status ?? '') === '401' || !/^\d+$/.test(String(status ?? ''));

export function problemOf(u: WatchUser, gate: WatchGate | undefined, events: WatchEvent[], nowMs: number): Problem | null {
  const mine = events.filter((e) => e.owner_key === u.owner_key).sort((a, b) => ms(b.ts) - ms(a.ts));
  const refusal = mine.find((e) => e.msg === 'linkedin:warning' && nowMs - ms(e.ts) < REFUSAL_MEMORY_DAYS * 24 * H);
  const ext = parseJson<{ seen_at?: string; linkedin?: string; since?: string }>(u.ext_state);
  const lastRun = ms(u.last_run), seen = ms(ext?.seen_at);

  if (ext?.linkedin === 'out') return { kind: 'signed_out', key: 'out:' + ext.since, since: ext.since || ext.seen_at || iso(nowMs), restartAt: null, person: true, detail: '' };

  const refusalEnd = refusal ? ms(refusal.ts) + (Number(refusal.hold_hours) || 48) * H : 0;
  if (refusal && nowMs < refusalEnd) {
    return { kind: 'refused', key: 'refused:' + refusal.ts, since: refusal.ts, restartAt: iso(refusalEnd), person: needsPerson(refusal.status), detail: String(refusal.status || 'check page') };
  }

  const gateUntil = ms(gate?.restricted_until), cfgUntil = ms(u.pause_until);
  const gateStopped = !!gate && gate.status !== 'open';
  if (u.sources > 0 && (gateStopped || gateUntil > nowMs || cfgUntil > nowMs)) {
    const since = gate?.updated_at || iso(nowMs);
    if (!gateStopped) {
      const end = iso(Math.max(gateUntil, cfgUntil));
      return { kind: 'paused', key: 'pause:' + end, since, restartAt: end, person: false, detail: '' };
    }
    const why = gate!.status === 'restricted' ? 'the account is marked as restricted'
      : refusal ? `LinkedIn refused a request on this account (${refusal.status || 'check page'}) in the last ${REFUSAL_MEMORY_DAYS} days`
      : /do not reopen/i.test(gate!.notes || '') ? 'its note says that a person must check the account first' : '';
    // Once a person has to decide on a pause, it stays that way however long it lasts.
    const before = parseJson<Open>(u.watch_state);
    const kept = before?.person && before.key === 'pause:' + since ? before.detail || 'a person must check the account first' : '';
    if (why || kept) return { kind: 'paused', key: 'pause:' + since, since, restartAt: null, person: true, detail: why || kept };
    const end = Math.max(ms(since) + PAUSE_HOURS * H, gateUntil, cfgUntil);
    return { kind: 'paused', key: 'pause:' + since, since, restartAt: iso(end), person: false, detail: '', reopen: nowMs >= end };
  }

  const cut = mine.find((e) => e.msg === 'run:interrupted' && e.next === 'gave-up-today');
  if (cut && lastRun < ms(cut.ts) + 60000) return { kind: 'cut', key: 'cut:' + cut.ts, since: cut.ts, restartAt: null, person: true, detail: '' };

  // Set up and used before, but nothing for more than a working day.
  if (u.sources > 0 && lastRun) {
    const stale = (t: number) => workingHoursBetween(Math.max(t, refusalEnd), nowMs) > SILENT_WORKING_HOURS;
    if (stale(lastRun)) {
      return stale(seen)
        ? { kind: 'silent', key: 'silent:' + iso(Math.max(lastRun, seen)), since: iso(Math.max(lastRun, seen)), restartAt: null, person: true, detail: '' }
        : { kind: 'norun', key: 'norun:' + iso(lastRun), since: iso(lastRun), restartAt: null, person: true, detail: '' };
    }
  }
  return null;
}

export type Notice = { type: 'stopped' | 'reminder' | 'running'; user: WatchUser; problem: Problem | null; was: Open | null };
export type Plan = { notices: Notice[]; reopen: { user: WatchUser; account_key: string }[]; states: Record<string, Open | null> };

export function planWatch(users: WatchUser[], gates: WatchGate[], events: WatchEvent[], nowMs: number): Plan {
  const byKey = new Map(gates.map((g) => [g.account_key, g]));
  const plan: Plan = { notices: [], reopen: [], states: {} };
  for (const u of users) {
    const was = parseJson<Open>(u.watch_state);
    const known = was && was.key ? was : null;
    const p = problemOf(u, byKey.get(accountKeyOf(u.owner_key)), events, nowMs);
    if (p?.reopen) { plan.reopen.push({ user: u, account_key: accountKeyOf(u.owner_key) }); }
    if (p) {
      const fresh = !known || known.key !== p.key;
      const remind = !fresh && p.person && workingHoursBetween(ms(known!.sentAt), nowMs) >= REMIND_WORKING_HOURS;
      if (fresh || remind) {
        plan.notices.push({ type: fresh ? 'stopped' : 'reminder', user: u, problem: p, was: known });
        plan.states[u.owner_key] = { kind: p.kind, key: p.key, since: p.since, restartAt: p.restartAt, sentAt: iso(nowMs), person: p.person, detail: p.detail };
      }
      continue;
    }
    if (!known) continue;
    // Say "running again" only once it is true: a new sign-in, or a run after the stop ended.
    const from = Math.max(ms(known.restartAt), ms(known.since));
    if (known.kind === 'signed_out' || ms(u.last_run) > from + 60000) {
      plan.notices.push({ type: 'running', user: u, problem: null, was: known });
      plan.states[u.owner_key] = null;
    }
  }
  return plan;
}
