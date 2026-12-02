import assert from 'node:assert/strict';
import { classifyLink, looksLikeIcp, looksLikeList, FRESH_DAYS } from '../supabase/functions/_shared/onboarding-checklist.js';
import { invitesMode, parseModeBody } from '../functions/api/bridge-invites.js';

const now = Date.parse('2026-12-02T12:00:00Z');
const day = 86400000;
const ICP = 'https://www.linkedin.com/sales/search/people?query=(filters:List())';
const LIST = 'https://www.linkedin.com/sales/lists/people/7508924285860683776?sortCriteria=CREATED_TIME';
let n = 0; const t = (a, b) => { assert.equal(a, b); n++; };

t(looksLikeIcp(ICP), true);
t(looksLikeIcp(LIST), false);
t(looksLikeList(LIST), true);
t(looksLikeList('https://www.linkedin.com/sales/lists/people'), false);

t(classifyLink({ kind: 'icp', value: '', now }), 'missing');
t(classifyLink({ kind: 'icp', value: '   ', now }), 'missing');
t(classifyLink({ kind: 'icp', value: LIST, now }), 'invalid');
t(classifyLink({ kind: 'icp', value: ICP, lastAt: new Date(now - 2 * day).toISOString(), now }), 'working');
t(classifyLink({ kind: 'icp', value: ICP, lastAt: new Date(now - (FRESH_DAYS + 1) * day).toISOString(), now }), 'unused');
t(classifyLink({ kind: 'icp', value: ICP, lastAt: null, now }), 'unused');

t(classifyLink({ kind: 'list', value: ICP, now }), 'invalid');
t(classifyLink({ kind: 'list', value: LIST, lastAt: new Date(now - day).toISOString(), waiting: 5, now }), 'working');
t(classifyLink({ kind: 'list', value: LIST, lastAt: null, waiting: 0, now }), 'ready');
t(classifyLink({ kind: 'list', value: LIST, lastAt: new Date(now - 40 * day).toISOString(), waiting: 0, now }), 'ready');
t(classifyLink({ kind: 'list', value: LIST, lastAt: new Date(now - 40 * day).toISOString(), waiting: 3, now }), 'unused');

t(invitesMode('on'), 'on');
t(invitesMode(' ON '), 'on');
t(invitesMode('dry'), 'dry');
t(invitesMode(null), 'off');
t(invitesMode('yes'), 'off');
t(parseModeBody({ mode: 'on' }), 'on');
t(parseModeBody({ mode: 'OFF' }), 'off');
t(parseModeBody({ mode: 'dry' }), null);
t(parseModeBody({}), null);
console.log('setup-checks: ' + n + ' passed');

// ---- buildChecklist (6 items) ----
import { buildChecklist } from '../supabase/functions/_shared/onboarding-checklist.js';
const iso = (d) => new Date(now - d * day).toISOString();
const full = {
  cfg: { salesnav_search_template: ICP, salesnav_list_url: LIST, salesnav_bridges_list_url: LIST.replace('7508924285860683776', '7508218584251228160'), daily_report_sent_for: '2026-12-01', bridge_invites: 'on' },
  cfgAt: { recommended_leads: iso(2) },
  last_prospect_at: iso(1), last_filed_at: iso(1), last_bridge_filed_at: null, last_run_at: iso(0.5),
  waiting_prospects: 0, waiting_bridges: 0, new_prospects_7d: 6
};
const c1 = buildChecklist(full, now);
t(c1.total, 6); t(c1.done, 6); t(c1.complete, true); t(c1.bridge_invites, 'on');
t(c1.items.map(x => x.key).join(','), 'salesnav_lists,icp,producing,extension,personas,reports');

// Mikhaela-like account: lists saved, no ICP, never produced, extension ran, personas read today
const c2 = buildChecklist({ ...full, cfg: { ...full.cfg, salesnav_search_template: '' }, last_prospect_at: null, last_filed_at: null, new_prospects_7d: 0, waiting_bridges: 5 }, now);
const s2 = Object.fromEntries(c2.items.map(x => [x.key, x.state]));
t(s2.icp, 'missing'); t(s2.producing, 'missing'); t(s2.salesnav_lists, 'warn'); t(s2.extension, 'done'); t(c2.complete, false);

// Vincent-like account: nothing set, no run, no personas, no report
const c3 = buildChecklist({ cfg: {}, cfgAt: {}, waiting_prospects: 0, waiting_bridges: 0, new_prospects_7d: 0 }, now);
t(c3.done, 0);
t(c3.items.find(x => x.key === 'personas').state, 'missing');
t(c3.items.find(x => x.key === 'icp').fix.how, 'ai');
t(c3.items.find(x => x.key === 'extension').fix.how, 'manual');

// stale extension (4 days) and old report
const c4 = buildChecklist({ ...full, last_run_at: iso(4), cfg: { ...full.cfg, daily_report_sent_for: '2026-11-20' }, cfgAt: { recommended_leads: iso(20) } }, now);
const s4 = Object.fromEntries(c4.items.map(x => [x.key, x.state]));
t(s4.extension, 'missing'); t(s4.reports, 'missing'); t(s4.personas, 'warn');
// personas switched off
t(buildChecklist({ ...full, cfg: { ...full.cfg, personas_collect: 'off' } }, now).items.find(x => x.key === 'personas').state, 'missing');
console.log('setup-checks (checklist): ' + n + ' passed in total');
