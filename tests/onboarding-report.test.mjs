import assert from 'node:assert/strict';
import { buildChecklist } from '../supabase/functions/_shared/onboarding-checklist.js';
import { renderReport, isoWeek, taskLinkFor, accountFrom, TASK_HOME } from '../supabase/functions/_shared/onboarding-report-render.js';

const now = Date.parse('2026-12-07T12:00:00Z'); // a Monday
const day = 86400000; const ago = (d) => new Date(now - d * day).toISOString();
const ICP = 'https://www.linkedin.com/sales/search/people?query=(filters:List())';
const LIST = 'https://www.linkedin.com/sales/lists/people/7508924285860683776';
let n = 0; const t = (a, b) => { assert.equal(a, b); n++; }; const ok = (v) => { assert.ok(v); n++; };

t(isoWeek(now), '2026-W50');
t(isoWeek(Date.parse('2026-01-01T00:00:00Z')), '2026-W01');
t(isoWeek(Date.parse('2027-01-01T00:00:00Z')), '2026-W53');

const full = { cfg: { salesnav_search_template: ICP, salesnav_list_url: LIST, salesnav_bridges_list_url: LIST, daily_report_sent_for: ago(1).slice(0, 10), personas_collect: 'on' },
  cfgAt: { recommended_leads: ago(2) }, last_prospect_at: ago(1), last_filed_at: ago(1), last_bridge_filed_at: ago(20),
  last_run_at: ago(0.5), waiting_prospects: 0, waiting_bridges: 0, new_prospects_7d: 9 };
const empty = { cfg: { daily_report_sent_for: ago(1).slice(0, 10) }, cfgAt: {}, last_prospect_at: null, last_filed_at: null,
  last_bridge_filed_at: null, last_run_at: null, waiting_prospects: 0, waiting_bridges: 0, new_prospects_7d: 0 };

const cFull = buildChecklist(full, now); const cEmpty = buildChecklist(empty, now);
t(cFull.complete, true);
t(cEmpty.complete, false);

const registry = [{ radar_owner: 'AAA', company: 'Acme Bio' }];
const projects = [{ id: 'p1', company_name: 'Acme Bio', status: 'Completed' }, { id: 'p 2', company_name: 'Acme Bio Inc', status: 'Active' }];
t(taskLinkFor({ owner_key: 'AAA', client: 'x' }, registry, projects), TASK_HOME + '/p%202');
t(taskLinkFor({ owner_key: 'ZZZ', client: 'Nobody' }, registry, projects), TASK_HOME);
t(taskLinkFor({ owner_key: 'ZZZ', client: '' }, registry, projects), TASK_HOME);

const a1 = accountFrom({ owner_key: 'AAA', display_name: 'Jane Roe (Acme Bio)', email: 'jane@acme.bio' }, cEmpty, registry, projects);
const a2 = accountFrom({ owner_key: 'BBB', display_name: 'Sam Poe (Beta)', email: 'sam@beta.io' }, cFull, registry, projects);
t(a1.task_url, TASK_HOME + '/p%202');

const r = renderReport([a2, a1], { nowMs: now, skipped: ['Old Client <x>'] });
t(r.accounts, 2); t(r.complete, 1); t(r.week, '2026-W50');
ok(r.subject.startsWith('Radar by Gershon.AI - All clients - Weekly onboarding status - ⚠ '));
ok(r.subject.includes('1 of 2 accounts complete'));
ok(r.missingItems >= 3);
ok(r.html.indexOf('Acme') < r.html.indexOf('Beta'));        // least complete first
ok(r.html.includes('href="' + TASK_HOME + '/p%202"'));
ok(r.html.includes('Old Client &lt;x&gt;'));                 // escaped
ok(!r.html.includes('<x>'));
ok(r.text.includes(TASK_HOME + '/p%202'));
ok(/With AI|Manual/.test(r.text));

const clean = renderReport([a2], { nowMs: now });
t(clean.missingItems, 0);
ok(clean.subject.endsWith('Weekly onboarding status - 1 of 1 accounts complete'));
ok(clean.html.includes('Nothing to fix this week.'));
console.log('onboarding-report: ' + n + ' passed');
