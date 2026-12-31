// tests/signup-notify.test.mjs - the "new registration" email (Supabase edge function signup-notify).
// Run: node --experimental-strip-types tests/signup-notify.test.mjs   (Deno and fetch are stubbed: no network, no email)
import assert from 'node:assert/strict';

const SECRET = 'test-server-secret-0123456789abcdef0123';
let handler = null; const mails = [];
globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'k', RESEND_API_KEY: 'r' }[k]) }, serve: (h) => { handler = h; } };
const user = { id: 'u1', display_name: 'Nia <New>', email: 'nia@acme.io', owner_key: 'abc', status: 'active', created_at: '2026-12-31T02:00:00Z' };
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('/rpc/radar_server_secret_ok')) return Response.json(JSON.parse(opts.body).p === SECRET);
  if (u.startsWith('https://api.resend.com/')) { mails.push(JSON.parse(opts.body)); return Response.json({ id: 'm' }); }
  if (u.includes('/users?select=id')) return new Response('[]', { headers: { 'content-range': '0-0/22' } });
  if (u.includes('/users?id=')) return Response.json([user]);
  return Response.json([]);
};
const { signupSubject } = await import('../supabase/functions/signup-notify/index.ts');
const post = (body) => handler(new Request('https://f.test/', { method: 'POST', body: JSON.stringify(body) }));

assert.equal(signupSubject(user), 'Radar by Gershon.AI - acme.io - New registration - Nia <New>');
assert.equal(signupSubject({ display_name: 'Ana', email: 'ana@gmail.com' }), 'Radar by Gershon.AI - Unknown company - New registration - Ana');
assert.equal(signupSubject({ owner_key: 'abc' }), 'Radar by Gershon.AI - Unknown company - New registration - abc');

assert.equal((await post({ user_id: 'u1' })).status, 401);
assert.equal(mails.length, 0, 'nothing is sent without the server secret');

const r = await post({ secret: SECRET, user_id: 'u1' });
assert.equal((await r.json()).ok, true);
assert.equal(mails.length, 1);
assert.deepEqual(mails[0].to, ['report@gershonconsulting.com']);
assert.equal(mails[0].subject, signupSubject(user));
assert.ok(mails[0].html.includes('Nia &lt;New&gt;') && mails[0].html.includes('https://radar.gershon.ai/admin'));
console.log('signup-notify: all checks passed');
