import { sameSecret } from './auth.ts';
import { reportWindow, renderReport } from './model.ts';
import { loadReportAccounts, ReportDataError } from './data.ts';

// Preview-only entry point. No Resend, existing cron, or production writes.
const base = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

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
    const accounts = await loadReportAccounts(mode, win, owner as string | undefined);
    const rendered = renderReport(mode, accounts, win.days);
    return new Response(rendered.html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Report-Subject': encodeURIComponent(rendered.subject), 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }
    });
  } catch (error) {
    if (error instanceof ReportDataError) return json({ error: error.message }, error.status);
    return json({ error: 'could not verify complete report data' }, 502);
  }
}
Deno.serve((request: Request) => handler(request));
