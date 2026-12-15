// functions/_lib/bridge-stats.js (2026-12-11, app v1.31.0)
// Olivier: "We need to know how many level 1 bridges are working and how many bridges were invited
// to connect and the acceptance rate of these new invitations. Right now I don't see it."
//
// Pure functions (no I/O) behind GET /api/bridge-stats, shown on the Collections and Invitations pages.
//
// BRIDGES (table bridges):
//   first_degree  = active bridges whose connection is 1st (the only ones Sales Nav lets Radar read)
//   working       = first_degree bridges that produced >= 1 prospect in the last WORKING_DAYS days (last_yield_at)
//   idle          = first_degree - working
//   not_connected = active 2nd / 3rd degree bridges (skipped until they accept an invitation)
//
// INVITATIONS: the extension (1.18.0+) keeps its invite ledger in chrome.storage on the collecting
// desktop; the server only sees the run log it pushes (activity_log action='sync_log', detail.log[]).
// Counted from those events, de-duplicated per bridge, like radar_ext_activity():
//   invite:sent / invite:already-pending -> invited     invite:accepted -> accepted (bridge became 1st)
//   invite:failed                         -> failed      invite:not-possible -> not_possible
//   invite:summary / invite:none          -> latest `waiting` (2nd-degree bridges not invited yet)
//   acceptance_rate = accepted / invited (null while nothing was invited).

export const WORKING_DAYS = 30;
export const INVITES_SINCE = '2026-11-17T00:00:00Z';   // ext 1.18.0 (bridge invites) shipped 2026-11-18
const DAY = 86400000;

const deg = c => { const m = /^\s*([123])/.exec(String(c || '')); return m ? +m[1] : 0; };

export function bridgeStats(bridges, nowMs = Date.now()) {
  const s = { total: 0, active: 0, first_degree: 0, working: 0, idle: 0, second_degree: 0, third_degree: 0, unknown_degree: 0, not_connected: 0, working_days: WORKING_DAYS };
  const cutoff = nowMs - WORKING_DAYS * DAY;
  for (const b of bridges || []) {
    s.total++;
    if (b.active === false) continue;
    s.active++;
    const d = deg(b.connection);
    if (d === 1) {
      s.first_degree++;
      const y = b.last_yield_at ? Date.parse(b.last_yield_at) : NaN;
      if (y >= cutoff) s.working++;
    } else if (d === 2) s.second_degree++;
    else if (d === 3) s.third_degree++;
    else s.unknown_degree++;
  }
  s.idle = s.first_degree - s.working;
  s.not_connected = s.second_degree + s.third_degree;
  return s;
}

// rows: activity_log rows { at, detail: { log: [{ ts, msg, level, data }] } } for ONE owner.
export function inviteStatsFromLog(rows, nowMs = Date.now()) {
  const seen = new Set();
  const ev = [];
  for (const r of rows || []) {
    const log = r && r.detail && Array.isArray(r.detail.log) ? r.detail.log : [];
    for (const e of log) {
      if (!e || typeof e.msg !== 'string' || !e.msg.startsWith('invite:') || !e.ts) continue;
      const d = e.data || {};
      const k = e.ts + '|' + e.msg + '|' + (d.bridge || '');
      if (seen.has(k)) continue;
      seen.add(k);
      ev.push({ ts: e.ts, t: Date.parse(e.ts) || 0, msg: e.msg, d });
    }
  }
  ev.sort((a, b) => a.t - b.t);

  const invited = new Map(), accepted = new Map(), failed = new Map(), notPossible = new Map();
  let waiting = null, waitingAt = 0, expired = 0, lastSentAt = null, limitHit = null;
  const recent = [];
  const weekAgo = nowMs - 7 * DAY;
  let sent7 = 0, accepted7 = 0;
  for (const e of ev) {
    const name = String(e.d.bridge || '').trim();
    const key = name.toLowerCase();
    switch (e.msg) {
      case 'invite:sent':
      case 'invite:already-pending':
        if (key && !invited.has(key)) { invited.set(key, e); if (e.msg === 'invite:sent' && e.t >= weekAgo) sent7++; }
        if (e.msg === 'invite:sent') { lastSentAt = e.ts; recent.push({ at: e.ts, bridge: name, source: e.d.source || '', status: 'sent' }); }
        if (key) failed.delete(key);
        break;
      case 'invite:accepted':
        if (key && !accepted.has(key)) { accepted.set(key, e); if (e.t >= weekAgo) accepted7++; }
        recent.push({ at: e.ts, bridge: name, source: e.d.source || '', status: 'accepted' });
        break;
      case 'invite:failed':
        if (key && !invited.has(key)) failed.set(key, e);
        recent.push({ at: e.ts, bridge: name, source: '', status: 'failed', why: (e.d.result && (e.d.result.detail || e.d.result.status)) || '' });
        break;
      case 'invite:not-possible':
        if (key) notPossible.set(key, e);
        recent.push({ at: e.ts, bridge: name, source: '', status: 'not possible', why: e.d.why || '' });
        break;
      case 'invite:expired':
        expired = Math.max(expired, +e.d.count || 0);
        break;
      case 'invite:linkedin-limit':
        limitHit = e.ts;
        break;
      case 'invite:summary':
      case 'invite:none':
      case 'invite:off':
        if (e.d.waiting != null && e.t >= waitingAt) { waiting = +e.d.waiting || 0; waitingAt = e.t; }
        break;
    }
  }
  // An accepted bridge was invited even if its "sent" line fell out of the pushed log window.
  for (const [k, e] of accepted) if (!invited.has(k)) invited.set(k, e);
  // Failed / not possible = bridges never successfully invited.
  for (const k of invited.keys()) { failed.delete(k); notPossible.delete(k); }
  const nInv = invited.size, nAcc = accepted.size;
  return {
    invited: nInv,
    accepted: nAcc,
    pending: Math.max(0, nInv - nAcc),
    acceptance_rate: nInv ? Math.round(1000 * nAcc / nInv) / 10 : null,
    failed: failed.size,
    not_possible: notPossible.size,
    waiting_to_invite: waiting,
    expired,
    sent_7d: sent7,
    accepted_7d: accepted7,
    last_sent_at: lastSentAt,
    linkedin_limit_at: limitHit,
    recent: recent.slice(-25).reverse()
  };
}

export function inviteMode(configRows) {
  const v = String(((configRows || []).find(r => r && r.key === 'bridge_invites') || {}).value || '').trim().toLowerCase();
  return v === 'on' ? 'on' : v === 'dry' ? 'dry' : 'off';
}

export function accountStats({ bridges, logRows, config }, nowMs = Date.now()) {
  return { bridges: bridgeStats(bridges, nowMs), invites: { mode: inviteMode(config), ...inviteStatsFromLog(logRows, nowMs) } };
}

// Overall line for the admin "All accounts" table: plain sums, rate recomputed from the sums.
export function totals(accounts) {
  const t = { bridges: { first_degree: 0, working: 0, idle: 0, not_connected: 0, active: 0 }, invites: { invited: 0, accepted: 0, pending: 0, failed: 0, not_possible: 0, waiting_to_invite: 0, sent_7d: 0, accepted_7d: 0 } };
  for (const a of accounts) {
    for (const k in t.bridges) t.bridges[k] += +a.bridges[k] || 0;
    for (const k in t.invites) t.invites[k] += +a.invites[k] || 0;
  }
  t.invites.acceptance_rate = t.invites.invited ? Math.round(1000 * t.invites.accepted / t.invites.invited) / 10 : null;
  t.invites.accounts_on = accounts.filter(a => a.invites.mode === 'on').length;
  return t;
}
