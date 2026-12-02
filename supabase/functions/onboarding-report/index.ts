// onboarding-report — Radar Supabase edge function (project pkzeeqehwmtnqxdpdesl), verify_jwt OFF, secret-protected.
// Olivier 2026-12-02: "once a week, I'd like you to send a report, a status of the onboarding process, for all
// our clients. So that way, if we're missing something, let us know" + a link with task.gershon.
// Same 6-item checklist as each account's Onboarding page (_shared/onboarding-checklist.js).
// Scheduled by pg_cron every Monday 12:00 UTC = 8:00 AM in Sint Maarten (supabase/handoff/2026-12-02-onboarding-report-cron.sql).
//   POST { "secret": "...", "dry": true?, "to": "x@y"?, "force": true? }
//   dry = return the email as JSON, send nothing, write nothing.
// Secrets:
//   ONBOARDING_REPORT_SECRET  required — same value as Vault secret onboarding_report_secret (read by the cron job)
//   ONBOARDING_REPORT_TO      optional — recipients, comma separated (default olivier@gershonconsulting.com)
//   TASK_SUPABASE_URL + TASK_SERVICE_KEY  optional — read task.gershon.ai's client_registry + projects (read only)
//                             to link each account to its client's Task project; without them the link is the projects list
//   RESEND_API_KEY            optional — falls back to config.resend_api_key like li-health / daily-report
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  injected by Supabase
import { sendResend } from '../_shared/resend.ts';
import { loadOnboardingData, buildChecklist } from '../_shared/onboarding-checklist.js';
import { renderReport, accountFrom } from '../_shared/onboarding-report-render.js';

const FROM = 'GC Radar <radar@gershon.ai>';
const DEFAULT_TO = 'olivier@gershonconsulting.com';
const MARK_OWNER = 'xTVW0K1qKi';
const MARK_KEY = 'onboarding_report_sent_week';
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
async function rest(base: string, key: string, path: string, init: RequestInit = {}) {
  const r = await fetch(`${base}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`rest ${r.status}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const get = (p: string) => rest(URL_, KEY, p);

async function resendKey(): Promise<string | null> {
  const env = Deno.env.get('RESEND_API_KEY'); if (env) return env;
  try { const r = await get(`config?key=eq.resend_api_key&value=neq.&select=owner_key,value`); const own = (r || []).find((x: any) => x.owner_key === MARK_OWNER) || (r || [])[0]; return own?.value ?? null; } catch { return null; }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  let body: any = {}; try { body = req.method === 'POST' ? await req.json() : {}; } catch { body = {}; }
  const expected = Deno.env.get('ONBOARDING_REPORT_SECRET');
  const secret = String(body.secret ?? url.searchParams.get('secret') ?? '');
  if (!expected || secret !== expected) return json({ error: 'forbidden' }, 403);
  const dry = body.dry === true || url.searchParams.get('dry') === '1';
  const now = Date.now();

  const users = (await get('users?select=owner_key,display_name,email,status&order=display_name.asc')) || [];
  const active = users.filter((u: any) => u.status !== 'suspended' && u.status !== 'pending');
  const skipped = users.filter((u: any) => u.status === 'suspended').map((u: any) => u.display_name || u.owner_key);

  let registry: any[] = [], projects: any[] = [];
  const tUrl = Deno.env.get('TASK_SUPABASE_URL'), tKey = Deno.env.get('TASK_SERVICE_KEY');
  if (tUrl && tKey) {
    try { registry = (await rest(tUrl, tKey, 'client_registry?select=client_no,company,radar_owner')) || []; } catch { registry = []; }
    try { projects = (await rest(tUrl, tKey, 'projects?select=id,company_name,status&order=updated_at.desc&limit=500')) || []; } catch { projects = []; }
  }

  const accounts = [];
  for (const u of active) {
    const data = await loadOnboardingData(get, u.owner_key);
    accounts.push(accountFrom(u, buildChecklist(data, now), registry, projects));
  }
  const rep = renderReport(accounts, { nowMs: now, skipped });
  const to = String(body.to || Deno.env.get('ONBOARDING_REPORT_TO') || DEFAULT_TO).split(',').map((s) => s.trim()).filter(Boolean);
  if (dry) return json({ dry: true, to, ...rep, task_links: !!(tUrl && tKey) });

  // once per ISO week unless force
  if (!body.force) {
    try { const m = await get(`config?owner_key=eq.${MARK_OWNER}&key=eq.${MARK_KEY}&select=value&limit=1`); if (m && m[0] && m[0].value === rep.week) return json({ skipped: 'already sent', week: rep.week }); } catch { /* send anyway */ }
  }
  const key = await resendKey();
  if (!key) return json({ error: 'no Resend key' }, 500);
  const res = await sendResend(key, { from: FROM, to, subject: rep.subject, html: rep.html, text: rep.text }, { idempotencyKey: `onboarding-report:${rep.week}:${to.join(',')}`, label: 'onboarding-report' });
  if (res.ok) {
    try { await rest(URL_, KEY, 'config?on_conflict=owner_key,key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ owner_key: MARK_OWNER, key: MARK_KEY, value: rep.week, updated_at: new Date().toISOString() }]) }); } catch { /* marker only */ }
  }
  return json({ sent: res.ok, status: res.status, week: rep.week, to, subject: rep.subject, accounts: rep.accounts, missing_items: rep.missingItems });
});
