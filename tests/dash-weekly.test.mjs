// node tests/dash-weekly.test.mjs - /api/weekly for the weekly board: who may read it, and the figures.
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/weekly.js';
import { boardWeek } from '../functions/_lib/dash-weekly.js';
import { pass, refused, KEYS_URL, keysResponse } from './dash-pass.mjs';

let dbCalls = 0;
const S = (owner_key, category = 'competitor') => ({ owner_key, category });
const db = url => {
  const p = new URL(url), t = p.pathname.split('/').pop(), q = p.searchParams;
  if (t === 'users') return [{ owner_key: 'k1', display_name: 'Alpha', status: 'active' }, { owner_key: 'k2', email: 'b@example.com' }, { owner_key: 'k3', display_name: 'Ended', status: 'suspended' }, { owner_key: 'k4', display_name: 'Not started' }, { owner_key: 'zzTestPrio1', display_name: 'Test' }];
  if (t === 'sources') return [S('k1'), S('k2'), S('k3'), S('k4', 'suggested'), S('zzTestPrio1')];
  const range = q.getAll('collected_date').join();
  if (range === 'gte.2026-12-21,lt.2026-12-28') return [{ owner_key: 'k1', grade: 'A' }, { owner_key: 'k1', grade: 'C' }];
  if (range === 'gte.2026-12-14,lt.2026-12-21') return [{ owner_key: 'k2', grade: 'B' }];
  throw new Error('unexpected range ' + range);
};
globalThis.fetch = async u => { if (String(u) === KEYS_URL) return keysResponse(); dbCalls++; return Response.json(db(String(u))); };
const env = { SUPABASE_SERVICE_KEY: 'test' };
const get = (auth, q = 'start=2026-12-21&end=2026-12-27', method = 'GET') => onRequest({ env, request: new Request('https://radar.gershon.ai/api/weekly?' + q, { method, headers: auth ? { Authorization: auth } : {} }) });

for (const a of await refused('radar')) assert.equal((await get(a)).status, 401, a);
assert.equal(dbCalls, 0, 'strangers never reach the database');
assert.equal((await get(await pass('radar'), 'start=2026-12-22&end=2026-12-27')).status, 400);
assert.equal((await get(await pass('radar'), undefined, 'POST')).status, 405);
const d = await (await get(await pass('radar'))).json();
assert.deepEqual(d.table.rows, [['Alpha', { v: 2, tone: 'green' }, 0, 1], ['b@example.com', { v: 0, tone: 'red' }, 1, 0]]);
assert.deepEqual(d.metrics.map(m => m.value), [2, 1, 1]);
assert.equal(boardWeek([{ name: 'A', prospects: 0, prev: 0, icp: 0 }], false).table.rows[0][1].tone, 'amber', 'week still running');
console.log('dash-weekly: ok');
