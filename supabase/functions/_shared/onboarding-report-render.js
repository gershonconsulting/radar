// supabase/functions/_shared/onboarding-report-render.js (2026-12-02)
// Builds the weekly "all clients" Radar onboarding status email from per-account checklists
// (onboarding-checklist.js). Plain JS so tests/onboarding-report.test.mjs runs it under Node.
import { gaSubject, clientOf, personOf } from './ga-subject.js';

export const TASK_HOME = 'https://task.gershon.ai/projects';
const HOW = { manual: 'Manual', ai: 'With AI', automatic: 'Automatic' };
const SHORT = { salesnav_lists: 'Lists', icp: 'ICP', producing: 'Producing', extension: 'Extension', personas: 'Personas', reports: 'Reports' };
const COL = { done: ['#15803d', '#eafaf0', '&#10003;'], warn: ['#b45309', '#fff7e6', '!'], missing: ['#be2f2f', '#feecec', '&#10007;'] };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ISO week id, e.g. 2026-W49
export function isoWeek(ms) {
  const d = new Date(ms); const day = (d.getUTCDay() + 6) % 7;
  const th = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const y = th.getUTCFullYear(); const first = new Date(Date.UTC(y, 0, 4));
  const wk = 1 + Math.round(((th - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(wk).padStart(2, '0')}`;
}

// Task link for an account: its client's project in task.gershon.ai when known, else the projects list.
// registry: [{ radar_owner, company }], projects: [{ id, company_name, status }]
export function taskLinkFor(account, registry = [], projects = []) {
  const reg = registry.find((r) => r && r.radar_owner && r.radar_owner === account.owner_key);
  const company = (reg && reg.company) || account.client;
  const lc = String(company || '').toLowerCase();
  const open = projects.filter((p) => p && String(p.company_name || '').toLowerCase().includes(lc) && lc);
  const pick = open.find((p) => !/complete|done|closed|archiv/i.test(String(p.status || ''))) || open[0];
  return pick ? `${TASK_HOME}/${encodeURIComponent(pick.id)}` : TASK_HOME;
}

// accounts: [{ owner_key, name, client, checklist, task_url }]
export function renderReport(accounts, { nowMs = Date.now(), skipped = [] } = {}) {
  const list = [...accounts].sort((a, b) => (a.checklist.done - b.checklist.done) || String(a.client).localeCompare(String(b.client)));
  const complete = list.filter((a) => a.checklist.complete).length;
  const missingItems = list.reduce((n, a) => n + a.checklist.items.filter((i) => i.state !== 'done').length, 0);
  const week = isoWeek(nowMs);
  const elements = missingItems
    ? [`⚠ ${missingItems} item${missingItems === 1 ? '' : 's'} to fix`, `${complete} of ${list.length} accounts complete`]
    : [`${complete} of ${list.length} accounts complete`];
  const subject = gaSubject('Radar', 'All clients', 'Weekly onboarding status', elements);

  const cell = (st) => { const [fg, bg, sym] = COL[st] || COL.missing; return `<td style="text-align:center;padding:6px;background:${bg};color:${fg};font-weight:700">${sym}</td>`; };
  const head = `<tr><th style="text-align:left;padding:6px">Account</th>${Object.values(SHORT).map((h) => `<th style="padding:6px;font-size:12px">${h}</th>`).join('')}<th style="padding:6px">Done</th></tr>`;
  const rows = list.map((a) => `<tr style="border-top:1px solid #e2e8f0"><td style="padding:6px"><strong>${esc(a.client)}</strong><br><span style="color:#64748b;font-size:12px">${esc(a.name)}</span></td>${a.checklist.items.map((i) => cell(i.state)).join('')}<td style="padding:6px;text-align:center">${a.checklist.done}/${a.checklist.total}</td></tr>`).join('');

  const gaps = list.filter((a) => !a.checklist.complete).map((a) => {
    const lis = a.checklist.items.filter((i) => i.state !== 'done').map((i) =>
      `<li><strong>${esc(i.label)}</strong> (${i.state === 'warn' ? 'needs a look' : 'missing'}): ${esc(i.detail)} <em>${esc(HOW[i.fix.how] || i.fix.how)}:</em> ${esc(i.fix.text)}</li>`).join('');
    return `<h3 style="margin:18px 0 4px;font-size:15px">${esc(a.client)} <span style="color:#64748b;font-weight:400">${esc(a.name)}</span></h3><ul style="margin:0;padding-left:18px">${lis}</ul><p style="margin:4px 0 0"><a href="${esc(a.task_url)}" style="color:#FE1B04">Open in Task</a></p>`;
  }).join('');

  const html = `<div style="font-family:Arial,sans-serif;color:#1e293b;max-width:760px">
<p>Hello team,</p>
<p>${complete} of ${list.length} Radar accounts have their onboarding complete${missingItems ? `, and ${missingItems} item${missingItems === 1 ? '' : 's'} still need${missingItems === 1 ? 's' : ''} work` : ''}.</p>
<table style="border-collapse:collapse;font-size:13px;width:100%">${head}${rows}</table>
<p style="font-size:12px;color:#64748b">Lists = Sales Navigator lists for prospects and bridges. Producing = new prospects in the last 7 days. Extension = a run in the last 3 days. Personas = Recommended Leads read in the last 8 days. Reports = a daily report in the last 3 days.</p>
${gaps ? `<h2 style="font-size:17px;margin-top:22px">What to fix</h2>${gaps}` : '<p>Nothing to fix this week.</p>'}
${skipped.length ? `<p style="font-size:12px;color:#64748b">Not checked (account suspended): ${skipped.map(esc).join(', ')}.</p>` : ''}
<p>Each account sees the same checklist on its Radar Onboarding page: <a href="https://radar.gershon.ai/app" style="color:#FE1B04">radar.gershon.ai</a>.</p>
<p style="font-size:11px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:8px">Radar weekly onboarding report · ${week} · sent every Monday</p></div>`;

  const text = [`${complete} of ${list.length} Radar accounts have their onboarding complete.`, '',
    ...list.map((a) => `${a.client} (${a.name}): ${a.checklist.done}/${a.checklist.total}` +
      (a.checklist.complete ? '' : ' - to fix: ' + a.checklist.items.filter((i) => i.state !== 'done').map((i) => `${SHORT[i.key]} (${HOW[i.fix.how]})`).join(', ') + ` - ${a.task_url}`)),
    '', `Radar weekly onboarding report · ${week}`].join('\n');
  return { subject, html, text, week, complete, missingItems, accounts: list.length };
}

export function accountFrom(user, checklist, registry, projects) {
  const client = clientOf(user.display_name, user.email, user.owner_key);
  const a = { owner_key: user.owner_key, name: personOf(user.display_name || user.email || user.owner_key), client, checklist };
  a.task_url = taskLinkFor(a, registry, projects);
  return a;
}
