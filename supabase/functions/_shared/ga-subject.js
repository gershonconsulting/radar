// Gershon.AI email subject standard (Olivier, 2026-12-01):
//   TOOL by Gershon.AI - CLIENT - What the email is about - Major elements
// See EMAIL_SUBJECT_STANDARD.md. Keep this file identical across Gershon repos.

const CLIENTS = [
  ['Altavia', ['anne bougel', 'abougel@altavia.co', 'hhrpkvfuao']],
  ['Flying Secoya', ['charles gachet-dieuzeide', 'cgd.tournage@gmail.com', 'charles@flyingsecoya.io', 'flyingsecoya.io']],
  ['Meteor Biotech', ['amos lee', 'amos.lee@meteorbiotech.com', 'amoslee89@gmail.com', 'rqmcgf1vcv', 'meteorbiotech.com']],
  ['MAbSilico', ['vincent puard', 'vincent@mabsilico.com', 'vincent.puard@gmail.com', 'cjzjzhqxqy', 'mabsilico.com']],
  ['Valos', ['dmitri petratchenko', 'dmitri.petratchenko@valos.it', 'ogsazfvhru', 'mikhaela miliotti', 'brone lenkeviciute', 'valos.it', 'valosboston.com']],
  ['PhiTech', ['tunahan cakir', 'tcakir@gmail.com', 'ozge.guney@phitech.bio', 'phitech.bio']],
  ['Amphasys', ['markus bernasconi', 'markus.bernasconi@amphasys.com', 'amphasys.com']],
  ['Enzymicals AG', ['david liese', 'dr. david liese', 'david.liese@enzymicals.com', 'david.liese12@gmail.com', 'mdjbnvgzwj', 'enzymicals.com']],
  ['Urban Factory', ['thierry zeitoun']],
  ['Gershon Consulting', ['olivier attia', 'oattia@gmail.com', 'olivier@gershonconsulting.com', 'gershonconsulting.com']],
  ['Talent Within Reach', ['olivier dirdarian']],
  ['WALLIX', ['wallix.com']],
];

const clean = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Company name for a person name, email, account key or domain. Falls back to "(Company)" in the
 *  label, then to the label itself, so nothing is ever dropped from the subject. */
export function clientOf(...keys) {
  for (const k of keys) {
    const v = clean(k).toLowerCase();
    if (!v) continue;
    const paren = clean(k).match(/\(([^)]+)\)\s*$/);
    if (paren) return paren[1].trim();
    const dom = v.includes('@') ? v.split('@')[1] : v;
    for (const [company, ids] of CLIENTS) if (ids.includes(v) || ids.includes(dom) || company.toLowerCase() === v) return company;
  }
  return clean(keys.find((k) => clean(k))) || 'Gershon Consulting';
}

/** Like clientOf, but NEVER returns a person: titles (Dr., Prof.) and trailing ellipses are ignored,
 *  a truncated name matches a known person by prefix, and an unknown account gives `fallback`. */
export function clientOfStrict(keys, fallback = 'All clients') {
  const list = (Array.isArray(keys) ? keys : [keys]).map(clean).filter(Boolean);
  const known = new Set(CLIENTS.map(([c]) => c));
  for (const k of list) {
    const base = k.replace(/\(([^)]+)\)\s*$/, '($1)');
    const r = clientOf(base);
    if (known.has(r) || /\([^)]+\)\s*$/.test(base)) return r;
    const n = k.replace(/\(([^)]*)\)\s*$/, '').replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, '').replace(/[….]+$/, '').trim().toLowerCase();
    if (!n) continue;
    const r2 = clientOf(n);
    if (known.has(r2)) return r2;
    if (n.length >= 5) for (const [company, ids] of CLIENTS) if (ids.some((id) => !id.includes('@') && !id.includes('.') && id.replace(/^dr\.\s+/, '').startsWith(n))) return company;
  }
  return fallback;
}

/** Person label without a trailing "(Company)". */
export function personOf(label) { return clean(label).replace(/\s*\([^)]*\)\s*$/, ''); }

/** TOOL by Gershon.AI - CLIENT - What - el1 · el2 */
export function gaSubject(tool, client, what, elements = []) {
  const els = (Array.isArray(elements) ? elements : [elements]).map(clean).filter(Boolean).join(' · ');
  return [`${clean(tool)} by Gershon.AI`, clean(client) || 'Gershon Consulting', clean(what), els].filter(Boolean).join(' - ');
}
