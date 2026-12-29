// Ext 1.21.0: LinkedIn sign-out watch and sign of life. The real service-worker.js runs in a vm on a stubbed Chrome.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'salesnav-radar-extension');
const tick = (n = 40) => new Promise(r => setTimeout(r, n));
const COOKIE = 'SECRET-COOKIE-VALUE';
function browser({ consent = true, linked = true, li = true, office = true } = {}) {
  const b = { stored: {}, alarms: {}, posts: [], on: {}, notes: 0, tabs: 0, li };
  if (consent) b.stored.radar_collection_consent = { revision: 1, acceptedAt: '2026-12-01T00:00:00Z' };
  if (linked) Object.assign(b.stored, { radar_owner: 'OWNERAAAAA', radar_ext_token: 'a'.repeat(64) });
  const listen = n => ({ addListener(fn) { (b.on[n] ||= []).push(fn); } });
  const chrome = {
    storage: { local: {
      async get(k) { const o = {}; for (const x of [].concat(k)) if (x in b.stored) o[x] = structuredClone(b.stored[x]); return o; },
      async set(v) { Object.assign(b.stored, JSON.parse(JSON.stringify(v))); }, async remove(k) { for (const x of [].concat(k)) delete b.stored[x]; } } },
    runtime: { id: 'x', getManifest: () => ({ version: '1.21.0' }), getURL: f => f, onMessage: listen('message'), onInstalled: listen('install'), onStartup: listen('startup') },
    alarms: { onAlarm: listen('alarm'), create(n, o) { b.alarms[n] = o; }, async clear(n) { delete b.alarms[n]; }, get(n, cb) { cb(b.alarms[n]); } },
    cookies: { onChanged: listen('cookie'), async get(q) { assert.equal(q.name, 'li_at'); if (b.li === 'error') throw new Error('no'); return b.li ? { value: COOKIE } : null; } },
    notifications: { create() { b.notes++; } }, windows: {}, tabs: { async create() { b.tabs++; return { id: 1 }; } }, scripting: {}
  };
  const quiet = { log() {}, warn() {}, error() {} };
  const c = vm.createContext({ chrome, console: quiet, URL, Date, clearTimeout, setTimeout: (f, ms) => setTimeout(f, ms === 15000 ? 1 : ms),
    fetch: async (u, i) => { b.posts.push({ u: String(u), h: i && i.headers, b: i && i.body ? JSON.parse(i.body) : null }); return { ok: true, status: 200, text: async () => 'cb({})', json: async () => ({}) }; } });
  c.self = c;
  c.importScripts = (...f) => f.forEach(x => vm.runInContext(fs.readFileSync(path.join(dir, x), 'utf8'), c));
  c.importScripts('service-worker.js');
  c.inWorkWindow = () => office;
  b.c = c; b.beats = () => b.posts.filter(p => p.b && p.b.event === 'extState').map(p => p.b);
  b.fire = async (n, ...a) => { for (const f of b.on[n]) f(...a); await tick(); };
  b.log = () => (b.stored.radarLog || []).map(e => e.msg);
  return b;
}
const gone = { removed: true, cause: 'explicit', cookie: { name: 'li_at', domain: '.www.linkedin.com' } };

test('every 30 minutes the server hears that LinkedIn is signed in, with this account\'s key and never the cookie', async () => {
  const b = browser();
  assert.equal(b.alarms.radarBeat.periodInMinutes, 30);
  await b.fire('alarm', { name: 'radarBeat' });
  assert.equal(b.beats().length, 1); assert.equal(b.beats()[0].linkedin, 'in'); assert.equal(b.beats()[0].owner, 'OWNERAAAAA'); assert.equal(b.beats()[0].version, '1.21.0');
  assert.equal(b.posts[0].h['x-radar-ext'], 'a'.repeat(64)); assert.match(b.posts[0].u, /\/functions\/v1\/radar-watch$/);
  assert(!JSON.stringify([b.posts, b.stored]).includes(COOKIE));
  assert(b.posts.every(p => !/linkedin\.com/.test(p.u)), 'no request to LinkedIn');
});
test('a sign-out is reported once with its time, and a sign-in after it', async () => {
  const b = browser(); await b.fire('alarm', { name: 'radarBeat' });
  b.li = false; await b.fire('cookie', gone);
  const out = b.beats().at(-1); assert.equal(out.linkedin, 'out'); assert(Date.parse(out.since) > 0); assert.equal(b.notes, 1);
  await b.fire('alarm', { name: 'radarBeat' });
  assert.equal(b.beats().at(-1).since, out.since, 'same sign-out, same time'); assert.equal(b.notes, 1);
  b.li = true; await b.fire('cookie', { removed: false, cause: 'explicit', cookie: gone.cookie });
  assert.equal(b.beats().at(-1).linkedin, 'in'); assert(b.log().includes('linkedin:signed-in'));
});
test('a renewed cookie, another cookie or another site is not a sign-out', async () => {
  const b = browser(); await b.fire('alarm', { name: 'radarBeat' }); const n = b.beats().length;
  await b.fire('cookie', { ...gone, cause: 'overwrite' });
  await b.fire('cookie', { ...gone, cookie: { name: 'lang', domain: '.linkedin.com' } });
  await b.fire('cookie', { ...gone, cookie: { name: 'li_at', domain: '.notlinkedin.com' } });
  assert.equal(b.beats().length, n);
});
test('nothing is sent before the disclosure is accepted or the browser is linked', async () => {
  for (const o of [{ consent: false }, { linked: false }]) { const b = browser(o); await b.fire('alarm', { name: 'radarBeat' }); await b.fire('cookie', gone); assert.equal(b.beats().length, 0); }
});
test('cookies unreadable = unknown, and runs are not blocked', async () => {
  const b = browser({ li: 'error' }); await b.fire('alarm', { name: 'radarBeat' });
  assert.equal(b.beats()[0].linkedin, 'unknown'); assert.equal(await b.c.waitForSignIn(), false);
});
test('signed out: a run waits without using up the day, then restarts by itself 10 to 30 minutes after the sign-in', async () => {
  const b = browser({ li: false });
  assert.equal((await b.c.runSync({})).status, 'linkedin-signed-out');
  assert.equal(b.stored.radar_last_run_at, undefined); assert.equal(b.stored.radar_run_open, undefined);
  b.li = true; await b.fire('alarm', { name: 'radarBeat' });
  const m = (Date.parse(b.stored.radar_gate_resume.at) - Date.now()) / 60000;
  assert(m > 9 && m <= 30, String(m)); assert(b.alarms.gateResume);
});
test('reloading the extension puts back the restart that was waiting', async () => {
  const b = browser(); b.stored.radar_gate_resume = { at: new Date(Date.now() + 3600e3).toISOString(), reason: 'limits' };
  await b.fire('install', { reason: 'update' });
  assert(Math.abs(b.alarms.gateResume.delayInMinutes - 60) < 1);
  assert.equal(b.tabs, 0);
});
