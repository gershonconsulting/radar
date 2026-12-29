// Small helpers shared by li-health and radar-watch (moved out of li-health-logic.ts, unchanged, 2026-12-29).
export const H = 3600000;
export const TZ = 'America/New_York';
export function accountKeyOf(ownerKey: string): string {
  return ownerKey === 'xTVW0K1qKi' ? 'olivier-primary' : 'radar-' + ownerKey;
}
// ---------- working hours (Mon-Fri, America/New_York) — same method as health-check v4 ----------
function tzOffsetMs(ms: number) {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
export function etDay(ms: number) { const l = new Date(ms + tzOffsetMs(ms)); return { y: l.getUTCFullYear(), m: l.getUTCMonth(), d: l.getUTCDate(), wd: l.getUTCDay() }; }
function etMidnight(y: number, m: number, d: number) { const g = Date.UTC(y, m, d); let t = g - tzOffsetMs(g); t = g - tzOffsetMs(t); return t; }
export function workingHoursBetween(fromMs: number, toMs: number): number {
  if (!(toMs > fromMs)) return 0;
  if (toMs - fromMs > 400 * 24 * H) return Infinity;
  let t = fromMs, ms = 0;
  while (t < toMs) { const e = etDay(t); const next = etMidnight(e.y, e.m, e.d + 1); const end = Math.min(next > t ? next : t + H, toMs); if (e.wd !== 0 && e.wd !== 6) ms += end - t; t = end; }
  return ms / H;
}
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
