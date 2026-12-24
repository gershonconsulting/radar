// tests/daily-report-dedup.test.mjs - daily-report: no-run mails share the one-per-account-per-day guard; test accounts get no report (2026-12-02).
// Run: node --experimental-strip-types tests/daily-report-dedup.test.mjs   (Node 22+; no network, no email)
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OWNER = 'xTVW0K1qKi';

// ---- scenario (mutated per case) ----
let S;
function scenario(over = {}) {
  return {
    cfg: { latest_ext_version: '1.17.0', daily_lead_target: '20' },
    siteExt: '1.17.2',            // what /api/health returns as latest_ext (null = site down)
    day: {                        // radar_daily_stats for the reported day (shape of the 11-13 email)
      new_targets: 20, runs: 5, run_done: 3, saved: 29, best_saved: 29, found: 40, best_found: 40,
      listed: 12, ext_version: '1.17.2', by_version: [], avg7: 12, total_targets: 5384,
      bridges_never_scraped: 108, problems: [],
      by_bridge: [{ bridge: 'Veronique Denis-Pelliet', n: 11 }, { bridge: 'Bénédicte MAITRE', n: 9 }],
    },
    prev: { new_targets: 20, runs: 4 },
    date: '2026-11-13',
    byStart: {},                  // p_start ISO -> radar_daily_stats override (other days)
    ext: {},                      // v10: radar_ext_activity for the primary owner (the extension's own run log)
    ...over,
  };
}

let handler = null;
globalThis.Deno = {
  env: { get: (k) => ({ SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) },
  serve: (h) => { handler = h; },
};
const DAY_START = '2026-11-13T05:00:00.000Z';   // ET midnight, Nov 13 (EST, UTC-5)
globalThis.fetch = async (url, opts = {}) => {
  if (String(url).includes('/rpc/radar_server_secret_ok')) return Response.json(JSON.parse(opts.body).p === 'test-server-secret-0123456789abcdef0123');
  const u = String(url);
  const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u === 'https://radar.gershoncrm.com/api/health') {   // v10: site domain
    if (S.siteExt === null) throw new Error('network down');
    return ok({ platform: 'radar', version: '1.18.12', latest_ext: S.siteExt, status: 'green' });
  }
  if (u.includes('api.resend.com')) {
    if (!S.resend) throw new Error('dry run must not send email');
    return S.resend(opts);   // v10.3: non-dry cases record the Idempotency-Key
  }
  assert.ok(u.startsWith('https://sb.test/rest/v1/'), 'unexpected fetch ' + u);
  const p = u.slice('https://sb.test/rest/v1/'.length);
  if (p.startsWith('users?')) return ok(S.users || [{ owner_key: OWNER, email: 'report@example.test', display_name: 'Olivier Attia', is_admin: true, status: 'active' }]);
  if (p === 'config') return ok(null);   // markSentDay (best-effort)
  if (p.startsWith('config?select=owner_key,key,value')) return ok(Object.entries(S.cfg).map(([key, value]) => ({ owner_key: OWNER, key, value })));
  if (p.startsWith('config?')) return ok([]);
  if (p.startsWith('activity_log?select=log:')) return ok(S.logRows || []);   // v9.5 case 12: the day's raw log
  if (p.startsWith('gate_clients?') || p.startsWith('activity_log?')) return ok([]);
  if (p === 'rpc/radar_ext_activity') return ok([S.ext || {}]);   // v10
  if (p === 'rpc/radar_daily_stats') {
    const b = JSON.parse(opts.body);
    if (b.p_start === (S.dayStart || DAY_START)) return ok(S.day);
    return ok(S.byStart[b.p_start] || S.prev);
  }
  throw new Error('unhandled ' + p);
};

const mod = await import(pathToFileURL(path.join(root, 'supabase/functions/daily-report/index.ts')).href);
async function send(over, resend) {
  S = scenario({ ...over, resend });
  const res = await handler(new Request(`https://fn.test/daily-report?secret=test-server-secret-0123456789abcdef0123&date=${S.date}${over.qs || ''}`));
  return res.json();
}
const keys = [];
const okSend = (opts) => { keys.push(opts.headers['Idempotency-Key']); return new Response('{"id":"e1"}', { status: 200 }); };
const two = [
  { owner_key: OWNER, email: 'o@example.test', display_name: 'Olivier Attia', is_admin: true, status: 'active' },
  { owner_key: 'mrb4bdd3pi', email: 'm@example.test', display_name: 'Markus Bernasconi', is_admin: false, status: 'active' },
];
// ---- 20. v10.6 (b)+(a): the "did not run" / weekend "no run" mail is covered by the same one-per-account-per-day guard; test accounts get no report ----
{
  const idleDay = { new_targets: 0, runs: 0, saved: 0, total_targets: 5384, avg7: 12, last_run_at: '2026-11-13T19:20:24Z' };
  const sat = { date: '2026-11-14', dayStart: '2026-11-14T05:00:00.000Z', day: idleDay, byStart: { '2026-11-14T05:00:00.000Z': { runs: 0 } },
    cfg: { ...scenario().cfg, resend_api_key: 'rk' } };
  keys.length = 0;
  let j = await send({ ...sat, users: two }, okSend);
  assert.equal(j.sent, 2);
  assert.deepEqual(keys, [`radar-daily-report/${OWNER}/2026-11-14`, 'radar-daily-report/mrb4bdd3pi/2026-11-14'], 'weekend no-run mails carry the day key too');
  j = await send({ ...sat, users: two.slice(0, 1) }, () => new Response('{"name":"invalid_idempotent_request"}', { status: 409 }));
  assert.equal(j.sent, 0);
  assert.match(j.skipped[0].reason, /already sent for 2026-11-14/);
  const dnr = { date: '2026-11-13', day: { new_targets: 0, runs: 0, saved: 0, total_targets: 5300 }, cfg: { ...scenario().cfg, resend_api_key: 'rk' } };
  keys.length = 0;
  j = await send({ ...dnr, users: two.slice(0, 1) }, okSend);
  assert.deepEqual(keys, [`radar-daily-report/${OWNER}/2026-11-13`], 'weekday "did not run" mail carries the day key');
  keys.length = 0;
  j = await send({ ...scenario(), users: [...two.slice(0, 1), { owner_key: 'zzkey', email: 'zz@example.test', display_name: 'zzTestPrio1', is_admin: false, status: 'active' },
    { owner_key: 'tkey', email: 't@example.test', display_name: 'Test Account', is_admin: false, status: 'active' }], cfg: { ...scenario().cfg, resend_api_key: 'rk' } }, okSend);
  assert.equal(j.sent, 1, 'test accounts (zz…, Test…) get no daily report');
  assert.deepEqual(keys, [`radar-daily-report/${OWNER}/2026-11-13`]);
}

console.log('daily-report dedup: all assertions passed');
