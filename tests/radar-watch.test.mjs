// node --experimental-strip-types tests/radar-watch.test.mjs - Radar watch: who gets an email, when, and what restarts by itself (2026-12-29)
// No network, no database, no email. Real watch logic, email text and hub handler.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planWatch, problemOf } from '../supabase/functions/_shared/watch-logic.ts';
import { renderWatch, runWatch, WATCH_SQL, WATCH_TO } from '../supabase/functions/li-health/watch.ts';
import { SQL } from '../supabase/functions/li-health/report.ts';

const NOW = Date.parse('2026-12-29T21:00:00Z');   // Tuesday 4 PM New York
const ago = h => new Date(NOW - h * 3600000).toISOString();
const user = (o = {}) => ({ owner_key: 'AAAAAAAAAA', name: 'Amos Lee', sources: 5, last_run: ago(3), ext_state: null, pause_until: null, watch_state: null, ...o });
const gate = (o = {}) => ({ account_key: 'radar-AAAAAAAAAA', status: 'open', restricted_until: null, notes: '', updated_at: ago(500), ...o });
const warn = (h, status = '429') => ({ owner_key: 'AAAAAAAAAA', ts: ago(h), msg: 'linkedin:warning', status, hold_hours: '48' });
const one = (u, g, ev = [], now = NOW) => problemOf(user(u), g === null ? undefined : gate(g), ev, now);

// ---- one problem at a time
assert.equal(one(), null, 'running account');
let plan, p = one({ ext_state: JSON.stringify({ seen_at: ago(0.2), linkedin: 'out', since: ago(1) }) });
assert.equal(p.kind, 'signed_out'); assert.equal(p.person, true); assert.equal(p.since, ago(1));
p = one({}, {}, [warn(5)]); assert.equal(p.kind, 'refused'); assert.equal(p.person, false); assert.equal(p.restartAt, new Date(NOW + 43 * 3600000).toISOString());
assert.equal(one({}, {}, [warn(5, '401')]).person, true); assert.equal(one({}, {}, [warn(5, 'check page')]).person, true);
assert.equal(one({}, {}, [warn(60)]), null, 'after 48 hours the refusal is over');

// ---- our own pause ends by itself, and only our own pause
p = one({}, { status: 'paused', updated_at: ago(10) }); assert.equal(p.kind, 'paused'); assert.equal(p.reopen, false); assert.equal(p.restartAt, new Date(NOW + 38 * 3600000).toISOString());
assert.equal(one({}, { status: 'paused', updated_at: ago(49) }).reopen, true);
for (const [g, ev, why] of [
  [{ status: 'paused', updated_at: ago(900) }, [warn(144, '403')], 'LinkedIn refused 6 days ago (Brone)'],
  [{ status: 'paused', updated_at: ago(900), notes: 'Do not reopen until the user confirms' }, [], 'a 401 pause'],
  [{ status: 'restricted', updated_at: ago(900) }, [], 'restricted']]) {
  p = one({}, g, ev); assert.equal(p.kind, 'paused', why); assert(!p.reopen, why); assert.equal(p.person, true, why); assert.equal(p.restartAt, null);
}
p = one({}, { restricted_until: new Date(NOW + 3600000).toISOString() }); assert.equal(p.person, false); assert(!p.reopen); assert.equal(p.restartAt, new Date(NOW + 3600000).toISOString());
assert.equal(one({ pause_until: '2026-11-16T13:00:00Z' }), null, 'an old end date is over');
assert.equal(one({ sources: 0 }, { status: 'paused' }), null, 'an account without sources has nothing to run');

plan = planWatch([user()], [gate({ status: 'paused', updated_at: ago(900) })], [warn(144, '403')], NOW);
const later = planWatch([user({ last_run: ago(-24 * 40 + 3), watch_state: JSON.stringify(plan.states.AAAAAAAAAA) })], [gate({ status: 'paused', updated_at: ago(900) })], [], NOW + 40 * 24 * 3600000);
assert.equal(later.reopen.length, 0, 'waiting longer than 30 days does not reopen an account that LinkedIn refused'); assert.equal(later.notices[0].type, 'reminder');

// ---- cut off, silent, not collecting
const cut = { owner_key: 'AAAAAAAAAA', ts: ago(2), msg: 'run:interrupted', next: 'gave-up-today' };
assert.equal(one({ last_run: ago(2) }, {}, [cut]).kind, 'cut'); assert.equal(one({ last_run: ago(1) }, {}, [cut]), null, 'ran again after it');
assert.equal(one({ last_run: ago(2) }, {}, [{ ...cut, next: 'retry' }]), null, 'a retry is not an alert');
assert.equal(one({ last_run: ago(31) }).kind, 'silent'); assert.equal(one({ last_run: ago(29) }), null);
assert.equal(one({ last_run: ago(31), ext_state: JSON.stringify({ seen_at: ago(0.3), linkedin: 'in' }) }).kind, 'norun');
assert.equal(one({ last_run: '2026-12-25T21:00:00Z' }, {}, [], Date.parse('2026-12-28T21:00:00Z')), null, 'a weekend is not silence');
assert.equal(one({ last_run: '2026-12-24T19:24:34Z' }).kind, 'silent', "Olivier's account, unnoticed since December 24");
assert.equal(one({ last_run: null }), null, 'never set up'); assert.equal(one({ last_run: ago(70) }, {}, [warn(70)]), null, 'just out of a 48 hour wait');

// ---- one email per stop, a reminder each working day, one when it works again
const g = [gate()], bad = { last_run: ago(40) };
plan = planWatch([user(bad)], g, [], NOW); assert.deepEqual(plan.notices.map(n => n.type), ['stopped']);
const st = JSON.stringify(plan.states.AAAAAAAAAA);
assert.equal(planWatch([user({ ...bad, watch_state: st })], g, [], NOW + 600000).notices.length, 0, 'not told twice');
assert.deepEqual(planWatch([user({ ...bad, watch_state: st })], g, [], NOW + 25 * 3600000).notices.map(n => n.type), ['reminder']);
plan = planWatch([user({ last_run: new Date(NOW + 3600000).toISOString(), watch_state: st })], g, [], NOW + 2 * 3600000);
assert.deepEqual(plan.notices.map(n => n.type), ['running']); assert.equal(plan.states.AAAAAAAAAA, null);
const waiting = JSON.stringify({ kind: 'refused', key: 'refused:x', since: ago(50), restartAt: ago(2), sentAt: ago(50) });
assert.equal(planWatch([user({ last_run: ago(50), watch_state: waiting })], g, [warn(50)], NOW).notices.length, 0, 'not "running again" before a run');
assert.equal(planWatch([user({ last_run: ago(1), watch_state: waiting })], g, [], NOW).notices[0].type, 'running');

// ---- whole job
const world = (users, gates, events = [], fail = {}) => {
  const w = { mails: [], cfg: [], gate: [] };
  w.d = { now: () => NOW, dry: false,
    radar: async (q, a) => q === WATCH_SQL.users ? users : q === WATCH_SQL.events ? events : q === SQL.configSet ? (w.cfg.push(a), []) : q === SQL.configGet ? [] : assert.fail(q),
    gate: async (q, a) => { if (fail.gate) throw new Error('HTTP 500'); if (q === SQL.gateAccounts11) return gates; assert.equal(q, SQL.reopen); w.gate.push(a); return [{ account_key: a[0] }]; },
    send: async (m, k) => { w.mails.push({ ...m, k }); return fail.mail ? { ok: false, error: 'x' } : { ok: true, id: '1' }; } };
  return w;
};
let w = world([user()], [gate()]); assert.equal((await runWatch(w.d)).sent, false); assert.equal(w.mails.length + w.cfg.length + w.gate.length, 0, 'all well = nothing');
w = world([user({ name: 'Amos Lee' })], [gate({ status: 'paused', updated_at: ago(72) })]); await runWatch(w.d);
assert.equal(w.gate.length, 1); assert.equal(w.gate[0][0], 'radar-AAAAAAAAAA'); assert.equal(w.mails.length, 1);
assert.deepEqual(w.mails[0].to, WATCH_TO); assert(WATCH_TO.every(x => x.endsWith('@gershonconsulting.com')), 'our team only');
assert.match(w.mails[0].subject, /^Radar by Gershon\.AI - Meteor Biotech - Radar stopped - Amos Lee · ⚠ paused by our own brake$/);
w = world([user({ name: 'Brone Lenkeviciute (Valos)' })], [gate({ status: 'paused', updated_at: ago(900) })], [warn(148, '403')]); await runWatch(w.d);
assert.equal(w.gate.length, 0, 'an account that LinkedIn refused is never reopened'); assert.match(w.mails[0].html, /will not restart by itself/);
w = world([user(bad)], [gate()], [], { mail: true }); assert.equal((await runWatch(w.d)).sent, false); assert.equal(w.cfg.length, 0, 'email failed: tried again next time');
w = world([user()], [], [], { gate: true }); await runWatch(w.d); assert.equal(w.mails.length, 1, 'a broken check is told'); assert.match(w.mails[0].html, /gate did not answer/);
w = world([user(bad)], [gate({ status: 'paused', updated_at: ago(72) })]); w.d.dry = true; const dry = await runWatch(w.d); assert.equal(dry.dry, true); assert.equal(w.mails.length + w.cfg.length + w.gate.length, 0, 'dry changes nothing');
assert(!/<script/.test(renderWatch([{ type: 'stopped', user: user({ name: '<script>x' }), problem: one({ last_run: ago(40) }), was: null }]).html));

// ---- the gate side has the very same query, with its own guards
const bridge = readFileSync(new URL('../supabase/gate-functions/gate-bridge/index.ts', import.meta.url), 'utf8');
assert(bridge.includes('reopen: `' + SQL.reopen + '`'));
for (const guard of ["status='paused'", "interval '48 hours'", "!~* 'do not reopen'", 'least(daily_cap,80)', 'least(weekly_cap,400)']) assert(SQL.reopen.includes(guard), guard);

// ---- hub: the sign of life needs the account's own key and stores nothing else
const SERVER = 's'.repeat(40), KEY = 'b'.repeat(64); let writes = [], handler;
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://pkzeeqehwmtnqxdpdesl.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) }, serve: f => { handler = f; } };
globalThis.fetch = async (url, o = {}) => { url = String(url);
  if (url.includes('radar_ext_token_ok')) return Response.json(JSON.parse(o.body).t === KEY);
  if (url.includes('radar_server_secret_ok')) return Response.json(JSON.parse(o.body).p === SERVER);
  if (o.method === 'POST') { writes.push({ url, body: JSON.parse(o.body) }); return new Response(null, { status: 204 }); }
  return Response.json([]); };
await import('../supabase/functions/hub/index.ts');
const post = (b, h = {}) => handler(new Request('https://x.test/hub', { method: 'POST', headers: h, body: JSON.stringify({ owner: 'AAAAAAAAAA', action: 'extState', ...b }) }));
assert.equal((await post({ linkedin: 'out' })).status, 401); assert.equal((await post({ linkedin: 'out' }, { 'x-radar-ext': 'c'.repeat(64) })).status, 401); assert.equal(writes.length, 0);
assert.equal((await post({ linkedin: 'out', since: '2026-12-29T20:00:00Z', version: '1.21.0', cookie: 'nope' }, { 'x-radar-ext': KEY })).status, 200);
assert.equal(writes.length, 1); assert.equal(writes[0].body[0].key, 'ext_state');
const saved = JSON.parse(writes[0].body[0].value); assert.deepEqual(Object.keys(saved).sort(), ['linkedin', 'seen_at', 'since', 'version']); assert.equal(saved.linkedin, 'out'); assert.equal(saved.since, '2026-12-29T20:00:00.000Z');
await post({ linkedin: '<b>', since: 'x', version: '1<x>' }, { 'x-radar-ext': KEY }); const odd = JSON.parse(writes[1].body[0].value); assert.equal(odd.linkedin, 'unknown'); assert.equal(odd.version, '1');
console.log('radar-watch: ok');
