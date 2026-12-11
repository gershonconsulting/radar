// node tests/bridge-stats.test.mjs
import assert from 'node:assert/strict';
import { bridgeStats, inviteStatsFromLog, inviteMode, accountStats, totals } from '../functions/_lib/bridge-stats.js';

const NOW = Date.parse('2026-12-11T03:00:00Z');
const daysAgo = n => new Date(NOW - n * 86400000).toISOString();

// --- bridges: level-1 working vs idle, 2nd/3rd not connected, inactive ignored
const b = bridgeStats([
  { active: true, connection: '1st', last_yield_at: daysAgo(3) },
  { active: true, connection: '1st', last_yield_at: daysAgo(45) },   // yielded, but not in the last 30 days -> idle
  { active: true, connection: '1st', last_yield_at: null },          // never yielded -> idle
  { active: false, connection: '1st', last_yield_at: daysAgo(1) },   // switched off -> not counted
  { active: true, connection: '2nd' }, { active: true, connection: '2nd' },
  { active: true, connection: '3rd' }, { active: true, connection: '' }
], NOW);
assert.equal(b.total, 8); assert.equal(b.active, 7);
assert.equal(b.first_degree, 3); assert.equal(b.working, 1); assert.equal(b.idle, 2);
assert.equal(b.second_degree, 2); assert.equal(b.third_degree, 1); assert.equal(b.not_connected, 3); assert.equal(b.unknown_degree, 1);

// --- invites: replay of Altavia (Anne) 2026-11-23..12-10, trimmed. Logs overlap between pushes (dupes).
const E = (ts, msg, data = {}) => ({ ts, msg, level: 'info', data });
const push1 = [
  E('2026-11-23T17:08:50Z', 'invite:off', { waiting: 138 }),
  E('2026-11-25T16:57:16Z', 'invite:sent', { bridge: 'Lisa LaGioia Huck', source: 'Quad' }),
  E('2026-11-25T16:59:42Z', 'invite:sent', { bridge: 'Raphaële Lacroix', source: 'Tag' }),
  E('2026-12-01T18:14:47Z', 'invite:sent', { bridge: 'Kate Dobrucki', source: 'Tag' }),
  E('2026-12-01T18:16:47Z', 'invite:sent', { bridge: 'Dan Westendorf', source: 'Mars' }),
];
const push2 = [
  ...push1.slice(3),                                                         // overlap with push1
  E('2026-12-03T16:50:19Z', 'invite:sent', { bridge: 'Scott Martin', source: 'HH Global' }),
  E('2026-12-04T16:54:20Z', 'invite:accepted', { bridge: 'Kate Dobrucki', source: 'Tag' }),
  E('2026-12-04T16:54:21Z', 'invite:accepted', { bridge: 'Dan Westendorf', source: 'Mars' }),
  E('2026-12-07T16:49:24Z', 'invite:accepted', { bridge: 'Scott Martin', source: 'HH Global' }),
  E('2026-12-07T17:45:25Z', 'invite:failed', { bridge: 'Anthony Gosse', result: { status: 'unknown', detail: 'dialog still open after Send' } }),
  E('2026-12-07T17:45:30Z', 'invite:accepted', { bridge: 'Doug Chavez', source: 'Mars' }),   // its "sent" line fell out of the log
  E('2026-12-08T17:50:40Z', 'invite:summary', { waiting: 123 }),
];
const push3 = [   // ledger reset by a reinstall: already-pending / not-possible for bridges invited before
  E('2026-12-10T17:54:15Z', 'invite:already-pending', { bridge: 'Lisa LaGioia Huck' }),
  E('2026-12-10T17:56:41Z', 'invite:not-possible', { bridge: 'Raphaële Lacroix', why: 'no-connect' }),
  E('2026-12-10T17:56:41.5Z', 'invite:summary', { waiting: 133 }),
];
const rows = [push1, push2, push3].map((log, i) => ({ at: log[log.length - 1].ts, detail: { log } }));
const inv = inviteStatsFromLog(rows, NOW);
assert.equal(inv.invited, 6, 'Lisa, Raphaële, Kate, Dan, Scott + Doug (accepted) - no double count');
assert.equal(inv.accepted, 4);
assert.equal(inv.pending, 2);
assert.equal(inv.acceptance_rate, 66.7);
assert.equal(inv.failed, 1, 'Anthony never got an invite out');
assert.equal(inv.not_possible, 0, 'Raphaële was invited before: not counted as not possible');
assert.equal(inv.waiting_to_invite, 133, 'latest waiting');
assert.equal(inv.accepted_7d, 4); // all four acceptances (12-04, 12-07) are within 7 days of 12-11 03:00
assert.equal(inv.recent[0].bridge, 'Raphaële Lacroix');
assert.equal(inv.recent.filter(r => r.status === 'sent').length, 5, 'dupes removed in recent too');

// --- empty
const none = inviteStatsFromLog([], NOW);
assert.equal(none.invited, 0); assert.equal(none.acceptance_rate, null); assert.equal(none.waiting_to_invite, null);

// --- mode
assert.equal(inviteMode([{ key: 'bridge_invites', value: 'on' }]), 'on');
assert.equal(inviteMode([{ key: 'bridge_invites', value: 'DRY' }]), 'dry');
assert.equal(inviteMode([]), 'off');

// --- totals: rate from the sums, not an average of rates
const a1 = { owner_key: 'a', ...accountStats({ bridges: [{ active: true, connection: '1st', last_yield_at: daysAgo(1) }], logRows: rows, config: [{ key: 'bridge_invites', value: 'on' }] }, NOW) };
const a2 = { owner_key: 'b', ...accountStats({ bridges: [], logRows: [{ detail: { log: [E('2026-12-09T10:00:00Z', 'invite:sent', { bridge: 'X' }), E('2026-12-09T11:00:00Z', 'invite:sent', { bridge: 'Y' })] } }], config: [] }, NOW) };
const t = totals([a1, a2]);
assert.equal(t.invites.invited, 8); assert.equal(t.invites.accepted, 4); assert.equal(t.invites.acceptance_rate, 50);
assert.equal(t.bridges.first_degree, 1); assert.equal(t.bridges.working, 1); assert.equal(t.invites.accounts_on, 1);

console.log('bridge-stats: all assertions passed');
