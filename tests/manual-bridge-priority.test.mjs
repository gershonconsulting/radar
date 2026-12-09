// ext 1.19.2: hand-added (Manual) bridges are not starved behind high-priority sources, and
// never-read bridges go first inside a tier. The per-day prospect number is untouched (limits.js).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../salesnav-radar-extension/sync-core.js', import.meta.url), 'utf8');
function grab(startMarker) {
  const i = src.indexOf(startMarker);
  assert.ok(i >= 0, startMarker + ' missing');
  let d = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1); }
}
const code = [
  'function shuffle(arr) { const a = (arr || []).slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }',
  'const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };',
  grab('function byPriority('),
  grab('function _normName('),
  grab('function bridgePriority('),
  grab('function orderBridges('),
  'return { orderBridges, bridgePriority };'
].join('\n');
const { orderBridges, bridgePriority } = new Function(code)();
const prio = { veramed: 'high', rho: 'medium' };
const mk = (name, source, urn) => ({ bridge: name, source, urn: urn || name });

assert.equal(bridgePriority(mk('a', 'Manual'), prio), 'high');
assert.equal(bridgePriority(mk('a', 'manual '), prio), 'high');
assert.equal(bridgePriority(mk('a', 'Manual'), { manual: 'low' }), 'low', 'an explicit Source named Manual wins');
assert.equal(bridgePriority(mk('a', 'Other'), prio), undefined);

// Manual bridges rank in the high tier, ahead of medium and low.
for (let n = 0; n < 50; n++) {
  const list = [mk('r1', 'Rho'), mk('m1', 'Manual'), mk('v1', 'Veramed'), mk('m2', 'Manual'), mk('x', 'Unlisted')];
  const out = orderBridges(list, prio, {}).map(b => b.bridge);
  assert.deepEqual(new Set(out.slice(0, 3)), new Set(['m1', 'm2', 'v1']));
  assert.deepEqual(new Set(out.slice(3)), new Set(['r1', 'x']));
}
// Inside a tier, never-read bridges (no cursor) come first; read ones follow.
for (let n = 0; n < 50; n++) {
  const list = [mk('v1', 'Veramed'), mk('v2', 'Veramed'), mk('m1', 'Manual'), mk('m2', 'Manual')];
  const out = orderBridges(list, prio, { v1: { next: 2 }, v2: { next: 3 } }).map(b => b.bridge);
  assert.deepEqual(new Set(out.slice(0, 2)), new Set(['m1', 'm2']));
  assert.deepEqual(new Set(out.slice(2)), new Set(['v1', 'v2']));
}
// Nothing is dropped or duplicated.
assert.equal(orderBridges([], prio, {}).length, 0);
assert.equal(orderBridges([mk('a', 'Manual')], prio, null).length, 1);
console.log('manual-bridge-priority: all assertions passed');
