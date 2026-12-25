import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
let handler;
let retired = true;
let unavailable = false;
const calls = [];
globalThis.Deno = {
  env: { get: k => ({ SUPABASE_URL: 'https://cleanup.test', SUPABASE_SERVICE_ROLE_KEY: 'test-key' }[k]) },
  serve: fn => { handler = fn; }
};
globalThis.fetch = async (url, options = {}) => {
  if (String(url).includes('ext_token_required')) return Response.json([]); // extension switch, tested in ext-token.test.mjs
  calls.push({ url: String(url), method: options.method || 'GET' });
  if (String(url).includes('key=eq.merged_into_owner_key')) {
    if (unavailable) throw new Error('database unavailable');
    return Response.json(retired ? [{ value: 'canonical-account' }] : []);
  }
  if (String(url).includes('/sources?')) return Response.json([{ name: 'Canonical source' }]);
  throw new Error('unexpected request ' + url);
};
await import('../supabase/functions/hub/index.ts');
const retiredRead = await handler(new Request('https://fn.test/hub?owner=legacy-account&action=getSources&callback=cb'));
assert.match(await retiredRead.text(), /account_retired/);
assert.equal(calls.length, 1, 'no client data read for a retired account');
const { readFileSync } = await import('node:fs');
const source = readFileSync(new URL('../supabase/functions/hub/index.ts', import.meta.url), 'utf8');
const testSecret = execFileSync('unzip', ['-p', new URL('../app/radar-extension-v1.19.3.zip', import.meta.url).pathname, '*sync-core.js'], { encoding: 'utf8', maxBuffer: 1e7 }).match(/const INGEST_SECRET = '([^']+)'/)[1]; // still installed on desktops
const retiredWrite = await handler(new Request('https://fn.test/hub', { method: 'POST', body: JSON.stringify({ owner: 'legacy-account', secret: testSecret, action: 'setBridgeActive', urn: 'bridge', active: true }) }));
assert.equal(retiredWrite.status, 409);
assert(!calls.some(c => c.method !== 'GET'), 'retired collector cannot mutate the database');
assert(!JSON.stringify(await retiredWrite.json()).includes('canonical-account'), 'do not expose or silently forward to another account');
calls.length = 0;
const badAuth = await handler(new Request('https://fn.test/hub', { method: 'POST', body: JSON.stringify({ owner: 'legacy-account', secret: 'wrong' }) }));
assert.equal(badAuth.status, 401);
assert.equal(calls.length, 0);
retired = false;
const active = await handler(new Request('https://fn.test/hub?owner=active-account&action=getSources'));
assert.match(await active.text(), /Canonical source/);
unavailable = true;
calls.length = 0;
const down = await handler(new Request('https://fn.test/hub?owner=active-account&action=getSources'));
assert.equal(down.status, 500, 'fail closed if retirement check cannot run');
assert.equal(calls.length, 1);
console.log('account cleanup: retired reads/writes blocked; active accounts preserved; authentication and outage guards pass');
