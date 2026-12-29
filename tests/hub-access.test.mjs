// node --experimental-strip-types tests/hub-access.test.mjs - who may read or write what (2026-12-24, v1.32.0)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { sign } from '../functions/_lib/session.js';

const SERVER = 'test-server-secret-0123456789abcdef0123';
const SESSION_SECRET = 'session-secret';
let handler, writes = [], team = [], status = 'active', dbDown = false;
const handlers = {};
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://pkzeeqehwmtnqxdpdesl.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) }, serve: f => { handler = f; } };
const CONFIG = [['botdog_api_key', 'BOTDOG-SECRET'], ['resend_api_key', 'RESEND-SECRET'], ['pappers_api_key', 'PAPPERS-SECRET'],
  ['limit_pages_per_day', '20'], ['bridge_invites', 'on'], ['salesnav_search_template', 'tpl'], ['report_email', 'x@y.z']];
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  const fn = url.match(/\/functions\/v1\/([a-z-]+)/);
  if (fn) return handlers[fn[1]](new Request(url, o));
  if (dbDown) throw new Error('db down');
  if (url.includes('/rpc/radar_server_secret_ok')) return Response.json(JSON.parse(o.body).p === SERVER);
  if (url.includes('/rpc/radar_server_secret')) return Response.json(SERVER);
  if (o.method && o.method !== 'GET') { writes.push({ url, body: o.body }); return new Response(null, { status: 204 }); }
  if (url.includes('merged_into_owner_key') || url.includes('ext_token_required')) return Response.json([]);
  if (url.includes('key=eq.team_members')) return Response.json([{ value: JSON.stringify(team) }]);
  if (url.includes('/config?')) return Response.json([...CONFIG, ['team_members', JSON.stringify([{ token: 'INVITE-TOKEN' }])]].map(([key, value]) => ({ key, value })));
  if (o.headers?.Prefer === 'count=exact') return new Response('[]', { headers: { 'content-range': '*/0' } });
  if (url.includes('/targets?')) return Response.json([{ lead_id: 'L1', first_name: 'Ann', last_name: 'Private', linkedin_url: 'https://www.linkedin.com/in/ann' }]);
  if (url.includes('/users?')) return Response.json([{ owner_key: url.match(/owner_key=eq\.([^&]+)/)?.[1] || 'OWNERAAAAA', status, email: 'user@private.test' }]);
  if (url.includes('/bridge_health?')) return Response.json([{ name: 'B', targets: 1, verdict: 'productive', source: 'S' }]);
  return Response.json([]);
};
for (const f of ['hub', 'bridge-health', 'release-upload']) { await import(`../supabase/functions/${f}/index.ts`); handlers[f] = handler; }
const hub = (q, h = {}) => handlers.hub(new Request('https://fn.test/hub?' + q, { headers: h })).then(r => r.text());
const post = (b, h = {}) => handlers.hub(new Request('https://fn.test/hub', { method: 'POST', body: JSON.stringify(b), headers: h }));
const LEAK = /SECRET|Private|INVITE-TOKEN|private\.test|linkedin\.com\/in/;

// 1. Supabase hub without the server secret
for (const q of ['', 'owner=OWNERAAAAA', 'action=getUsers', 'action=getUsers&owner=OWNERAAAAA', 'owner=OWNERAAAAA&action=getConfig', 'owner=OWNERAAAAA&action=keyStatus', 'owner=OWNERAAAAA&action=botdogStatus']) {
  assert(!LEAK.test(await hub(q)), 'leak on ' + q);
  assert(!LEAK.test(await hub(q, { origin: 'https://radar.gershon.ai', referer: 'https://radar.gershon.ai/app' })), 'a claimed origin opens nothing: ' + q);
}
assert.match(await hub('owner=OWNERAAAAA'), /"lead_id":"L1"/, 'the extension still gets the known lead ids');
const ext = await hub('owner=OWNERAAAAA&action=getConfig');
assert.match(ext, /limit_pages_per_day/); assert.match(ext, /bridge_invites/); assert.match(ext, /salesnav_search_template/); assert(!/api_key|report_email/.test(ext));
assert.match(await hub('owner=OWNERAAAAA&action=getUsers'), /sign in/);
assert.equal((await handlers.hub(new Request('https://fn.test/hub?action=getUsers', { headers: { 'x-radar-server': 'wrong-wrong-wrong-wrong-wrong-wrong' } }))).status, 401);

// 2. what the extension's public value may write
const EXT = execFileSync('unzip', ['-p', new URL('../app/radar-extension-v1.19.3.zip', import.meta.url).pathname, '*sync-core.js'], { encoding: 'utf8', maxBuffer: 1e7 }).match(/const INGEST_SECRET = '([^']+)'/)[1]; // still installed on desktops
for (const action of ['setConfig', 'deleteBridge', 'pushTargetsAll', 'pushTargets', 'inviteUser', 'testKeys', 'addSource', 'setExcluded']) {
  writes = [];
  assert.equal((await post({ secret: EXT, owner: 'OWNERAAAAA', action, botdog_api_key: 'x', urn: 'u', name: 'n' })).status, 403, action);
  assert.equal(writes.length, 0, action);
}
for (const b of [{ action: 'pushLog', log: [] }, { action: 'setBridgeActive', urn: 'u', active: true }, { leads: [{ lead_id: 'L2' }] }, { action: 'setTargetUrls', urls: [] }]) assert.equal((await post({ secret: EXT, owner: 'OWNERAAAAA', ...b })).status, 200);
assert.equal((await post({ secret: 'nope', owner: 'OWNERAAAAA', action: 'pushLog' })).status, 401);
// every action the extension source sends is still accepted
const src = readdirSync(new URL('../salesnav-radar-extension/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => readFileSync(new URL('../salesnav-radar-extension/' + f, import.meta.url), 'utf8')).join('\n');
const sent = new Set([...src.matchAll(/JSON\.stringify\(\{ action: '([A-Za-z]+)'|const body = \{ action: '([A-Za-z]+)'/g)].map(m => m[1] || m[2]).concat([...src.matchAll(/markAction: *'([A-Za-z]+)'/g)].map(m => m[1])));
assert(sent.size >= 9, 'found the extension actions');
const allowed = readFileSync(new URL('../supabase/functions/hub/index.ts', import.meta.url), 'utf8').match(/EXT_POST = new Set\(\[([^\]]+)/)[1];
for (const a of sent) assert(allowed.includes(`'${a}'`), 'extension action blocked: ' + a);
const reads = new Set([...src.matchAll(/fetchHubJsonp\('([A-Za-z]*)'/g)].map(m => m[1]).concat([...src.matchAll(/pendingAction: *'([A-Za-z]+)'/g)].map(m => m[1])));
const readsOk = readFileSync(new URL('../supabase/functions/hub/index.ts', import.meta.url), 'utf8').match(/EXT_GET = new Set\(\[([^\]]+)/)[1];
for (const a of reads) assert(readsOk.includes(`'${a}'`), 'extension read blocked: ' + a);

// 3. bridge-health and release-upload need the server secret
assert.equal((await handlers['bridge-health'](new Request('https://fn.test/bridge-health?owner=OWNERAAAAA'))).status, 401);
assert.equal((await handlers['release-upload'](new Request('https://fn.test/r', { method: 'POST', headers: { 'x-radar-secret': EXT, 'x-file': 'latest.json' }, body: '{"version":"9.9.9"}' }))).status, 401);

// 4. the web app proxy
const proxy = await import('../functions/api/hub/[[path]].js');
const health = await import('../functions/api/bridge-health.js');
const env = { SUPABASE_SERVICE_KEY: 'k', SESSION_SECRET };
const cookie = async (s, key = SESSION_SECRET) => ({ Cookie: 'radar_session=' + await sign(s, key) });
const call = async (q, headers = {}, body) => proxy.onRequest({ env, request: new Request('https://radar.gershon.ai/api/hub' + q, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers }) });
const me = await cookie({ sub: 's1', owner_key: 'OWNERAAAAA' });
for (const q of ['', '?action=getConfig', '?action=keyStatus', '?action=getUsers', '?action=getConfig&secret=' + EXT, '?owner=OWNERAAAAA']) {
  const r = await call(q); assert.equal(r.status, 401, q); assert(!LEAK.test(await r.text()), q);
}
assert.equal((await call('', await cookie({ sub: 's1', owner_key: 'OWNERAAAAA' }, 'other-key'))).status, 401, 'forged cookie');
const list = await (await call('?callback=_cb', me)).text();
assert.match(list, /^_cb\(/); assert.match(list, /Private/, 'the owner still sees prospects');
const cfg = await (await call('?action=getConfig', me)).text();
assert.match(cfg, /"botdog_api_key":"set"/); assert(!/BOTDOG-SECRET|RESEND-SECRET|PAPPERS-SECRET|INVITE-TOKEN/.test(cfg), 'stored keys are masked for everyone');
assert.equal((await call('?action=getUsers', me)).status, 400);
assert.match(await (await call('?callback=alert(1)//', me)).text(), /^_cb\(/, 'callback name is checked');
writes = [];
assert.equal((await call('', me, { action: 'deleteBridge', urn: 'u', owner: 'SOMEONEELSE' })).status, 200);
assert(writes.every(w => w.url.includes('OWNERAAAAA') && !w.url.includes('SOMEONEELSE')), 'the account comes from the session only');
assert.equal((await call('', me, { action: 'pushTargetsAll' })).status, 403);
writes = [];
assert.equal((await call('', me, { action: 'setConfig', resend_api_key: 'BROWSER-RESEND', pappers_api_key: 'BROWSER-PAPPERS', botdog_api_key: 'BROWSER-BOTDOG' })).status, 200);
assert.match(JSON.stringify(writes), /BROWSER-BOTDOG/, 'the Botdog key can still be saved');
assert(!/BROWSER-RESEND|BROWSER-PAPPERS/.test(JSON.stringify(writes)), 'Resend is a shared server key, Pappers is gone');
assert.equal((await call('', { ...me, Origin: 'https://evil.test' }, { action: 'deleteBridge', urn: 'u' })).status, 403);
team = [{ id: 'm', email: 'v@x.co', sub: 's2', role: 'viewer', token: 't' }];
const viewer = await cookie({ sub: 's2', email: 'v@x.co', owner_key: 'OWNERAAAAA', role: 'viewer' });
assert.equal((await call('', viewer, { action: 'deleteBridge', urn: 'u' })).status, 403);
assert.equal((await call('', viewer)).status, 200);
team = []; assert.equal((await call('', viewer)).status, 401, 'removed member');
status = 'suspended'; assert.equal((await call('', me)).status, 401, 'suspended account'); status = 'active';
dbDown = true; assert.equal((await call('', me)).status, 401, 'database down = closed'); dbDown = false;
assert.equal((await health.onRequestGet({ env, request: new Request('https://radar.gershon.ai/api/bridge-health') })).status, 401);
assert.equal((await (await health.onRequestGet({ env, request: new Request('https://radar.gershon.ai/api/bridge-health', { headers: me }) })).json()).total, 1);

// 5. nothing the browser downloads contains the shared value or calls the hub directly
for (const f of readdirSync(new URL('../app/', import.meta.url)).filter(f => /\.(html|js)$/.test(f))) {
  const t = readFileSync(new URL('../app/' + f, import.meta.url), 'utf8');
  assert(!t.includes(EXT), 'shared value in app/' + f);
  if (f !== 'privacy.html') assert(!t.includes('supabase.co/functions/v1/hub'), 'direct hub call in app/' + f);
}
console.log('hub access: all checks pass');
