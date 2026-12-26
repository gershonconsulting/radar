// Is this account paused or restricted in the shared LinkedIn gate? (2026-12-26)
// A pause is a safety decision about a person's LinkedIn account, so it is obeyed even while config gate_enforce
// is off (that switch only lifts the daily and hourly volumes). Asked as a dry run: nothing is counted.
// held = paused or restricted, or the gate did not answer (fails closed: Radar waits and asks again).
const GATE_CHECK = 'https://zywlzopoxhkbblembkja.supabase.co/functions/v1/linkedin-gate/check';
const DEFAULT_OWNER = 'xTVW0K1qKi';
export const PAUSE_RECHECK_HOURS = 6;
export const gateAccount = (owner: string) => owner === DEFAULT_OWNER ? 'olivier-primary' : 'radar-' + owner;
// deno-lint-ignore no-explicit-any
export const isPaused = (d: any) => !!d && (d.account_status === 'paused' || d.account_status === 'restricted' || d.reason === 'account_restricted');
export async function accountHold(owner: string): Promise<{ held: boolean; why: string; until: string }> {
  const hold = (why: string, hours: number) => ({ held: true, why, until: new Date(Date.now() + hours * 3600000).toISOString() });
  try {
    const r = await fetch(GATE_CHECK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(6000),
      body: JSON.stringify({ app: 'radar', account: gateAccount(owner), action: 'profile_view', units: 1, dry_run: true }) });
    const d = await r.json();
    if (isPaused(d)) return hold('account_' + (d.account_status === 'paused' ? 'paused' : 'restricted'), PAUSE_RECHECK_HOURS);
    if (d?.account_status || d?.allow === true) return { held: false, why: '', until: '' };
  } catch { /* no answer: hold below */ }
  return hold('gate_unreachable', 1);
}
