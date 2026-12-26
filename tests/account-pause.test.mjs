// node --experimental-strip-types tests/account-pause.test.mjs - a paused LinkedIn account does nothing (2026-12-26)
// Real hub and gate handlers, real limits.js; only the database and the shared gate are stubs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const { effectiveLimits } = createRequire(import.meta.url)('../salesnav-radar-extension/limits.js');

const OPEN = 'OPENAAAAAA', PAUSED = 'PAUSEDAAAA', RESTRICTED = 'RESTRICTED', LIST = 'https://www.linkedin.com/sales/lists/people/123';
let handler, gateDown = false, enforce = 'false', gateCalls = [], config = [];
const handlers = {}, SERVER = 'test-server-secret-0123456789abcdef0123';
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://pkzeeqehwmtnqxdpdesl.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) }, serve: f => { handler = f; } };
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (url.includes('linkedin-gate/check')) {
    if (gateDown) throw new Error('gate down');
    const b = JSON.parse(o.body); gateCalls.push(b);
    const s = b.account.endsWith(PAUSED) ? 'paused' : b.account.endsWith(RESTRICTED) ? 'restricted' : 'open';
    return Response.json(s === 'open' ? { allow: false, reason: 'account_daily_cap_spent', retry_after_seconds: 700, account_status: s } : { allow: false, reason: 'account_' + s, retry_after_seconds: 3600, account_status: s }, { status: 429 });
  }
  if (url.includes('/rpc/radar_server_secret_ok')) return Response.json(JSON.parse(o.body).p === SERVER);
  if (o.method && o.method !== 'GET') return new Response(null, { status: 204 });
  if (url.includes('key=eq.gate_enforce')) return Response.json([{ value: enforce }]);
  if (url.includes('merged_into_owner_key') || url.includes('ext_token_required') || url.includes('legacy_app_open')) return Response.json([]);
  if (url.includes('/config?')) return Response.json([['salesnav_list_url', LIST], ['salesnav_bridges_list_url', LIST], ['bridge_invites', 'on'], ['daily_lead_target', '10'], ...config].map(([key, value]) => ({ key, value })));
  if (o.headers?.Prefer === 'count=exact') return new Response('[]', { headers: { 'content-range': '0-0/7' } });
  if (url.includes('/targets?')) return Response.json([{ id: 1, lead_id: 'L1' }]);
  if (url.includes('/bridges?')) return Response.json([{ id: 1, urn: 'ACwAAA', connection: '2nd' }]);
  return Response.json([]);
};
for (const f of ['hub', 'radar-gate']) { await import(`../supabase/functions/${f}/index.ts`); handlers[f] = handler; }
const hub = async (o, action, h = {}) => JSON.parse((await (await handlers.hub(new Request(`https://x.test/hub?owner=${o}&action=${action}`, { headers: h }))).text()).replace(/^_cb\(|\)$/g, ''));
const LEGACY = execFileSync('unzip', ['-p', new URL('../app/radar-extension-v1.19.3.zip', import.meta.url).pathname, '*sync-core.js'], { encoding: 'utf8', maxBuffer: 1e7 }).match(/const INGEST_SECRET = '([^']+)'/)[1];
const gate = (o, extra = {}) => handlers['radar-gate'](new Request('https://x.test/radar-gate', { method: 'POST', body: JSON.stringify({ owner: o, secret: LEGACY, gate_action: 'profile_view', ...extra }) })).then(r => r.json());

// 1. an open account keeps working exactly as before, daily volumes still lifted
let c = await hub(OPEN, 'getConfig');
assert.equal(c.limits_pause_until, undefined); assert.equal(c.bridge_invites, 'on'); assert.equal(effectiveLimits(c).paused, false);
assert.deepEqual((await hub(OPEN, 'salesnavPending')).lead_ids, ['L1']); assert.deepEqual((await hub(OPEN, 'salesnavBridgesPending')).urns, ['ACwAAA']);
let g = await gate(OPEN); assert.equal(g.allow, true); assert.equal(g.reason, 'gate_bypassed');
enforce = 'true'; assert.equal((await gate(OPEN)).allow, false, 'the volume switch still works'); enforce = 'false';
assert(gateCalls.filter(b => b.dry_run !== true).length === 2, 'the hub only asks, it never counts');

// 2. paused and restricted accounts: the installed extension stops its whole run, and nothing is handed out
for (const o of [PAUSED, RESTRICTED]) {
  c = await hub(o, 'getConfig');
  const e = effectiveLimits(c); assert.equal(e.paused, true, o); assert(Date.parse(e.pauseUntil) > Date.now() + 5.9 * 3600000);
  assert.equal(c.personas_collect, 'off'); assert.equal(c.bridge_invites, 'off');
  assert.deepEqual((await hub(o, 'salesnavPending')).lead_ids, []); assert.deepEqual((await hub(o, 'salesnavBridgesPending')).urns, []);
  for (const e2 of ['false', 'true']) { enforce = e2; g = await gate(o); assert.equal(g.allow, false, o + ' enforce=' + e2); assert.match(g.reason, /^account_(paused|restricted)$/); assert(g.retry_after_seconds >= 21600); }
  enforce = 'false';
}
config = [['limits_pause_until', '2099-01-01T00:00:00Z']]; assert.equal((await hub(PAUSED, 'getConfig')).limits_pause_until, '2099-01-01T00:00:00Z', 'a longer manual pause is kept');
config = [['limits_pause_until', '2026-11-16T13:00:00Z']]; assert.equal(effectiveLimits(await hub(PAUSED, 'getConfig')).paused, true, 'an old manual pause does not hide the gate pause'); config = [];

// 3. the published extension (1.19.3) obeys that same setting
const box = { module: { exports: {} } }; vm.runInNewContext(execFileSync('unzip', ['-p', new URL('../app/radar-extension-v1.19.3.zip', import.meta.url).pathname, '*limits.js'], { encoding: 'utf8' }), box);
assert.equal(box.module.exports.effectiveLimits(await hub(PAUSED, 'getConfig')).paused, true);

// 4. no answer from the gate = wait an hour; the web app still sees its own data
gateDown = true;
assert.equal(effectiveLimits(await hub(OPEN, 'getConfig')).paused, true); assert.deepEqual((await hub(OPEN, 'salesnavPending')).lead_ids, []);
assert.deepEqual((await hub(PAUSED, 'salesnavPending', { 'x-radar-server': SERVER })).lead_ids, ['L1']); gateDown = false;

// 5. the extension source asks before the two paths that had no check
const src = readFileSync(new URL('../salesnav-radar-extension/sync-core.js', import.meta.url), 'utf8');
for (const [fn, before] of [['async function runRecommendedLeads', "openScrapeTab('https://www.linkedin.com/sales/homepage')"], ['async function fileIntoSalesNavList', 'openScrapeTab(listUrl)']]) {
  const body = src.slice(src.indexOf(fn)); const ask = body.indexOf('await accountPaused('); assert(ask > 0 && ask < body.indexOf(before), fn);
}
console.log('account-pause: ok');
