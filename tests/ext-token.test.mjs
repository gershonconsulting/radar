// node --experimental-strip-types tests/ext-token.test.mjs - one key per account for the extension (1.20.0, app v1.34.0)
// Runs the REAL extension worker code against the REAL hub and gate handlers; only the database and Chrome are stubs.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { sign } from '../functions/_lib/session.js';

const A = 'OWNERAAAAA', B = 'OWNERBBBBB', SESSION_SECRET = 'session-secret';
const tokenFor = o => createHmac('sha256', 'vault').update('radar-ext:v1:' + o + ':1').digest('hex');
let handler, required = [], writes = [], dbDown = false, status = 'active', team = [];
const handlers = {};
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://pkzeeqehwmtnqxdpdesl.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) }, serve: f => { handler = f; } };
const net = async (url, o = {}) => {
  url = String(url);
  const fn = url.match(/\/functions\/v1\/(hub|radar-gate)/);
  if (fn) return handlers[fn[1]](new Request(url, o));
  if (url.includes('linkedin-gate/check')) return Response.json({ allow: true });
  if (dbDown) throw new Error('db down');
  if (url.includes('/rpc/radar_ext_token_ok')) { const b = JSON.parse(o.body); return Response.json(b.t === tokenFor(b.o)); }
  if (url.includes('/rpc/radar_ext_token')) return Response.json(tokenFor(JSON.parse(o.body).o));
  if (url.includes('/rpc/')) return Response.json(false);
  if (o.method && o.method !== 'GET') { writes.push({ url, body: o.body }); return new Response(null, { status: 204 }); }
  if (url.includes('ext_token_required')) return Response.json(required);
  if (url.includes('team_members')) return Response.json([{ value: JSON.stringify(team) }]);
  if (url.includes('/users?')) return Response.json([{ owner_key: A, status }]);
  if (url.includes('/sources?')) return Response.json([{ name: 'Source of ' + url.match(/owner_key=eq\.([^&]+)/)[1] }]);
  return Response.json([]);
};
globalThis.fetch = net;
for (const f of ['hub', 'radar-gate']) { await import(`../supabase/functions/${f}/index.ts`); handlers[f] = handler; }
const LEGACY = execFileSync('unzip', ['-p', new URL('../app/radar-extension-v1.19.3.zip', import.meta.url).pathname, '*sync-core.js'], { encoding: 'utf8', maxBuffer: 1e7 }).match(/const INGEST_SECRET = '([^']+)'/)[1];
const read = (o, h = {}) => handlers.hub(new Request(`https://x.test/hub?owner=${o}&action=getSources`, { headers: h })).then(r => r.text());
const post = (fn, b, h = {}) => handlers[fn](new Request('https://x.test/' + fn, { method: 'POST', headers: h, body: JSON.stringify(b) }));
const key = o => ({ 'x-radar-ext': tokenFor(o) });

// 1. a key opens its own account only
assert.match(await read(A, key(A)), /Source of OWNERAAAAA/);
for (const h of [key(B), { 'x-radar-ext': '' }, { 'x-radar-ext': 'x'.repeat(64) }]) {
  assert.match(await read(A, h), /ext_refused/);
  assert.equal((await post('hub', { owner: A, secret: LEGACY, action: 'pushLog', log: [] }, h)).status, 401, 'a wrong key is refused even with the old value');
  assert.equal((await post('radar-gate', { owner: A, secret: LEGACY }, h)).status, 401);
}
writes = [];
assert.equal((await post('hub', { owner: A, action: 'pushLog', log: [] }, key(A))).status, 200); assert.equal(writes.length, 1);
assert.equal((await post('hub', { owner: A, action: 'setConfig', botdog_api_key: 'x' }, key(A))).status, 403, 'the key gives collection only');
assert.equal((await post('radar-gate', { owner: A }, key(A))).status, 200);

// 2. installed 1.19.x keeps working until its account is switched, account by account
assert.match(await read(A), /Source of/); assert.equal((await post('hub', { owner: A, secret: LEGACY, action: 'pushLog', log: [] })).status, 200); assert.equal((await post('radar-gate', { owner: A, secret: LEGACY })).status, 200);
required = [{ owner_key: A, key: 'ext_token_required' }];
writes = [];
assert.match(await read(A), /ext_refused/); assert.equal((await post('hub', { owner: A, secret: LEGACY, leads: [{ lead_id: 'X' }] })).status, 401); assert.equal((await post('radar-gate', { owner: A, secret: LEGACY })).status, 401); assert.equal(writes.length, 0);
assert.match(await read(B), /Source of/, 'other accounts are not affected'); assert.match(await read(A, key(A)), /Source of/);
required = [{ owner_key: B, key: 'ext_token_required_all' }]; assert.match(await read(A), /Source of/, 'only the default account can switch everybody');
required = [{ owner_key: 'xTVW0K1qKi', key: 'ext_token_required_all' }]; assert.match(await read(A), /ext_refused/); assert.match(await read(B), /ext_refused/);
required = []; dbDown = true; assert.match(await read(A), /ext_refused/, 'database down = closed'); dbDown = false;

// 3. /api/ext-token: signed-in account holder only
const api = await import('../functions/api/ext-token.js');
const get = async (s, h = {}) => api.onRequestGet({ env: { SUPABASE_SERVICE_KEY: 'k', SESSION_SECRET }, request: new Request('https://radar.gershon.ai/api/ext-token', { headers: { ...(s ? { Cookie: 'radar_session=' + await sign(s, SESSION_SECRET) } : {}), ...h } }) });
assert.equal((await get(null)).status, 401);
const mine = await (await get({ sub: 's', owner_key: A })).json(); assert.deepEqual(mine, { ok: true, owner: A, token: tokenFor(A) });
assert.equal((await get({ sub: 's', owner_key: A }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
team = [{ id: 'm', email: 'v@x.co', sub: 's2', role: 'full', token: 't' }]; assert.equal((await get({ sub: 's2', email: 'v@x.co', owner_key: A, role: 'full' })).status, 403, 'team member');
status = 'suspended'; assert.equal((await get({ sub: 's', owner_key: A })).status, 401); status = 'active';

// 4. the extension itself
const dir = new URL('../salesnav-radar-extension/', import.meta.url);
assert(!readdirSync(dir).filter(f => f.endsWith('.js')).some(f => readFileSync(new URL(f, dir), 'utf8').includes(LEGACY)), 'no shared value in the extension');
let store = { radar_owner: A }, onMessage; const calls = [];
const chrome = { storage: { local: { get: async k => Object.fromEntries((Array.isArray(k) ? k : [k]).map(x => [x, store[x]])), set: async v => { Object.assign(store, v); } } },
  runtime: { id: 't', getManifest: () => ({ version: '1.20.0' }), getURL: f => f, onMessage: { addListener: f => { onMessage = f; } }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
  alarms: { onAlarm: { addListener() {} }, clear: async () => {}, create() {} }, tabs: {}, notifications: { create() {} }, scripting: {} };
const ctx = vm.createContext({ chrome, console: { log() {}, warn() {}, error() {} }, URL, Date, setTimeout, clearTimeout, fetch: async (u, o) => { calls.push({ u: String(u), o }); return net(u, o); } });
ctx.self = ctx; ctx.importScripts = (...f) => f.forEach(x => vm.runInContext(readFileSync(new URL(x, dir), 'utf8'), ctx));
ctx.importScripts('sync-core.js');
const run = c => vm.runInContext(c, ctx);
assert.equal((await run('runSync({})')).status, 'open-radar-app-first', 'updated but not linked: nothing is opened');
assert(!calls.some(c => /linkedin\.com/.test(c.u)), 'LinkedIn is not touched');
const relay = m => new Promise(r => onMessage({ action: 'setOwner', ...m }, {}, r));
await relay({ owner: A }); await relay({ owner: A, token: mine.token });
assert.equal(store.radar_ext_token, tokenFor(A));
assert.equal((await run("fetchHubJsonp('getSources')")).sources[0].name, 'Source of ' + A);
assert.equal((await run("gateAsk('salesnav_search_page', 1)")).allow, true);
writes = []; await run("clearDiscoverPending(['S'])"); assert.equal(writes.length, 1, 'writes are accepted with the key');
await relay({ owner: A }); assert.equal(store.radar_ext_token, tokenFor(A), 'same account keeps its key');
await relay({ owner: B }); assert.equal(store.radar_ext_token, '', 'another account never reuses it');
assert.equal((await run("fetchHubJsonp('getSources')")).ext_refused, true);
console.log('ext-token: all checks passed');
process.exit(0);
