// tests/monthly-report.test.mjs - monthly-report v1.1 (2026-12-02): one send per month, no test accounts.
// Run: node --experimental-strip-types --test tests/monthly-report.test.mjs   (no network, no email)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { isTestAccount } from '../supabase/functions/_shared/test-accounts.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let handler = null;
globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'k', RESEND_API_KEY: 'rk' }[k]) }, serve: (h) => { handler = h; } };

let cfg, sends, resendReply, accounts;
const acct = (name, email, key, n) => ({ name, email, owner_key: key, new_p: n, prev_p: 0, total_p: n, daily_new: { 3: n }, daily_runs: { 3: 1 }, ext: '1.19.0', top_br: [] });
globalThis.fetch = async (url, opts = {}) => {
  if (String(url).includes('/rpc/radar_server_secret_ok')) return Response.json(JSON.parse(opts.body).p === 'test-server-secret-0123456789abcdef0123');
  const u = String(url);
  const ok = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('api.resend.com')) { sends.push({ key: opts.headers['Idempotency-Key'], body: JSON.parse(opts.body) }); return resendReply(); }
  const p = u.slice('https://sb.test/rest/v1/'.length);
  if (p === 'rpc/radar_monthly_stats') return ok({ latest_ext: '1.19.0', report_email: 'report@gershonconsulting.com', accounts });
  if (p.startsWith('config?owner_key=')) { const m = p.match(/owner_key=eq\.([^&]+)&key=eq\.([^&]+)/); const v = cfg[decodeURIComponent(m[1]) + '|' + m[2]]; return ok(v ? [{ value: v }] : []); }
  if (p === 'config') { for (const r of JSON.parse(opts.body)) cfg[r.owner_key + '|' + r.key] = r.value; return ok(null); }
  if (p === 'activity_log') return ok(null);
  throw new Error('unhandled ' + p);
};
const mod = await import(pathToFileURL(path.join(root, 'supabase/functions/monthly-report/index.ts')).href);
const call = async (qs = '') => (await handler(new Request(`https://fn.test/monthly-report?secret=test-server-secret-0123456789abcdef0123&month=2026-11${qs}`))).json();
const fresh = () => { cfg = {}; sends = []; resendReply = () => new Response('{"id":"e1"}', { status: 200 }); accounts = [acct('Olivier Attia', 'o@example.test', 'xTVW0K1qKi', 500), acct('zzTestPrio1', 'zz@example.test', 'zzkey', 2600)]; };

test('isTestAccount', () => {
  for (const n of ['zzTestPrio1', 'ZZ old', 'Test', 'Test account', 'test_user', 'Test 2']) assert.equal(isTestAccount(n), true, n);
  assert.equal(isTestAccount('Olivier', 'zz.qa@x.com'), true);
  assert.equal(isTestAccount('Olivier', 'test@x.com'), true);
  for (const n of ['Olivier Attia', 'Testa Rossa', 'Tester Inc', 'Contest']) assert.equal(isTestAccount(n, 'a@b.com'), false, n);
  assert.equal(isTestAccount(null, undefined, ''), false);
});

test('test accounts are excluded from the monthly estate totals and per-account mails', async () => {
  fresh();
  const j = await call();
  assert.equal(j.accounts, 1);
  assert.ok(sends.every((s) => !JSON.stringify(s.body).includes('zzTestPrio1')), 'no test account in any mail body or subject');
  assert.equal(sends.length, 2, 'estate + 1 account');
});

test('each mail carries monthly-<account>-<month> idempotency key; second run is skipped by the ledger', async () => {
  fresh();
  await call();
  assert.deepEqual(sends.map((s) => s.key).sort(), ['monthly-estate-2026-11', 'monthly-xTVW0K1qKi-2026-11']);
  sends.length = 0;
  const j = await call();
  assert.equal(sends.length, 0, 'ledger: month already sent');
  assert.ok(j.deliveries.every((d) => /already sent/.test(d.skipped)));
});

test('lost ledger + second cron fire: Resend 409 = already sent, no second mail, ledger repaired', async () => {
  fresh();
  resendReply = () => new Response('{"name":"invalid_idempotent_request","message":"different payload"}', { status: 409 });
  const j = await call();
  assert.ok(j.deliveries.every((d) => /already sent .*idempotency/.test(d.skipped) && !d.error), JSON.stringify(j.deliveries));
  assert.equal(cfg['xTVW0K1qKi|monthly_estate_sent_for'], '2026-11');
  assert.equal(cfg['xTVW0K1qKi|monthly_report_sent_for'], '2026-11');
});

test('?force=1 and ?to= are deliberate re-sends with a fresh key', async () => {
  fresh();
  await call('&force=1');
  assert.ok(sends.every((s) => !/^monthly-/.test(s.key)));
  sends.length = 0;
  await call('&force=1&to=me@example.test');
  assert.ok(sends.every((s) => !/^monthly-/.test(s.key)));
});
