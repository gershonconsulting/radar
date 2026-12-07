// Olivier 2026-12-07: no EOD report on a Saturday or Sunday (New York).
import assert from 'node:assert/strict';
import { isWeekendDate, run } from '../cron/worker.js';

assert.equal(isWeekendDate('2026-12-05'), true);
assert.equal(isWeekendDate('2026-12-06'), true);
assert.equal(isWeekendDate('2026-12-04'), false);
assert.equal(isWeekendDate('2026-12-07'), false);

const calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url: String(url), method: init?.method || 'GET' }); return new Response('{"success":true}', { status: 200 }); };
// Saturday 2026-12-05 22:05 UTC = 5:05pm New York, Saturday.
const out = await run({ RADAR_HUB_SECRET: 'x', RESEND_API_KEY: 'k' }, new Date('2026-12-05T22:05:00Z'));
assert.deepEqual(out, { skipped: 'weekend', date: '2026-12-05' });
assert.equal(calls.length, 1, 'only the hub housekeeping call, no hub read and no e-mail');
assert.ok(!calls.some(c => c.url.includes('resend')));
console.log('eod-weekend: passed');
