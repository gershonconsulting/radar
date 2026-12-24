// supabase/functions/_shared/onboarding-checklist.js (2026-12-02, app v1.29.0)
// ONE source for the Radar onboarding checklist, used by:
//   - functions/api/setup-status.js  (Pages: Onboarding page checklist + Settings green checks, signed-in account only)
//   - supabase/functions/onboarding-report  (weekly "all clients" onboarding status email)
//   - tests/setup-checks.test.mjs
// Plain JavaScript, no imports, so Cloudflare Pages (esbuild), Supabase (Deno) and Node all load it.
//
// Olivier 2026-12-02 (voice): "a checklist of everything that needs to be done. 1. do we have access to the
// link on Sales Navigator for prospect and bridge? 2. do we have the ICP? 3. do we have a productive platform?
// 4. is the extension working? 5. do we have personas being done? 6. are we creating the reports?"
// Item 3 ("productive platform") is read as: is Radar producing new prospects for this account.
//
// Each item: { key, label, state: 'done'|'warn'|'missing', detail, fix: { how: 'manual'|'ai'|'automatic', text, view } }

export const FRESH_DAYS = 14;          // a link counts as "working" when Radar used it within this window
export const PRODUCING_DAYS = 7;       // item 3: new prospects within this window
export const EXTENSION_HOURS = 72;     // item 4: an extension run within this window (covers a weekend)
export const PERSONAS_DAYS = 8;        // item 5: the extension reads Recommended Leads once a week
export const REPORT_DAYS = 3;          // item 6: the daily report was sent for a day within this window
const DAY = 86400000;

export function looksLikeIcp(u) { return /linkedin\.com\/sales\/search\/people/i.test(String(u || '')); }
export function looksLikeList(u) { return /linkedin\.com\/sales\/lists\/people\/\d+/i.test(String(u || '')); }

// kind 'icp' | 'list'. lastAt = when Radar last used the link. waiting = items it could file with it now.
//   missing | invalid | working (used within FRESH_DAYS) | ready (list: nothing waiting) | unused
export function classifyLink({ kind, value, lastAt, waiting = 0, now = Date.now() }) {
  const v = String(value || '').trim();
  if (!v) return 'missing';
  if (kind === 'icp' ? !looksLikeIcp(v) : !looksLikeList(v)) return 'invalid';
  const t = lastAt ? Date.parse(lastAt) : NaN;
  if (!isNaN(t) && now - t <= FRESH_DAYS * DAY) return 'working';
  if (kind === 'list' && !waiting) return 'ready';
  return 'unused';
}

export function invitesMode(stored) {
  const s = String(stored == null ? '' : stored).trim().toLowerCase();
  return s === 'on' ? 'on' : (s === 'dry' ? 'dry' : 'off');
}

export function suggestedIcpOf(v) { if (v && typeof v === 'object') return v; try { const o = JSON.parse(v || 'null'); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
function within(iso, ms, now) { const t = iso ? Date.parse(iso) : NaN; return !isNaN(t) && now - t <= ms; }
function ymd(iso) { return iso ? String(iso).slice(0, 10) : ''; }

// get(path) -> Promise<rows[]> against PostgREST (/rest/v1/<path>) with a service key.
export async function loadOnboardingData(get, owner) {
  const o = encodeURIComponent(owner);
  const one = async (p) => { try { const r = await get(p); return r && r[0] ? r[0] : null; } catch (e) { return null; } };
  const count = async (p) => {
    try {
      for (let n = 0; ;) {
        const rows = (await get(`${p}&order=id.asc&limit=1000&offset=${n}`)) || [];
        n += rows.length;
        if (rows.length < 1000) return n;
      }
    } catch (e) { return 0; }
  };
  let cfgRows = [];
  try {
    cfgRows = await get(`config?owner_key=eq.${o}&key=in.(salesnav_search_template,suggested_icp,salesnav_list_url,salesnav_bridges_list_url,bridge_invites,recommended_leads,personas_collect,daily_report_sent_for)&select=key,value,updated_at`) || [];
  } catch (e) { cfgRows = []; }
  const cfg = {}, cfgAt = {};
  cfgRows.forEach(r => { cfg[r.key] = r.value; cfgAt[r.key] = r.updated_at; });
  const [lastProspect, lastFiled, lastBridgeFiled, lastRun, waitingProspects, waitingBridges, new7d] = await Promise.all([
    one(`targets?owner_key=eq.${o}&first_seen_at=not.is.null&select=first_seen_at&order=first_seen_at.desc&limit=1`),
    one(`targets?owner_key=eq.${o}&salesnav_listed_at=not.is.null&select=salesnav_listed_at&order=salesnav_listed_at.desc&limit=1`),
    one(`bridges?owner_key=eq.${o}&salesnav_listed_at=not.is.null&select=salesnav_listed_at&order=salesnav_listed_at.desc&limit=1`),
    one(`activity_log?owner_key=eq.${o}&action=eq.sync_log&select=at&order=at.desc&limit=1`),
    count(`targets?owner_key=eq.${o}&selected=eq.true&salesnav_listed_at=is.null&lead_id=not.is.null&select=id`),
    // same rule as the hub's salesnavBridgesPending: a real LinkedIn id, not a 1st-degree connection
    count(`bridges?owner_key=eq.${o}&salesnav_listed_at=is.null&urn=not.is.null&urn=not.ilike.manual:*&or=(connection.is.null,connection.not.ilike.1*)&select=id`),
    count(`targets?owner_key=eq.${o}&first_seen_at=gte.${encodeURIComponent(new Date(Date.now() - PRODUCING_DAYS * DAY).toISOString())}&select=id`)
  ]);
  return {
    cfg, cfgAt,
    last_prospect_at: lastProspect && lastProspect.first_seen_at || null,
    last_filed_at: lastFiled && lastFiled.salesnav_listed_at || null,
    last_bridge_filed_at: lastBridgeFiled && lastBridgeFiled.salesnav_listed_at || null,
    last_run_at: lastRun && lastRun.at || null,
    waiting_prospects: waitingProspects,
    waiting_bridges: waitingBridges,
    new_prospects_7d: new7d
  };
}

export function linkStates(d, now = Date.now()) {
  const c = d.cfg || {};
  return {
    icp: { state: classifyLink({ kind: 'icp', value: c.salesnav_search_template, lastAt: d.last_prospect_at, now }), last_used_at: d.last_prospect_at || null },
    prospects_list: { state: classifyLink({ kind: 'list', value: c.salesnav_list_url, lastAt: d.last_filed_at, waiting: d.waiting_prospects, now }), last_used_at: d.last_filed_at || null, waiting: d.waiting_prospects || 0 },
    bridges_list: { state: classifyLink({ kind: 'list', value: c.salesnav_bridges_list_url, lastAt: d.last_bridge_filed_at, waiting: d.waiting_bridges, now }), last_used_at: d.last_bridge_filed_at || null, waiting: d.waiting_bridges || 0 }
  };
}

const LINK_WORD = { missing: 'missing', invalid: 'not a valid link', working: 'working', ready: 'saved', unused: 'saved, not used lately' };

export function buildChecklist(d, now = Date.now()) {
  const links = linkStates(d, now);
  const c = d.cfg || {}, at = d.cfgAt || {};
  const items = [];
  const bad = (s) => s === 'missing' || s === 'invalid';

  // 1. Sales Navigator lists (prospects + bridges)
  const p = links.prospects_list.state, b = links.bridges_list.state;
  items.push({
    key: 'salesnav_lists', label: 'Sales Navigator lists for prospects and bridges',
    state: bad(p) || bad(b) ? 'missing' : (p === 'unused' || b === 'unused' ? 'warn' : 'done'),
    detail: 'Prospects list: ' + LINK_WORD[p] + '. Bridges list: ' + LINK_WORD[b] + '.',
    fix: { how: 'manual', view: 'settings', text: 'Create the two lead lists in Sales Navigator and paste their links in Settings.' }
  });
  // 2. ICP link
  // A validated Suggested ICP (v1.30.0) is saved as the ICP link itself; it counts as done right away,
  // before Radar has had a run to use it.
  const i = links.icp.state;
  const sug = suggestedIcpOf(c.suggested_icp);
  const sugOn = !!(sug && sug.status === 'validated' && sug.url && String(c.salesnav_search_template || '').trim() === sug.url);
  items.push({
    key: 'icp', label: 'ICP link (Sales Navigator search)',
    state: bad(i) ? 'missing' : (sugOn || i !== 'unused' ? 'done' : 'warn'),
    detail: sugOn && i !== 'working' ? 'Suggested ICP validated on ' + ymd(sug.validated_at) + '.' : (i === 'working' ? 'Saved and used to find prospects.' : (i === 'unused' ? 'Saved, but no new prospects found with it in ' + FRESH_DAYS + ' days.' : 'ICP link ' + LINK_WORD[i] + '.')),
    fix: { how: 'ai', view: 'settings', text: 'Open Settings and validate the Suggested ICP built from past leads and personas, or paste your own Sales Navigator search.' }
  });
  // 3. Producing prospects ("productive platform")
  const n7 = d.new_prospects_7d || 0;
  items.push({
    key: 'producing', label: 'Radar is producing prospects',
    state: n7 > 0 ? 'done' : 'missing',
    detail: n7 > 0 ? n7 + ' new prospects in the last ' + PRODUCING_DAYS + ' days.' : 'No new prospects in the last ' + PRODUCING_DAYS + ' days' + (d.last_prospect_at ? ' (last on ' + ymd(d.last_prospect_at) + ').' : '.'),
    fix: { how: 'ai', view: 'intelligence', text: 'Open Intelligence > AI Analysis to see why collection is stalled. It usually comes from items 1, 2 or 4.' }
  });
  // 4. Chrome extension running
  const extOk = within(d.last_run_at, EXTENSION_HOURS * 3600000, now);
  items.push({
    key: 'extension', label: 'Chrome extension is working',
    state: extOk ? 'done' : 'missing',
    detail: d.last_run_at ? 'Last run ' + ymd(d.last_run_at) + '.' : 'No run recorded yet.',
    fix: { how: 'manual', view: 'extension', text: 'Install the Radar extension in the Chrome profile signed in to Sales Navigator and keep that tab open.' }
  });
  // 5. Personas
  const persOff = String(c.personas_collect || '').toLowerCase() === 'off';
  const persOk = !persOff && within(at.recommended_leads, PERSONAS_DAYS * DAY, now);
  items.push({
    key: 'personas', label: 'Personas are done',
    state: persOk ? 'done' : (at.recommended_leads && !persOff ? 'warn' : 'missing'),
    detail: persOff ? 'Personas are switched off for this account.' : (at.recommended_leads ? 'Last read of Recommended Leads on ' + ymd(at.recommended_leads) + '.' : 'Recommended Leads never read.'),
    fix: { how: 'ai', view: 'personas', text: 'Open the Personas page and click "Read them now". It needs the Chrome extension running.' }
  });
  // 6. Reports
  const sent = c.daily_report_sent_for ? String(c.daily_report_sent_for) + 'T12:00:00Z' : null;
  const repOk = within(sent, REPORT_DAYS * DAY, now);
  items.push({
    key: 'reports', label: 'Reports are being created',
    state: repOk ? 'done' : 'missing',
    detail: c.daily_report_sent_for ? 'Last daily report covered ' + c.daily_report_sent_for + '.' : 'No daily report sent yet.',
    fix: { how: 'automatic', view: '', text: 'The daily report is sent automatically each morning. Gershon checks it when this stays missing.' }
  });
  const done = items.filter(x => x.state === 'done').length;
  return { items, done, total: items.length, complete: done === items.length, links, bridge_invites: invitesMode(c.bridge_invites) };
}
