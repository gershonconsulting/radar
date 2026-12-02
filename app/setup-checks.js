/* Radar - Settings green checks + bridge invitation switch (app v1.29.0, 2026-12-02)
 * Olivier 2026-12-02: "in the settings, when we put them, we don't have a green check to let us know
 * that it's actually being fulfilled and complete" and "I don't see where is the settings for the on
 * off of invitation of bridges".
 *  1) A status badge next to the ICP link, the Prospects list and the Bridges list in Settings, from
 *     /api/setup-status: Working (Radar used it in the last 14 days), Saved (nothing waiting yet),
 *     Saved but not used, Missing, or Not a valid link. Re-checked after each save.
 *  2) A "Bridge invitations" card with an On/Off switch, from /api/bridge-invites (config key
 *     bridge_invites, read by the Chrome extension at the start of each run).
 *  3) "Radar checklist" at the top of the Onboarding page: the 6 items Olivier listed (Sales Navigator lists,
 *     ICP, producing prospects, extension, personas, reports), each Done / Needs a look / Missing, and for
 *     what is not done whether it is fixed by hand (Manual), with the platform's AI (With AI) or by itself
 *     (Automatic), with a button to the page that fixes it. Same logic as the weekly onboarding email
 *     (supabase/functions/_shared/onboarding-checklist.js).
 * Loaded into the app page by functions/_middleware.js (item 12). Owner always comes from the session.
 */
(function () {
  'use strict';
  var STATUS_API = '/api/setup-status';
  var INVITES_API = '/api/bridge-invites';
  var STYLE = {
    ok:   'background:#eafaf0;color:#15803d;border:1px solid #bbe8cd',
    warn: 'background:#fff7e6;color:#b45309;border:1px solid #fcd9a5',
    bad:  'background:#feecec;color:#be2f2f;border:1px solid #f9c9c9',
    ai:   'background:#e8f2fe;color:#1d4ed8;border:1px solid #bcd9fb',
    plain:'background:#f1f5f9;color:#334155;border:1px solid #e2e8f0'
  };

  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso); if (isNaN(d)) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function badgeFor(kind, s, freshDays) {
    var st = s && s.state, when = fmtDate(s && s.last_used_at);
    if (st === 'working') return { tone: 'ok', text: '✓ Working', tip: kind === 'icp' ? 'Radar found new prospects with this link' + (when ? ' (last on ' + when + ')' : '') : 'Radar filed leads into this list' + (when ? ' (last on ' + when + ')' : '') };
    if (st === 'ready') return { tone: 'ok', text: '✓ Saved', tip: 'Saved. Nothing is waiting to be filed into this list yet.' };
    if (st === 'unused') return { tone: 'warn', text: kind === 'icp' ? '! Saved, no new prospects in ' + freshDays + ' days' : '! Saved, not used in ' + freshDays + ' days', tip: kind === 'icp' ? 'The link is saved but Radar has found no new prospects with it lately. Check that the Chrome extension is running.' : (s.waiting || 0) + ' waiting to be filed. Check that the Chrome extension is running.' };
    if (st === 'invalid') return { tone: 'bad', text: '✗ Not a valid link', tip: kind === 'icp' ? 'This is not a Sales Navigator people-search link.' : 'This is not a Sales Navigator lead list link.' };
    if (st === 'missing') return { tone: 'bad', text: '✗ Missing', tip: 'Nothing saved yet.' };
    return null;
  }
  function putBadge(anchor, id, b) {
    if (!anchor) return;
    var old = document.getElementById(id); if (old) old.remove();
    if (!b) return;
    var span = document.createElement('span');
    span.id = id;
    span.title = b.tip || '';
    span.setAttribute('style', STYLE[b.tone] + ';display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;font-size:0.75rem;font-weight:600;vertical-align:middle');
    span.textContent = b.text;
    anchor.appendChild(span);
  }
  function labelOf(inputId) {
    var inp = document.getElementById(inputId);
    var field = inp && inp.closest('.field');
    return field ? field.querySelector('label') : null;
  }

  // ---------- Onboarding page checklist ----------
  var HOW = { manual: 'Manual', ai: 'With AI', automatic: 'Automatic' };
  var VIEW_LABEL = { settings: 'Open Settings', personas: 'Open Personas', intelligence: 'Open Intelligence', extension: 'Install steps' };
  var MARK = {
    done: { tone: 'ok', sym: '\u2713', word: 'Done' },
    warn: { tone: 'warn', sym: '!', word: 'Needs a look' },
    missing: { tone: 'bad', sym: '\u2717', word: 'Missing' }
  };
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function paintChecklist(cl) {
    var wrap = document.getElementById('onboardingWrap');
    if (!wrap || !wrap.parentNode || !cl || !cl.items) return;
    var box = document.getElementById('radarChecklist');
    if (!box) {
      box = document.createElement('div');
      box.id = 'radarChecklist';
      box.className = 'settings-card';
      box.setAttribute('style', 'max-width:820px');
      wrap.parentNode.insertBefore(box, wrap);
      box.addEventListener('click', function (e) {
        var b = e.target && e.target.closest && e.target.closest('[data-goto]');
        if (b && typeof window.showView === 'function') { e.preventDefault(); try { window.showView(b.getAttribute('data-goto')); } catch (err) {} }
      });
    }
    var rows = cl.items.map(function (it, i) {
      var m = MARK[it.state] || MARK.missing;
      var fix = '';
      if (it.state !== 'done' && it.fix) {
        fix = '<div style="margin-top:6px;font-size:0.82rem"><span style="' + STYLE[it.fix.how === 'ai' ? 'ai' : 'plain'] + ';padding:1px 7px;border-radius:999px;font-weight:600;margin-right:6px">' + esc(HOW[it.fix.how] || it.fix.how) + '</span>' + esc(it.fix.text) +
          (it.fix.view && VIEW_LABEL[it.fix.view] ? ' <a href="#" data-goto="' + esc(it.fix.view) + '" style="color:var(--brand,#FE1B04);font-weight:600;margin-left:4px">' + VIEW_LABEL[it.fix.view] + ' &rarr;</a>' : '') + '</div>';
      }
      return '<div style="display:flex;gap:12px;padding:10px 0;border-top:' + (i ? '1px solid var(--line,#e2e8f0)' : '0') + '">' +
        '<div style="' + STYLE[m.tone] + ';flex:0 0 26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700">' + m.sym + '</div>' +
        '<div style="flex:1"><div style="font-weight:600">' + (i + 1) + '. ' + esc(it.label) + ' <span style="font-weight:500;font-size:0.78rem;color:var(--muted,#64748b)">' + m.word + '</span></div>' +
        '<div style="font-size:0.85rem;color:var(--muted,#64748b)">' + esc(it.detail) + '</div>' + fix + '</div></div>';
    }).join('');
    box.innerHTML = '<h2>Radar checklist <span style="' + STYLE[cl.complete ? 'ok' : 'warn'] + ';display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;font-size:0.75rem;font-weight:600;vertical-align:middle">' +
      cl.done + ' of ' + cl.total + ' done</span></h2><p>What this account needs for Radar to run on its own. Re-checked each time you open this page.</p>' + rows;
  }

  function loadStatus() {
    fetch(STATUS_API, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.success) return;
        paintChecklist(j.checklist);
        var days = j.fresh_days || 14;
        putBadge(labelOf('inputIcpTemplate'), 'scIcp', badgeFor('icp', j.icp, days));
        putBadge(labelOf('inputSalesNavList'), 'scList', badgeFor('list', j.prospects_list, days));
        putBadge(labelOf('inputSalesNavBridgesList'), 'scBList', badgeFor('list', j.bridges_list, days));
      })
      .catch(function () {});
  }

  // ---------- Bridge invitations card ----------
  function invitesCard() {
    if (document.getElementById('bridgeInvitesCard')) return document.getElementById('bridgeInvitesCard');
    var listInp = document.getElementById('inputSalesNavBridgesList');
    var after = listInp && listInp.closest('.settings-card');
    if (!after || !after.parentNode) return null;
    var card = document.createElement('div');
    card.className = 'settings-card';
    card.id = 'bridgeInvitesCard';
    card.innerHTML =
      '<h2>Bridge invitations</h2>' +
      '<p>LinkedIn only lets Radar search the network of people you are connected to. When this is on, Radar sends a connection invitation to the bridges you are not yet connected to, within LinkedIn-safe daily limits. Applies from the next collection run.</p>' +
      '<label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-weight:600">' +
      '<input type="checkbox" id="bridgeInvitesToggle" style="width:18px;height:18px"> <span id="bridgeInvitesLabel">Invite bridges</span></label>' +
      '<div id="bridgeInvitesStatus" style="margin-top:8px;font-size:0.85rem;color:var(--muted)"></div>';
    after.parentNode.insertBefore(card, after.nextSibling);
    var box = card.querySelector('#bridgeInvitesToggle');
    box.addEventListener('change', function () { saveInvites(box.checked ? 'on' : 'off'); });
    return card;
  }
  function paintInvites(j) {
    var card = invitesCard(); if (!card) return;
    var box = card.querySelector('#bridgeInvitesToggle');
    var lbl = card.querySelector('#bridgeInvitesLabel');
    var st = card.querySelector('#bridgeInvitesStatus');
    box.checked = j.mode === 'on';
    box.disabled = j.can_edit === false;
    lbl.textContent = j.mode === 'on' ? 'Invite bridges: On' : 'Invite bridges: Off';
    putBadge(card.querySelector('h2'), 'scInv', j.mode === 'on' ? { tone: 'ok', text: '✓ On' } : (j.mode === 'dry' ? { tone: 'warn', text: 'Test mode', tip: 'Radar lists who it would invite but sends nothing.' } : { tone: 'warn', text: 'Off' }));
    st.textContent = j.can_edit === false ? 'Your access level cannot change Settings.' :
      (j.mode === 'dry' ? 'Test mode: Radar lists who it would invite but sends nothing. Switch on to send.' : '');
  }
  function loadInvites() {
    fetch(INVITES_API, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.success) paintInvites(j); })
      .catch(function () {});
  }
  function saveInvites(mode) {
    var st = document.getElementById('bridgeInvitesStatus');
    if (st) st.textContent = 'Saving…';
    fetch(INVITES_API, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: mode }) })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) {
        if (j && j.success) { loadInvites(); if (st) st.textContent = 'Saved. Applies from the next collection run.'; }
        else { if (st) st.textContent = (j && j.error) || 'Could not save.'; loadInvites(); }
      })
      .catch(function () { if (st) st.textContent = 'Could not save.'; loadInvites(); });
  }

  // Re-check after the existing Save buttons (Settings and Onboarding) finish their hub call.
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('button');
    var on = b && b.getAttribute('onclick') || '';
    if (/saveIcpTemplate|saveSalesNavList|obSaveIcp|obSaveLists/.test(on)) setTimeout(loadStatus, 2500);
    if (/showView\('setup'\)/.test(on)) setTimeout(loadStatus, 50);
  }, true);

  window.radarSetupChecksReload = function () { loadStatus(); };

  function start() {
    if (!document.getElementById('view-settings') && !document.getElementById('view-setup')) return;
    loadStatus();
    loadInvites();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
