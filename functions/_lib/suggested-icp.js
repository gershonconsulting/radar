// functions/_lib/suggested-icp.js (2026-12-02, app v1.30.0)
// "Suggested ICP": an ICP proposed from the account's personas (Sales Navigator Recommended Leads,
// config recommended_leads), refined by its own past leads (collected prospects). Olivier 2026-12-02: "an
// additional option ... suggested ICP, which is something that then we're going to use for the
// settings to be the ideal ICP for them", and "the user is going to have to validate it".
//
// Pure functions only (tests/suggested-icp.test.mjs). Nothing here writes: /api/suggested-icp shows
// the suggestion, and only a Validate press saves it as the account's ICP link
// (config salesnav_search_template), which the extension reads at the start of every run.

export const MIN_PERSONAS = 10;       // personas (Recommended Leads) needed to build a suggestion from them
export const MIN_LEADS = 20;          // without personas: titled past leads needed to build from leads alone
const LEAD_WEIGHT_MAX = 0.35;         // past leads refine personas with at most this weight...
const LEAD_WEIGHT_FULL_AT = 200;      // ...reached at this many past leads (fewer = proportionally less)
const TITLE_SHARE_MIN = 0.03;
const MAX_TITLES = 10;
const SHARE_MIN = { seniority: 0.12, industry: 0.08, size: 0.08, region: 0.1 };

// Sales Navigator filter ids. Seniority and headcount ids are fixed by Sales Navigator; industry and
// region ids are only the ones already used in Radar accounts' own ICP links (plus a few common ones).
// A value without a known id is shown as a hint but never put into the search link.
export const SENIORITY = [
  { id: '310', text: 'CXO', re: /\b(ceo|cto|cfo|coo|cmo|cso|cio|cpo|cro|chro|cbo|chief)\b/i },
  { id: '320', text: 'Owner / Partner', re: /\b(owner|founder|co-?founder|partner|g[ée]rant)\b/i },
  { id: '300', text: 'Vice President', re: /\b(vp|svp|evp|vice[- ]president)\b/i },
  { id: '220', text: 'Director', re: /\b(director|directeur|directrice|head of|head,|leiter|direktor)\b/i },
  { id: '210', text: 'Experienced Manager', re: /\b(manager|lead|responsable)\b/i }
];
export const HEADCOUNT = { '1-10': 'B', '11-50': 'C', '51-200': 'D', '201-500': 'E', '501-1000': 'F', '1001-5000': 'G', '5001-10000': 'H', '10001+': 'I' };
export const INDUSTRY_IDS = {
  'software development': '4', 'technology, information and internet': '6', 'it services and it consulting': '96',
  'biotechnology research': '12', 'biotechnology': '3238', 'pharmaceutical manufacturing': '15', 'medical equipment manufacturing': '17',
  'research services': '70', 'chemical manufacturing': '54', 'hospitals and health care': '14', 'financial services': '43',
  'advertising services': '80', 'marketing services': '1862', 'business consulting and services': '11', 'accounting': '47',
  'media production': '126', 'broadcast media production and distribution': '36', 'entertainment providers': '28',
  'computer games': '109', 'online audio and video media': '113', 'animation and post-production': '127',
  'radio and television broadcasting': '1633', 'online media': '3214', 'media and telecommunications': '3133',
  'breweries': '562', 'beverage manufacturing': '142', 'distilleries': '564', 'food and beverage services': '34', 'consumer goods': '3192'
};
export const REGION_IDS = {
  'United States': '103644278', 'France': '105015875', 'United Kingdom': '101165590', 'Canada': '101174742',
  'Germany': '101282230', 'Switzerland': '106693272'
};

const US_STATES = /,\s*(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia)\b/i;
export function countryOf(s) {
  const g = String(s || '').trim();
  if (!g) return '';
  if (/^(us|usa|u\.s\.a?\.?)$/i.test(g) || /united states|vereinigte staaten|[ée]tats-unis/i.test(g) || US_STATES.test(g)) return 'United States';
  if (/^(fr)$/i.test(g) || /france|frankreich/i.test(g)) return 'France';
  if (/^(gb|uk)$/i.test(g) || /united kingdom|england|scotland|royaume-uni/i.test(g)) return 'United Kingdom';
  if (/^(ca)$/i.test(g) || /canada|kanada/i.test(g)) return 'Canada';
  if (/^(de)$/i.test(g) || /germany|deutschland|allemagne/i.test(g)) return 'Germany';
  if (/^(ch)$/i.test(g) || /switzerland|schweiz|suisse/i.test(g)) return 'Switzerland';
  // Metro areas LinkedIn shows without a country ("Greater Chicago Area", "Berlin Metropolitan Area").
  if (/new york|chicago|boston|dallas|houston|san francisco|bay area|los angeles|seattle|atlanta|miami|denver|philadelphia|san diego|austin|washington dc|raleigh|minneapolis|detroit/i.test(g)) return 'United States';
  if (/munich|m[üu]nchen|berlin|hamburg|frankfurt|cologne|k[öo]ln|stuttgart|d[üu]sseldorf|passau|bavaria|bayern/i.test(g)) return 'Germany';
  if (/z[üu]rich|geneva|gen[èe]ve|basel|bern|lausanne|lucerne|luzern|zug/i.test(g)) return 'Switzerland';
  if (/london|manchester|birmingham|edinburgh|cambridge, uk|oxford, uk/i.test(g)) return 'United Kingdom';
  if (/paris|lyon|marseille|toulouse|bordeaux|lille|nantes/i.test(g)) return 'France';
  if (/toronto|montreal|montr[ée]al|vancouver|ottawa|calgary/i.test(g)) return 'Canada';
  if (g.indexOf(',') < 0 && /\b(area|metropolitan|region|greater)\b/i.test(g)) return '';
  const last = g.split(',').pop().trim();
  return last.length > 1 && last.length < 40 && !/\b(area|metropolitan)\b/i.test(last) ? last : '';
}
export function sizeLabel(range) {
  const m = String(range || '').replace(/[\s,.  ]/g, '').match(/^(\d+)(?:-(\d+)|\+)?/);
  if (!m) return '';
  const n = +m[1];
  return n <= 1 ? '1-10' : n < 11 ? '1-10' : n < 51 ? '11-50' : n < 201 ? '51-200' : n < 501 ? '201-500' : n < 1001 ? '501-1000' : n < 5001 ? '1001-5000' : n < 10001 ? '5001-10000' : '10001+';
}

// "VP of Sales | Advisor, at Acme" -> ["vp of sales", "advisor"]
const STOP = /^(at|chez|bei|@)$/i;
export function titlePhrases(title) {
  let t = String(title || '').replace(/\s+(at|chez|bei|@)\s+.*$/i, '').replace(/\([^)]*\)/g, ' ');
  return t.split(/\s*(?:\||\/|,|;|•|·|&|\+|\band\b|\bet\b|\bund\b|\s[-–—]\s)\s*/i)
    .map(s => s.replace(/[^\p{L}\p{N}' .-]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase())
    .filter(s => s.length >= 2 && s.split(' ').length <= 5 && !STOP.test(s));
}
// A title keyword is what the role is about. Seniority words alone ("Vice President", "Senior
// Director", "Global Head") are already covered by the Seniority filter, so they are dropped, and a
// leading seniority prefix is cut ("Head of Clinical Pharmacology" -> "Clinical Pharmacology",
// "Senior Medical Director" -> "Medical Director"). Role titles such as CEO or Founder stay.
const SENIORITY_WORDS = /^(?:(?:senior|sr|executive|exec|global|group|regional|associate|assistant|deputy|interim|acting|vice|president|vp|svp|evp|avp|director|head|lead|manager|principal|of|the|for|in)\b\.?\s*)+/i;
export function corePhrase(ph) {
  const s = String(ph || '').trim();
  const rest = s.replace(SENIORITY_WORDS, '').trim();
  if (!rest) return '';
  if (/^(of|for|in|the)\b/i.test(rest)) return '';
  return rest === s ? s : (rest.split(' ').length === 1 && /^(director|officer|manager)$/i.test(rest) ? '' : (s.match(/^chief\b/i) ? s : rest));
}
// Keeps the broadest of overlapping keywords: Sales Navigator's title search already matches
// "Clinical Development" inside "VP Clinical Development Oncology". A single generic word that only
// appears inside a kept phrase ("Development" vs "Clinical Development") is dropped instead.
function dedupeTitles(list) {
  const kept = [];
  for (const x of list) {
    const k = x.k, re = w => new RegExp('(^|\\s)' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)');
    if (kept.some(y => re(y.k).test(k))) continue;                 // a broader kept phrase covers it
    if (k.split(' ').length === 1 && list.some(y => y !== x && y.k.split(' ').length > 1 && re(k).test(y.k) && y.score >= x.score * 0.5) && !/^(ceo|cto|cfo|coo|cmo|cso|cio|cpo|cro|founder|co-founder|cofounder|owner|partner|president)$/.test(k)) continue;
    kept.push(x);
  }
  return kept;
}
const pretty = (s) => s.replace(/\b(ceo|cto|cfo|coo|cmo|cso|cio|cpo|cro|vp|svp|evp|r&d|qa|it|hr)\b/gi, m => m.toUpperCase()).replace(/(^|\s)([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bOf\b/g, 'of').replace(/\bAnd\b/g, 'and');

function share(counts, total, min, cap) {
  return Object.entries(counts).sort((a, b) => b[1] - a[1])
    .filter(([, n]) => total && n / total >= min).slice(0, cap)
    .map(([k, n]) => ({ k, n, pct: Math.round(n * 100 / total) }));
}

// recommended: [{ title, industry, size, geo }] = the account's personas (config recommended_leads).
// prospects: [{ title, country, grade }] = past leads Radar collected for this account (may be empty).
// Olivier 2026-12-02: the suggestion is based on the personas. Personas alone are enough; past leads
// only refine titles, seniority and locations, with a weight that grows with how many there are
// (at most LEAD_WEIGHT_MAX), so they never outvote the personas. Industries and company sizes come
// only from personas (past leads carry neither). With no personas, MIN_LEADS past leads still work.
export function buildSuggestion(prospects = [], recommended = []) {
  const all = (prospects || []).filter(p => p && String(p.title || '').trim());
  const graded = all.filter(p => /^[AB]$/i.test(String(p.grade || '')));
  const base = graded.length >= MIN_LEADS ? graded : all;
  const reco = (recommended || []).filter(l => l && (l.title || l.industry || l.size || l.geo));
  const usePersonas = reco.length >= MIN_PERSONAS;
  const persona = usePersonas ? reco : [];
  const leads = usePersonas ? base : (base.length >= MIN_LEADS ? base : []);
  if (!persona.length && !leads.length) {
    return { status: 'not_enough', reason: reco.length ? 'few_personas' : 'no_personas',
      based_on: { prospects: all.length, graded: graded.length, personas: reco.length },
      min_leads: MIN_LEADS, min_personas: MIN_PERSONAS };
  }
  const wl = !leads.length ? 0 : (!persona.length ? 1 : LEAD_WEIGHT_MAX * Math.min(1, leads.length / LEAD_WEIGHT_FULL_AT));
  const wp = persona.length ? 1 - wl : 0;
  const tally = (rows, keysOf) => { const c = {}; rows.forEach(r => new Set(keysOf(r)).forEach(k => { if (k) c[k] = (c[k] || 0) + 1; })); return c; };
  const mixed = (pc, lc, pn, ln) => {
    const sc = {}, n = {};
    Object.entries(pc).forEach(([k, v]) => { sc[k] = (sc[k] || 0) + wp * v / pn; n[k] = (n[k] || 0) + v; });
    if (ln) Object.entries(lc).forEach(([k, v]) => { sc[k] = (sc[k] || 0) + wl * v / ln; n[k] = (n[k] || 0) + v; });
    return Object.entries(sc).map(([k, v]) => ({ k, score: v, n: n[k], pct: Math.round(v * 100) })).sort((x, y) => y.score - x.score);
  };
  // Titles: phrases shared by several personas (and past leads), most frequent first.
  const kw = r => titlePhrases(r.title).map(corePhrase).filter(Boolean);
  const titles = dedupeTitles(mixed(tally(persona, kw), tally(leads, kw), persona.length, leads.length)
    .filter(x => x.n >= 2 && x.score >= TITLE_SHARE_MIN))
    .slice(0, MAX_TITLES).map(x => ({ text: pretty(x.k), n: x.n, pct: x.pct }));
  const senOf = r => { const s = SENIORITY.find(x => x.re.test(String(r.title || ''))); return s ? [s.id] : []; };
  const seniority = mixed(tally(persona, senOf), tally(leads, senOf), persona.length, leads.length)
    .filter(x => x.score >= SHARE_MIN.seniority).slice(0, 4)
    .map(x => ({ id: x.k, text: SENIORITY.find(s => s.id === x.k).text, n: x.n, pct: x.pct }));
  const ic = {}, zc = {};
  persona.forEach(l => { const i = String(l.industry || '').trim(); if (i) ic[i] = (ic[i] || 0) + 1; const z = sizeLabel(l.size); if (z) zc[z] = (zc[z] || 0) + 1; });
  const industries = share(ic, persona.filter(l => String(l.industry || '').trim()).length, SHARE_MIN.industry, 6)
    .map(x => ({ text: x.k, id: INDUSTRY_IDS[x.k.toLowerCase()] || null, n: x.n, pct: x.pct }));
  const sizes = share(zc, persona.filter(l => sizeLabel(l.size)).length, SHARE_MIN.size, 5)
    .map(x => ({ text: x.k, id: HEADCOUNT[x.k], n: x.n, pct: x.pct }))
    .sort((a, b) => a.id.localeCompare(b.id));
  // Regions: personas' locations, refined by past leads' countries (only rows with a known country count).
  const pGeo = persona.map(l => countryOf(l.geo)).filter(Boolean), lGeo = leads.map(p => countryOf(p.country)).filter(Boolean);
  const regions = mixed(tally(pGeo.map(c => ({ c })), r => [r.c]), tally(lGeo.map(c => ({ c })), r => [r.c]), pGeo.length || 1, lGeo.length)
    .filter(x => x.score >= SHARE_MIN.region).slice(0, 3).map(x => ({ text: x.k, id: REGION_IDS[x.k] || null, n: x.n, pct: x.pct }));
  return {
    status: 'ready',
    source: persona.length ? (leads.length ? 'personas+leads' : 'personas') : 'leads',
    based_on: { prospects: all.length, graded: graded.length, used: leads.length, used_graded: leads.length > 0 && base === graded,
      personas: persona.length, lead_weight: Math.round(wl * 100) },
    titles, seniority, industries, sizes, regions
  };
}

// ---- Sales Navigator search link ----
export function splitTopLevel(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of String(s || '')) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
// The Sales Navigator search link, in exactly the format of the ICP links Radar accounts use today
// (Olivier 2026-12-02: "the exact format of the sales navigator [link] we are using currently ... mine
// is the best to use"). Reference = Olivier's own ICP link:
//   https://www.linkedin.com/sales/search/people?query=(filters%3AList((type%3ACOMPANY_HEADCOUNT%2Cvalues%3AList((id%3AC%2Ctext%3A11-50%2CselectionType%3AINCLUDED)))%2C(type%3ACURRENT_TITLE%2C...)%2C...))&viewAllFilters=true
// - the query is encodeURIComponent of (filters:List(...)), so ( ) stay as they are and : , become %3A %2C;
// - each value's text is itself encodeURIComponent'd first, so a space ends up as %2520;
// - filters come in Sales Navigator's own order (FILTER_ORDER), INCLUDED values before EXCLUDED ones;
// - like Olivier's and Amos's links: 2nd degree connections (RELATIONSHIP S) and "not yet messaged"
//   (LEAD_INTERACTIONS LIMP excluded), unless the account's current link sets its own.
// recentSearchParam and sessionId are left out: LinkedIn adds them for the browser that runs the search.
// From the account's current ICP link, everything EXCLUDED (lead lists, companies, industries, titles)
// and its RELATIONSHIP / LEAD_INTERACTIONS filters are carried over, so validating never re-targets
// people or companies the account chose to leave out.
export const FILTER_ORDER = ['CURRENT_COMPANY', 'PAST_COMPANY', 'COMPANY_HEADCOUNT', 'COMPANY_TYPE', 'COMPANY_HEADQUARTERS',
  'CURRENT_TITLE', 'PAST_TITLE', 'FUNCTION', 'SENIORITY_LEVEL', 'YEARS_AT_CURRENT_COMPANY', 'YEARS_IN_CURRENT_POSITION',
  'YEARS_OF_EXPERIENCE', 'REGION', 'POSTAL_CODE', 'INDUSTRY', 'RELATIONSHIP', 'CONNECTION_OF', 'GROUP', 'SCHOOL',
  'PROFILE_LANGUAGE', 'LEAD_LIST', 'ACCOUNT_LIST', 'PERSONA', 'LEAD_INTERACTIONS', 'SAVED_LEADS_AND_ACCOUNTS'];
const CARRY_WHOLE = ['RELATIONSHIP', 'LEAD_INTERACTIONS'];
const DEFAULTS = {
  RELATIONSHIP: '(id:S,text:2nd%20degree%20connections,selectionType:INCLUDED)',
  LEAD_INTERACTIONS: '(id:LIMP,text:Messaged,selectionType:EXCLUDED)'
};
// Filters of a Sales Navigator link: [{ type, values: [raw value strings] }] in link order.
export function filtersOf(tpl) {
  let q = '';
  try { q = new URL(String(tpl || '').trim()).searchParams.get('query') || ''; } catch (e) { return []; }
  const k = q.indexOf('filters:List(');
  if (k < 0) return [];
  let i = k + 13, depth = 1; const start = i;
  for (; i < q.length && depth > 0; i++) { if (q[i] === '(') depth++; else if (q[i] === ')') depth--; }
  if (depth !== 0) return [];
  return splitTopLevel(q.slice(start, i - 1)).map(f => {
    const m = /^\(type:([A-Z_]+),values:List\((.*)\)\)$/.exec(f.trim());
    return m ? { type: m[1], values: splitTopLevel(m[2]) } : null;
  }).filter(Boolean);
}
// What the current link contributes to the new one: every EXCLUDED value, plus RELATIONSHIP and
// LEAD_INTERACTIONS as they are.
export function carriedFrom(tpl) {
  const out = {};
  filtersOf(tpl).forEach(f => {
    const vals = CARRY_WHOLE.includes(f.type) ? f.values : f.values.filter(v => /selectionType:EXCLUDED/.test(v));
    if (vals.length) out[f.type] = (out[f.type] || []).concat(vals);
  });
  return out;
}
// Kept for callers of the earlier version: the excluded lead/account lists and interactions.
export function exclusionsFrom(tpl) {
  const c = carriedFrom(tpl);
  return ['LEAD_LIST', 'ACCOUNT_LIST', 'LEAD_INTERACTIONS'].filter(t => c[t])
    .map(t => `(type:${t},values:List(${c[t].filter(v => !/selectionType:INCLUDED/.test(v)).join(',')}))`)
    .filter(x => !/List\(\)\)$/.test(x));
}
const clean = (s, n = 80) => String(s || '').replace(/[()\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const txt = (s) => encodeURIComponent(clean(s));
const idOk = (s) => /^[A-Za-z0-9]{1,12}$/.test(String(s || ''));

// pick: { titles: [text], seniority: [id], industries: [{id,text}], sizes: [id], regions: [{id,text}] }
export function normalizePick(p) {
  const arr = (a, n) => (Array.isArray(a) ? a : []).slice(0, n);
  const lookup = (map, id) => Object.entries(map).find(([, v]) => v === String(id));
  return {
    titles: [...new Set(arr(p && p.titles, 15).map(t => clean(t)).filter(t => t.length >= 2))],
    seniority: arr(p && p.seniority, 6).map(String).filter(id => SENIORITY.some(s => s.id === id)),
    industries: arr(p && p.industries, 10).map(x => ({ id: String(x && x.id || ''), text: clean(x && x.text) })).filter(x => idOk(x.id) && x.text),
    sizes: arr(p && p.sizes, 8).map(String).filter(id => Object.values(HEADCOUNT).includes(id)),
    regions: arr(p && p.regions, 6).map(x => ({ id: String(x && x.id || ''), text: clean(x && x.text) }))
      .filter(x => idOk(x.id) && x.text && (Object.values(REGION_IDS).includes(x.id) || lookup(REGION_IDS, x.id)))
  };
}
export function hasTarget(pick) { return !!(pick.titles.length || pick.seniority.length || pick.industries.length); }

export function searchUrlFrom(pickIn, previousTemplate = '') {
  const pick = normalizePick(pickIn);
  if (!hasTarget(pick)) return null;
  const byType = {};
  const add = (type, vals) => { if (vals.length) byType[type] = (byType[type] || []).concat(vals); };
  add('COMPANY_HEADCOUNT', pick.sizes.map(id => `(id:${id},text:${txt(Object.keys(HEADCOUNT).find(k => HEADCOUNT[k] === id))},selectionType:INCLUDED)`));
  add('CURRENT_TITLE', pick.titles.map(t => `(text:${txt(t)},selectionType:INCLUDED)`));
  add('SENIORITY_LEVEL', pick.seniority.map(id => `(id:${id},text:${txt(SENIORITY.find(s => s.id === id).text)},selectionType:INCLUDED)`));
  add('REGION', pick.regions.map(x => `(id:${x.id},text:${txt(x.text)},selectionType:INCLUDED)`));
  add('INDUSTRY', pick.industries.map(x => `(id:${x.id},text:${txt(x.text)},selectionType:INCLUDED)`));
  const carried = carriedFrom(previousTemplate);
  Object.keys(DEFAULTS).forEach(t => { if (!carried[t]) carried[t] = [DEFAULTS[t]]; });
  Object.entries(carried).forEach(([type, vals]) => {
    const have = new Set(byType[type] || []);
    // An excluded value the account set wins over the same value now suggested as included.
    const ex = vals.map(v => v.replace(/,selectionType:\w+\)$/, ''));
    byType[type] = (byType[type] || []).filter(v => !ex.includes(v.replace(/,selectionType:\w+\)$/, '')))
      .concat(vals.filter(v => !have.has(v)));
  });
  const rank = t => { const i = FILTER_ORDER.indexOf(t); return i < 0 ? FILTER_ORDER.indexOf('RELATIONSHIP') - 0.5 : i; };
  const f = Object.keys(byType).sort((a, b) => rank(a) - rank(b))
    .map(t => `(type:${t},values:List(${byType[t].filter(v => /selectionType:INCLUDED/.test(v)).concat(byType[t].filter(v => !/selectionType:INCLUDED/.test(v))).join(',')}))`);
  return 'https://www.linkedin.com/sales/search/people?query=' + encodeURIComponent(`(filters:List(${f.join(',')}))`) + '&viewAllFilters=true';
}

// Default pick = everything the suggestion found that has a Sales Navigator id.
export function defaultPick(s) {
  if (!s || s.status !== 'ready') return null;
  return {
    titles: s.titles.map(t => t.text),
    seniority: s.seniority.map(x => x.id),
    industries: s.industries.filter(x => x.id).map(x => ({ id: x.id, text: x.text })),
    sizes: s.sizes.map(x => x.id),
    regions: s.regions.filter(x => x.id).map(x => ({ id: x.id, text: x.text }))
  };
}

export function parseStored(v) { try { const o = JSON.parse(v || 'null'); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
export const isValidated = (stored) => !!(stored && stored.status === 'validated' && stored.url);
