import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSuggestion, defaultPick, searchUrlFrom, normalizePick, titlePhrases, countryOf, sizeLabel, exclusionsFrom, MIN_LEADS, MIN_PERSONAS, isValidated, corePhrase } from '../functions/_lib/suggested-icp.js';
import { buildChecklist } from '../supabase/functions/_shared/onboarding-checklist.js';

let n = 0; const t = (a, b) => { assert.deepEqual(a, b); n++; }; const ok = (v, m) => { assert.ok(v, m); n++; };

// The extension's own ICP parser (salesnav-radar-extension/sync-core.js), loaded as-is.
const src = fs.readFileSync(new URL('../salesnav-radar-extension/sync-core.js', import.meta.url), 'utf8');
const grab = (name) => { const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); };
const icpFiltersFromTemplate = new Function(grab('splitTopLevel') + '\n' + grab('icpFiltersFromTemplate') + '\nreturn icpFiltersFromTemplate;')();

// helpers
t(titlePhrases('VP of Sales | Advisor at Acme Corp'), ['vp of sales', 'advisor']);
t(titlePhrases('CEO & Co-Founder (Stealth)'), ['ceo', 'co-founder']);
t(countryOf('San Diego, California, United States'), 'United States');
t(countryOf('US'), 'United States');
t(countryOf('Paris, Île-de-France, France'), 'France');
t(countryOf('Greater Chicago Area'), 'United States'); t(countryOf('Greater Munich Metropolitan Area'), 'Germany'); t(countryOf('Zürich Metropolitan Area'), 'Switzerland');
t(countryOf('Some Metropolitan Area'), ''); t(countryOf('Oslo, Norway'), 'Norway'); t(sizeLabel('2-10'), '1-10'); t(sizeLabel('myself only'), '');
t(sizeLabel('11-50'), '11-50'); t(sizeLabel('10,001+'), '10001+'); t(sizeLabel('201-500'), '201-500'); t(sizeLabel(''), '');

// personas alone are enough (Olivier 2026-12-02): few or no past leads still get a suggestion
const few = Array.from({ length: MIN_LEADS - 1 }, () => ({ title: 'CEO', country: 'US' }));
const reco = Array.from({ length: 40 }, (_, i) => ({ title: i % 2 ? 'Chief Executive Officer' : 'Head of Quality', industry: i % 3 ? 'Pharmaceutical Manufacturing' : 'Biotechnology Research', size: i % 2 ? '11-50' : '51-200', geo: 'Boston, Massachusetts, United States' }));
const sp = buildSuggestion([], reco);
t(sp.status, 'ready'); t(sp.source, 'personas'); t(sp.based_on.personas, 40); t(sp.based_on.used, 0);
t(sp.titles.map(x => x.text).sort(), ['Chief Executive Officer', 'Quality']);
t(sp.industries.map(x => x.id).sort(), ['12', '15']); t(sp.regions.map(x => x.text), ['United States']);
const s0 = buildSuggestion(few, reco);
t(s0.status, 'ready'); t(s0.source, 'personas+leads'); t(s0.based_on.prospects, MIN_LEADS - 1);
ok(s0.based_on.lead_weight > 0 && s0.based_on.lead_weight < 5, 'a few past leads barely move it');
// past leads never outvote personas, however many there are
const many = Array.from({ length: 2000 }, () => ({ title: 'Plant Manager', country: 'Germany', grade: 'A' }));
const sm = buildSuggestion(many, reco);
t(sm.based_on.lead_weight, 35);
t(sm.regions[0].text, 'United States');
ok(sm.titles.some(x => x.text === 'Chief Executive Officer') && sm.titles.some(x => x.text === 'Quality'), 'persona titles kept'); ok(sm.titles.find(x => x.text === 'Plant Manager').pct <= 35);
// no personas and few leads -> nothing suggested, and the reason says why
const n0 = buildSuggestion(few, []);
t(n0.status, 'not_enough'); t(n0.reason, 'no_personas'); ok(!('titles' in n0)); t(defaultPick(n0), null);
t(buildSuggestion([], reco.slice(0, MIN_PERSONAS - 1)).reason, 'few_personas');
t(buildSuggestion([], []).status, 'not_enough');
// two accounts with different personas get different suggestions
const recoB = Array.from({ length: 30 }, (_, i) => ({ title: i % 2 ? 'VP Clinical Pharmacology' : 'Head of Medical Affairs', industry: 'Pharmaceutical Manufacturing', size: '10001+', geo: 'Basel, Switzerland' }));
const sb2 = buildSuggestion([], recoB);
t(sb2.titles.map(x => x.text).sort(), ['Clinical Pharmacology', 'Medical Affairs']);
t(sb2.regions.map(x => x.text), ['Switzerland']); t(sb2.sizes.map(x => x.id), ['I']);
// title keywords: seniority words alone are dropped, a leading seniority prefix is cut
t(corePhrase('head of clinical pharmacology'), 'clinical pharmacology'); t(corePhrase('senior medical director'), 'medical director');
t(corePhrase('executive vice president'), ''); t(corePhrase('global head'), ''); t(corePhrase('vp'), '');
t(corePhrase('chief medical officer'), 'chief medical officer'); t(corePhrase('ceo'), 'ceo'); t(corePhrase('oncology'), 'oncology');

// enough leads
const pros = [];
for (let i = 0; i < 30; i++) pros.push({ title: i % 3 ? 'Quality Assurance Manager at Brewco' : 'Director of Laboratory Services', country: i % 5 ? 'US' : 'France', grade: i % 2 ? 'A' : 'C' });
pros.push({ title: '', country: 'US' });
const s = buildSuggestion(pros, []);
t(s.status, 'ready'); t(s.source, 'leads');
t(s.based_on.prospects, 30);
ok(s.titles.some(x => x.text === 'Quality Assurance Manager'), 'title found');
ok(s.titles.some(x => x.text === 'Laboratory Services'));
ok(s.seniority.some(x => x.id === '210') && s.seniority.some(x => x.id === '220'));
t(s.industries, []); t(s.sizes, []);
t(sp.sizes.map(x => x.id), ['C', 'D']); ok(sp.seniority.some(x => x.id === '310'));
t(s.regions[0], { text: 'United States', id: '103644278', n: s.regions[0].n, pct: s.regions[0].pct });
// uses only A/B leads when there are enough of them
const graded = pros.concat(Array.from({ length: 30 }, () => ({ title: 'Plant Manager', country: 'US', grade: 'B' })));
const sg = buildSuggestion(graded, []);
t(sg.based_on.used_graded, true);
t(sg.industries, []); t(sg.sizes, []);

// link: exactly the format of the ICP links accounts use today. REF has the structure of Olivier's own
// ICP link (Olivier 2026-12-02: "mine is the best to use"), with made-up list ids and names.
const v = (id, text, sel) => `(${id ? 'id:' + id + ',' : ''}text:${encodeURIComponent(text)},selectionType:${sel})`;
const F = (type, vals) => `(type:${type},values:List(${vals.join(',')}))`;
const REF = 'https://www.linkedin.com/sales/search/people?query=' + encodeURIComponent('(recentSearchParam:(id:5813268946,doLogHistory:true),filters:List(' + [
  F('CURRENT_COMPANY', [v('', 'consultancy', 'EXCLUDED')]),
  F('COMPANY_HEADCOUNT', [v('C', '11-50', 'INCLUDED'), v('D', '51-200', 'INCLUDED')]),
  F('COMPANY_HEADQUARTERS', [v('103644278', 'United States', 'EXCLUDED')]),
  F('CURRENT_TITLE', [v('', 'Owner', 'INCLUDED'), v('8', 'Chief Executive Officer', 'INCLUDED'), v('3', 'Consultant', 'EXCLUDED')]),
  F('YEARS_AT_CURRENT_COMPANY', [v('3', '3 to 5 years', 'INCLUDED')]),
  F('REGION', [v('103644278', 'United States', 'EXCLUDED')]),
  F('INDUSTRY', [v('80', 'Advertising Services', 'EXCLUDED'), v('47', 'Accounting', 'EXCLUDED')]),
  F('RELATIONSHIP', [v('S', '2nd degree connections', 'INCLUDED')]),
  F('LEAD_LIST', [v('1111', 'Recently Accepted Connections and InMails', 'EXCLUDED'), v('2222', 'Recommended Leads', 'EXCLUDED')]),
  F('LEAD_INTERACTIONS', [v('LIMP', 'Messaged', 'EXCLUDED')])
].join(',') + '))') + '&sessionId=abc%3D%3D&viewAllFilters=true';
const rawQuery = (u) => u.slice(u.indexOf('query=') + 6).split('&')[0];
const decodedFilters = (u) => { const q = decodeURIComponent(rawQuery(u)); return q.slice(q.indexOf('filters:List(')); };
const typesOf = (u) => [...decodedFilters(u).matchAll(/\(type:([A-Z_]+),values:List\(/g)].map(m => m[1]);
const valuesOf = (u) => [...decodedFilters(u).matchAll(/\((?:id:[^,()]+,)?text:[^,()]+,selectionType:(?:INCLUDED|EXCLUDED)\)/g)].map(m => m[0]);
const VALUE = /^\((id:[A-Za-z0-9]+,)?text:[A-Za-z0-9%._~!*'-]+,selectionType:(INCLUDED|EXCLUDED)\)$/;
ok(valuesOf(REF).every(x => VALUE.test(x)), 'the reference fits the value pattern');
ok(/&viewAllFilters=true$/.test(REF));

const smix = buildSuggestion(Array.from({ length: 200 }, () => ({ title: 'Quality Assurance Manager', country: 'US' })), reco);
const pick = defaultPick(smix);
const fresh = searchUrlFrom(pick, '');                       // account with no ICP link yet
ok(fresh.startsWith('https://www.linkedin.com/sales/search/people?query=(filters%3AList((type%3A'), 'same opening as the reference');
ok(fresh.endsWith('&viewAllFilters=true'));
ok(!/[ :,]/.test(rawQuery(fresh)), 'query encoded like the reference (: and , as %3A %2C)');
ok(rawQuery(fresh).includes('%2520'), 'value text double-encoded like the reference (space = %2520)');
ok(valuesOf(fresh).length > 0 && valuesOf(fresh).every(x => VALUE.test(x)), 'every value has the reference shape');
t(typesOf(fresh), ['COMPANY_HEADCOUNT', 'CURRENT_TITLE', 'SENIORITY_LEVEL', 'REGION', 'INDUSTRY', 'RELATIONSHIP', 'LEAD_INTERACTIONS']);
ok(fresh.includes('(type%3ARELATIONSHIP%2Cvalues%3AList((id%3AS%2Ctext%3A2nd%2520degree%2520connections%2CselectionType%3AINCLUDED)))'), 'byte-identical RELATIONSHIP filter');
ok(fresh.includes('(type%3ALEAD_INTERACTIONS%2Cvalues%3AList((id%3ALIMP%2Ctext%3AMessaged%2CselectionType%3AEXCLUDED)))'), 'byte-identical LEAD_INTERACTIONS filter');
ok(fresh.includes('(id%3AC%2Ctext%3A11-50%2CselectionType%3AINCLUDED)'), 'headcount value byte-identical to the reference');
// filter order follows the reference wherever both have the type
const refOrder = typesOf(REF), common = typesOf(fresh).filter(x => refOrder.includes(x));
t(common, refOrder.filter(x => common.includes(x)));

// built over an account's current link: its exclusions, relationship and interactions are kept
const url = searchUrlFrom(pick, REF);
const tps = typesOf(url);
t(tps, ['CURRENT_COMPANY', 'COMPANY_HEADCOUNT', 'COMPANY_HEADQUARTERS', 'CURRENT_TITLE', 'SENIORITY_LEVEL', 'REGION', 'INDUSTRY', 'RELATIONSHIP', 'LEAD_LIST', 'LEAD_INTERACTIONS']);
ok(!tps.includes('YEARS_AT_CURRENT_COMPANY'), 'included filters of the old link are replaced, not carried');
const dec = decodedFilters(url);
ok(dec.includes('(id:3,text:Consultant,selectionType:EXCLUDED)') && dec.includes('(id:80,text:Advertising%20Services,selectionType:EXCLUDED)'));
ok(dec.includes('(id:2222,text:Recommended%20Leads,selectionType:EXCLUDED)'));
ok(!dec.includes('(text:Owner,selectionType:INCLUDED)'), 'old included titles are not carried');
ok(/type:CURRENT_TITLE,values:List\(\(text:Quality/.test(dec), 'included values come before excluded ones');
t((dec.match(/type:RELATIONSHIP/g) || []).length, 1);
// the extension reads both links the same way
const pRef = icpFiltersFromTemplate(REF), pNew = icpFiltersFromTemplate(url);
ok(pRef && pNew, 'extension parses the reference and the suggested link');
t(pNew.hasInteractions, pRef.hasInteractions);
t(pNew.kept.filter(x => pRef.kept.includes(x)), pRef.kept.filter(x => pNew.kept.includes(x)));
ok(pNew.filters.includes('(text:Quality%20Assurance%20Manager,selectionType:INCLUDED)'));
ok(pNew.filters.includes('(text:Chief%20Executive%20Officer,selectionType:INCLUDED)'));
ok(pNew.filters.includes('(id:15,text:Pharmaceutical%20Manufacturing,selectionType:INCLUDED)'));
const prev = REF;
t(exclusionsFrom(REF).length, 2);
// commas in a name stay, encoded the way LinkedIn does
ok(searchUrlFrom({ titles: ['CEO'], industries: [{ id: '6', text: 'Technology, Information and Internet' }] }, '').includes('text%3ATechnology%252C%2520Information%2520and%2520Internet'));

// edits are cleaned: injected filter syntax cannot break out of a title
const evil = normalizePick({ titles: ['CEO),(type:GROUP,values:List((id:1', '  '], seniority: ['999', '310'], industries: [{ id: '15);', text: 'x' }], sizes: ['Z', 'C'], regions: [{ id: '123', text: 'Mars' }] });
t(evil.seniority, ['310']); t(evil.industries, []); t(evil.sizes, ['C']); t(evil.regions, []);
const eurl = searchUrlFrom(evil, '');
t(typesOf(eurl), ['COMPANY_HEADCOUNT', 'CURRENT_TITLE', 'SENIORITY_LEVEL', 'RELATIONSHIP', 'LEAD_INTERACTIONS']);
ok(!/type:GROUP/.test(decodedFilters(eurl).replace(/text:[^,]*/g, '')), 'the injected text stays inside its value');
t(searchUrlFrom({ sizes: ['C'] }, ''), null);   // a size alone is not an ICP
t(searchUrlFrom({}, ''), null);

// checklist: a validated suggested ICP counts as done straight away
const now = Date.parse('2026-12-02T15:00:00Z');
const base = { cfg: { salesnav_search_template: url }, cfgAt: {}, last_prospect_at: null, last_filed_at: null, last_bridge_filed_at: null, last_run_at: null, waiting_prospects: 0, waiting_bridges: 0, new_prospects_7d: 0 };
const icpItem = (d) => buildChecklist(d, now).items.find(i => i.key === 'icp');
t(icpItem(base).state, 'warn');
const rec = { status: 'validated', url, validated_at: '2026-12-02T14:00:00Z' };
t(icpItem({ ...base, cfg: { ...base.cfg, suggested_icp: JSON.stringify(rec) } }).state, 'done');
ok(/Suggested ICP validated/.test(icpItem({ ...base, cfg: { ...base.cfg, suggested_icp: JSON.stringify(rec) } }).detail));
t(icpItem({ ...base, cfg: { salesnav_search_template: prev, suggested_icp: JSON.stringify(rec) } }).state, 'warn'); // link changed since
t(icpItem({ ...base, cfg: {} }).state, 'missing');
t(isValidated(rec), true); t(isValidated({ status: 'draft', url }), false); t(isValidated(null), false);

console.log('suggested-icp: ' + n + ' passed');
