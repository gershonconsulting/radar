// node --experimental-strip-types tests/hub-paging.test.mjs - accounts over 5,000 prospects are read whole (2026-12-24, v1.33.1)
import assert from 'node:assert/strict';
import { sign } from '../functions/_lib/session.js';

const SERVER = 'test-server-secret-0123456789abcdef0123';
const pad = n => String(n).padStart(5, '0');
let handler, TOTAL, targetReads = [], onTargetPage = null;
// One prospect every 100 shares its date with 99 others, so the page order needs the id tiebreak.
const make = n => ({ id: 'id' + pad(n), lead_id: 'L' + pad(n), first_name: 'P' + n, collected_date: '2026-12-' + pad(Math.floor(n / 100)), linkedin_url: n % 2 ? 'https://www.linkedin.com/in/p' + n : null, selected: n % 10 !== 0, salesnav_listed_at: null, botdog_pushed: null });
let rows = [];
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) }, serve: f => { handler = f; } };
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(String(url)), q = u.searchParams;
  if (u.pathname.endsWith('/rpc/radar_server_secret_ok')) return Response.json(JSON.parse(o.body).p === SERVER);
  if (u.hostname === 'api.botdog.co') return Response.json({ data: [{ hasReplied: true, linkedinProfile: 'https://www.linkedin.com/in/p1' }] });
  if (o.method === 'POST') { posted.push(...[].concat(JSON.parse(o.body))); return new Response(null, { status: 204 }); }
  if (u.pathname.endsWith('/config')) return Response.json(q.get('key') ? [] : [{ key: 'salesnav_list_url', value: 'https://www.linkedin.com/sales/lists/people/123' }]);
  if (!u.pathname.endsWith('/targets')) return Response.json([]);
  let r = rows.slice();
  if (q.get('selected')) r = r.filter(x => String(x.selected) === q.get('selected').slice(3));
  if (q.get('or') === '(linkedin_url.is.null,linkedin_url.eq.)') r = r.filter(x => !x.linkedin_url);
  if (q.get('linkedin_url')) r = r.filter(x => x.linkedin_url);
  if (q.get('botdog_pushed') === 'not.is.null') r = r.filter(x => x.botdog_pushed);
  const order = q.get('order') || '';
  // Without a unique last column PostgREST promises no order between equal dates: shuffle to show it.
  r.sort((a, b) => (order.startsWith('collected_date.desc') ? b.collected_date.localeCompare(a.collected_date) : 0) || (/id\.asc$/.test(order) ? a.id.localeCompare(b.id) : Math.random() - 0.5));
  const off = +(q.get('offset') || 0), lim = +(q.get('limit') || 1e9), page = r.slice(off, off + lim);
  targetReads.push(u.search);
  onTargetPage?.();
  return new Response(JSON.stringify(page), { headers: { 'content-range': `${page.length ? `${off}-${off + page.length - 1}` : '*'}/${o.headers?.Prefer === 'count=exact' ? r.length : '*'}` } });
};
const posted = [];
await import('../supabase/functions/hub/index.ts');
const call = async (q, server = true) => JSON.parse((await (await handler(new Request('https://fn.test/hub?owner=OWNERAAAAA' + q, { headers: server ? { 'x-radar-server': SERVER } : {} }))).text()).replace(/^_cb\(|\)$/g, ''));

for (TOTAL of [0, 1, 999, 1000, 1001, 5000, 5610, 12000]) {
  rows = Array.from({ length: TOTAL }, (_, n) => make(n));
  const app = await call('');
  assert.equal(app.rows.length, TOTAL, 'app rows ' + TOTAL);
  assert.equal(new Set(app.rows.map(r => r.lead_id)).size, TOTAL, 'no duplicate ' + TOTAL);
  assert.equal(JSON.parse(app.excluded_leads).length, Math.ceil(TOTAL / 10));
  const ext = await call('', false);
  assert.equal(new Set(ext.rows.map(r => r.lead_id)).size, TOTAL, 'extension knows every lead ' + TOTAL);
  assert(ext.rows.every(r => Object.keys(r).join() === 'lead_id'), 'the extension still gets lead ids only');
  const url = await call('&action=resolvePending&cap=400');
  assert.equal(url.pending_total, Math.ceil(TOTAL / 2)); assert.equal(url.lead_ids.length, Math.min(400, Math.ceil(TOTAL / 2)));
  assert.equal((await call('&action=salesnavPending')).pending_total, TOTAL - Math.ceil(TOTAL / 10));
  const b = await call('&action=botdogStatus');
  assert.equal(b.blocked_no_url, rows.filter(r => r.selected && !r.linkedin_url).length);
  assert.equal(b.ready_to_push, rows.filter(r => r.selected && r.linkedin_url).length);
  assert.equal(b.pushed, 0);
}
rows = Array.from({ length: 5610 }, (_, n) => make(n));
const newest = (await call('')).rows; assert(newest[0].collected_date >= newest.at(-1).collected_date, 'newest first');
// a prospect collected while the list is being read moves the pages: nobody appears twice
let added = 0;
onTargetPage = () => { if (added < 3) rows.push({ ...make(90000 + added++), collected_date: '2027-01-01' }); };
const moving = (await call('')).rows.map(r => r.lead_id); onTargetPage = null;
assert.equal(new Set(moving).size, moving.length, 'no duplicate while collecting');

// Botdog replies are matched against every prospect
rows = Array.from({ length: 5610 }, (_, n) => make(n)); targetReads = [];
const { onRequestPost } = await import('../functions/api/leads/sync.js');
const cookie = 'radar_session=' + await sign({ sub: 's', owner_key: 'OWNERAAAAA' }, 'x');
const sync = await onRequestPost({ env: { SESSION_SECRET: 'x', BOTDOG_API_KEY: 'k', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'k' }, request: new Request('https://radar.gershon.ai/api/leads/sync', { method: 'POST', body: '{}', headers: { Cookie: cookie } }) });
assert.equal(sync.status, 200, await sync.clone().text());
assert.equal(targetReads.length, 3, 'all 2,805 prospects with a URL are read');
console.log('hub paging: all checks pass');
