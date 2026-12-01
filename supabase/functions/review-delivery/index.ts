import { sendResend } from '../_shared/resend.ts';
import { sameSecret } from '../review-report/auth.ts';
import { listReportUsers, loadReportAccount, loadReportAccounts, read } from '../review-report/data.ts';
import { renderReport, reportWindow } from '../review-report/model.ts';

// Fixed pilot addressee; no request, account or config row can replace it.
const TO = 'olivier@gershonconsulting.com';
const FROM = 'GC Radar <radar@gershon.ai>';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});
type Mode = 'daily' | 'weekly';
type Slot = { p_mode: Mode; p_through: string; p_owner_slot: string; p_claim: string };
type DeliveryResult = 'sent' | 'skipped' | 'held' | 'error';

async function deliver(mode: Mode, date: string, owner: string, rendered: { subject: string; html: string }, key: string): Promise<DeliveryResult> {
  const slot: Slot = { p_mode: mode, p_through: date, p_owner_slot: owner, p_claim: crypto.randomUUID() };
  try {
    // A lost/unknown claim response cannot trigger a send. Do not steal or expire claims.
    const won = await read('rpc/radar_claim_review_delivery', slot);
    if (won === false) return 'skipped';
    if (won !== true) return 'error';
  } catch { return 'error'; }

  const idempotencyKey = 'radar-review/' + mode + '/' + date + '/' + owner;
  let providerId: string | null = null;
  try {
    const result = await sendResend(key, {
      from: FROM, to: [TO], subject: rendered.subject.replace(/[\r\n]+/g, ' '), html: rendered.html
    }, { idempotencyKey, label: 'radar-review' });
    if (result.ok && result.id) providerId = result.id;
  } catch { /* ambiguous provider outcome: persist held if possible; leave claim intact otherwise */ }

  try {
    const finished = await read('rpc/radar_finish_review_delivery', {
      ...slot, p_status: providerId ? 'sent' : 'held', p_provider_id: providerId
    });
    return finished === true && providerId ? 'sent' : 'held';
  } catch { return 'held'; }
}

export async function handler(request: Request, now = new Date()) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const secret = Deno.env.get('RADAR_REVIEW_DELIVERY_SECRET');
  const key = Deno.env.get('RESEND_API_KEY');
  if (Deno.env.get('RADAR_REVIEW_DELIVERY_ENABLED') !== '1' || !secret || secret.length < 32 || !key) {
    return json({ error: 'internal report delivery is disabled or not configured' }, 503);
  }
  if (!sameSecret(request.headers.get('x-radar-delivery-secret') || '', secret)) return json({ error: 'unauthorized' }, 401);

  let mode: Mode;
  try {
    const input = await request.json();
    if (!input || (input.mode !== 'daily' && input.mode !== 'weekly') || Object.keys(input).length !== 1) throw new Error();
    mode = input.mode;
  } catch { return json({ error: 'expected daily or weekly mode, with no overrides' }, 400); }

  const win = reportWindow(mode, now);
  const results = { sent: 0, skipped: 0, held: 0, error: 0 };
  try {
    if (mode === 'weekly') {
      const accounts = await loadReportAccounts('weekly', win);
      if (!accounts.length) return json({ error: 'no registered report accounts' }, 502);
      results[await deliver(mode, win.end, 'master', renderReport(mode, accounts, win.days), key)]++;
    } else {
      const users = await listReportUsers();
      if (!users.length) return json({ error: 'no registered report accounts' }, 502);
      for (const user of users) {
        try {
          const account = await loadReportAccount(user, 'daily', win);
          results[await deliver(mode, win.end, 'account:' + user.owner_key, renderReport(mode, [account], win.days), key)]++;
        } catch { results.error++; }
      }
    }
  } catch { return json({ error: 'could not verify complete report data', periodEnd: win.end }, 502); }
  return json({ mode, periodEnd: win.end, ...results }, results.error || results.held ? 502 : 200);
}

Deno.serve((request: Request) => handler(request));
