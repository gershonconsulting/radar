// Ext 1.20.1: a run cut off half way is reported and retried the same day. The real sync-core.js runs in a vm;
// a "worker" is one vm context, and killing it = starting a new context on the same chrome.storage.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'salesnav-radar-extension');
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const tick = () => new Promise(r => setTimeout(r, 40));

// Since 1.20.0 a run needs this account's own key first; a made-up one is enough here.
function browser() { return { stored: { radar_owner: 'testOwner', radar_ext_token: 'a'.repeat(64) }, alarms: {}, pushed: [], lists: 0 }; }
function worker(b, opts = {}) {
  const on = {};
  const listen = name => ({ addListener(fn) { on[name] = fn; } });
  const chrome = {
    storage: { local: {
      async get(k) { const o = {}; for (const x of [].concat(k)) if (x in b.stored) o[x] = clone(b.stored[x]); return o; },
      async set(v) { Object.assign(b.stored, clone(v)); },
      async remove(k) { for (const x of [].concat(k)) delete b.stored[x]; }
    } },
    runtime: { getManifest: () => ({ version: 'test' }), onMessage: listen('message'), onInstalled: listen('install'), onStartup: listen('startup') },
    alarms: { onAlarm: listen('alarm'), create(n, o) { b.alarms[n] = o; }, async clear(n) { delete b.alarms[n]; } },
    notifications: { create() {} }, windows: {}, tabs: {}, scripting: {}
  };
  const quiet = { log() {}, warn() {}, error() {} };
  const c = vm.createContext({ chrome, console: quiet, URL, Date, setTimeout, clearTimeout,
    fetch: async (u, init) => {
      const body = init && init.body ? JSON.parse(init.body) : null;
      if (body && body.action === 'pushLog') b.pushed.push(body.log);
      return { ok: true, status: 200, text: async () => 'cb({})', json: async () => ({}) };
    } });
  c.self = c;
  c.importScripts = (...f) => f.forEach(x => vm.runInContext(fs.readFileSync(path.join(dir, x), 'utf8'), c));
  c.importScripts('sync-core.js');
  c.inWorkWindow = () => opts.office !== false;
  c.checkLogin = async () => true;
  c.ensureCaptureScript = c.closeScrapeWindow = async () => {};
  c.resolveActiveBridges = async () => [];
  // Dec 22: the run died while filing the pending prospects into the Sales Nav list.
  c.saveTargetsToSalesNavList = () => { b.lists++; return opts.dies ? new Promise(() => {}) : Promise.resolve({ added: 0 }); };
  return { c, on };
}
const interrupted = b => b.pushed.map(l => l[0]).filter(e => e.msg === 'run:interrupted').map(e => e.data);

test('a finished run leaves no marker, and the day is not run twice', async () => {
  const b = browser(); const w = worker(b);
  assert.equal((await w.c.maybeAutoRun('startup')).status, 'ok');
  assert.equal(b.stored.radar_run_open, undefined);
  assert.equal(b.alarms.runWatch, undefined);
  assert.equal((await w.c.maybeAutoRun('alarm')).status, 'skipped-recent');
  assert.equal(interrupted(b).length, 0);
});

test('a run cut off half way is reported with its last step and retried the same day', async () => {
  const b = browser();
  worker(b, { dies: true }).c.maybeAutoRun('startup'); await tick();
  assert.equal(b.stored.radar_run_open.retries, 0);
  assert.ok(b.alarms.runWatch, 'watch alarm set');
  assert.equal(b.pushed.length, 0, 'the cut-off run told the hub nothing');
  const w = worker(b);
  w.on.alarm({ name: 'runWatch' }); await tick();
  assert.equal(interrupted(b).length, 1);
  assert.equal(interrupted(b)[0].lastStep, 'login-check');
  assert.equal(b.pushed.at(-1)[0].msg, 'run:done');
  assert.equal(b.stored.radar_run_open, undefined);
  assert.equal(b.alarms.runWatch, undefined);
});

test('Chrome restarting with several triggers at once starts one retry only', async () => {
  const b = browser();
  worker(b, { dies: true }).c.maybeAutoRun('startup'); await tick();
  const before = b.lists; const w = worker(b, { dies: true });
  w.on.startup(); w.on.alarm({ name: 'runWatch' }); w.on.alarm({ name: 'dailySync' }); await tick();
  assert.equal(b.lists - before, 1);
  assert.equal(interrupted(b).length, 1);
});

test('a run still going is left alone', async () => {
  const b = browser(); const w = worker(b, { dies: true });
  w.c.maybeAutoRun('startup'); await tick();
  w.on.alarm({ name: 'runWatch' }); await tick();
  assert.equal(b.lists, 1);
  assert.equal(interrupted(b).length, 0);
});

test('retries stop after 3 in a day', async () => {
  const b = browser();
  worker(b, { dies: true }).c.maybeAutoRun('startup'); await tick();
  for (let i = 0; i < 6; i++) { worker(b, { dies: true }).on.alarm({ name: 'runWatch' }); await tick(); }
  assert.equal(b.lists, 4, 'first run + 3 retries');
  assert.equal(interrupted(b).at(-1).next, 'gave-up-today');
  assert.equal(b.stored.radar_run_open, undefined);
  assert.equal((await worker(b).c.maybeAutoRun('alarm')).status, 'skipped-recent');
});

test('outside office hours the retry waits for the next working window', async () => {
  const b = browser();
  worker(b, { dies: true }).c.maybeAutoRun('startup'); await tick();
  worker(b, { office: false }).on.alarm({ name: 'runWatch' }); await tick();
  assert.equal(b.lists, 1);
  assert.equal(interrupted(b)[0].next, 'deferred');
  assert.ok(b.stored.radar_gate_resume.at);
  assert.equal(b.alarms.runWatch, undefined);
});

test('a LinkedIn hold is respected', async () => {
  const b = browser();
  worker(b, { dies: true }).c.maybeAutoRun('startup'); await tick();
  b.stored.radar_li_hold_until = new Date(Date.now() + 3600e3).toISOString();
  worker(b).on.alarm({ name: 'runWatch' }); await tick();
  assert.equal(b.lists, 1);
});

test("yesterday's interrupted run is reported and today's normal run goes ahead", async () => {
  const b = browser();
  b.stored.radar_run_open = { day: '2000-01-01', startedAt: '2000-01-01T10:00:00Z', retries: 3 };
  assert.equal((await worker(b).c.maybeAutoRun('startup')).status, 'ok');
  assert.equal(interrupted(b)[0].next, 'new-run');
  assert.equal(b.lists, 2, 'one full run (filed at its start and end)');
});

test('a retry cut off while the limits load is still picked up', async () => {
  const b = browser();
  worker(b, { dies: true }).c.maybeAutoRun('startup'); await tick();
  const w = worker(b); w.c.loadLimits = () => new Promise(() => {});
  w.on.alarm({ name: 'runWatch' }); await tick();
  assert.equal(b.stored.radar_run_open.retries, 1);
  worker(b).on.alarm({ name: 'runWatch' }); await tick();
  assert.equal(b.pushed.at(-1)[0].msg, 'run:done');
});
