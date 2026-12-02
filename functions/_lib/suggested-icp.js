// functions/_lib/suggested-icp.js (2026-12-02, app v1.30.0)
// "Suggested ICP": an ICP proposed from the account's own past leads (collected prospects) and its
// personas (Sales Navigator Recommended Leads, config recommended_leads). Olivier 2026-12-02: "an
// additional option ... suggested ICP, which is something that then we're going to use for the
// settings to be the ideal ICP for them", and "the user is going to have to validate it".
//
// Pure functions only (tests/suggested-icp.test.mjs). Nothing here writes: /api/suggested-icp shows
// the suggestion, and only a Validate press saves it as the account's ICP link
// (config salesnav_search_template), which the extension reads at the start of every run.

export const MIN_LEADS = 20;          // fewer titled past leads than this = "not enough leads yet"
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
const pretty = (s) => s.replace(/\b(ceo|cto|cfo|coo|cmo|cso|cio|cpo|cro|vp|svp|evp|r&d|qa|it|hr)\b/gi, m => m.toUpperCase()).replace(/(^|\s)([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bOf\b/g, 'of').replace(/\bAnd\b/g, 'and');

function share(counts, total, min, cap) {
  return Object.entries(counts).sort((a, b) => b[1] - a[1])
    .filter(([, n]) => total && n / total >= min).slice(0, cap)
    .map(([k, n]) => ({ k, n, pct: Math.round(n * 100 / total) }));
}

// prospects: [{ title, country, grade }] collected by Radar for this account.
// recommended: [{ title, industry, size, geo }] from config recommended_leads (may be empty).
export function buildSuggestion(prospects = [], recommended = []) {
  const all = (prospects || []).filter(p => p && String(p.title || '').trim());
  const graded = all.filter(p => /^[AB]$/i.test(String(p.grade || '')));
  const base = graded.length >= MIN_LEADS ? graded : all;
  const reco = (recommended || []).filter(l => l && (l.title || l.industry || l.size || l.geo));
  if (base.length < MIN_LEADS) {
    return { status: 'not_enough', based_on: { prospects: all.length, graded: graded.length, personas: reco.length }, min_leads: MIN_LEADS };
  }
  // Titles: phrases shared by past leads (and personas), most frequent first.
  const tc = {};
  base.forEach(p => new Set(titlePhrases(p.title)).forEach(ph => { tc[ph] = (tc[ph] || 0) + 1; }));
  reco.forEach(l => new Set(titlePhrases(l.title)).forEach(ph => { tc[ph] = (tc[ph] || 0) + 1; }));
  const nT = base.length + reco.length;
  const titles = Object.entries(tc).filter(([, n]) => n >= Math.max(2, Math.ceil(nT * 0.02)))
    .sort((a, b) => b[1] - a[1]).slice(0, MAX_TITLES).map(([k, n]) => ({ text: pretty(k), n, pct: Math.round(n * 100 / nT) }));
  // Seniority from the same titles.
  const sc = {};
  [...base, ...reco].forEach(p => { const s = SENIORITY.find(x => x.re.test(String(p.title || ''))); if (s) sc[s.id] = (sc[s.id] || 0) + 1; });
  const seniority = share(sc, nT, SHARE_MIN.seniority, 4).map(x => ({ id: x.k, text: SENIORITY.find(s => s.id === x.k).text, n: x.n, pct: x.pct }));
  // Industries and company sizes come only from personas (prospects carry neither).
  const ic = {}, zc = {};
  reco.forEach(l => { const i = String(l.industry || '').trim(); if (i) ic[i] = (ic[i] || 0) + 1; const z = sizeLabel(l.size); if (z) zc[z] = (zc[z] || 0) + 1; });
  const industries = share(ic, reco.filter(l => l.industry).length, SHARE_MIN.industry, 6)
    .map(x => ({ text: x.k, id: INDUSTRY_IDS[x.k.toLowerCase()] || null, n: x.n, pct: x.pct }));
  const sizes = share(zc, reco.filter(l => sizeLabel(l.size)).length, SHARE_MIN.size, 5)
    .map(x => ({ text: x.k, id: HEADCOUNT[x.k], n: x.n, pct: x.pct }))
    .sort((a, b) => a.id.localeCompare(b.id));
  // Regions: past leads' countries and personas' locations.
  const rc = {}; let rn = 0;
  base.forEach(p => { const c = countryOf(p.country); if (c) { rc[c] = (rc[c] || 0) + 1; rn++; } });
  reco.forEach(l => { const c = countryOf(l.geo); if (c) { rc[c] = (rc[c] || 0) + 1; rn++; } });
  const regions = share(rc, rn, SHARE_MIN.region, 3).map(x => ({ text: x.k, id: REGION_IDS[x.k] || null, n: x.n, pct: x.pct }));
  return {
    status: 'ready',
    based_on: { prospects: all.length, graded: graded.length, used: base.length, used_graded: base === graded, personas: reco.length },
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
// Excluded lead/account lists of the current ICP link are kept, so validating never re-collects
// people the account already listed.
export function exclusionsFrom(tpl) {
  let q = '';
  try { q = new URL(String(tpl || '').trim()).searchParams.get('query') || ''; } catch (e) { return []; }
  const k = q.indexOf('filters:List(');
  if (k < 0) return [];
  let i = k + 13, depth = 1; const start = i;
  for (; i < q.length && depth > 0; i++) { if (q[i] === '(') depth++; else if (q[i] === ')') depth--; }
  if (depth !== 0) return [];
  return splitTopLevel(q.slice(start, i - 1)).filter(x => /^\(type:(LEAD_LIST|ACCOUNT_LIST|LEAD_INTERACTIONS)\b/.test(x) && !/selectionType:INCLUDED/.test(x));
}
const clean = (s, n = 80) => String(s || '').replace(/[(),:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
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
  const f = [];
  const inc = (type, vals) => vals.length && f.push(`(type:${type},values:List(${vals.join(',')}))`);
  inc('CURRENT_TITLE', pick.titles.map(t => `(text:${txt(t)},selectionType:INCLUDED)`));
  inc('SENIORITY_LEVEL', pick.seniority.map(id => `(id:${id},text:${txt(SENIORITY.find(s => s.id === id).text)},selectionType:INCLUDED)`));
  inc('INDUSTRY', pick.industries.map(x => `(id:${x.id},text:${txt(x.text)},selectionType:INCLUDED)`));
  inc('COMPANY_HEADCOUNT', pick.sizes.map(id => `(id:${id},text:${txt(Object.keys(HEADCOUNT).find(k => HEADCOUNT[k] === id))},selectionType:INCLUDED)`));
  inc('REGION', pick.regions.map(x => `(id:${x.id},text:${txt(x.text)},selectionType:INCLUDED)`));
  exclusionsFrom(previousTemplate).forEach(x => f.push(x));
  const query = `(filters:List(${f.join(',')}))`;
  return 'https://www.linkedin.com/sales/search/people?query=' + encodeURIComponent(query);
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
