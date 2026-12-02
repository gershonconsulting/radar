/* Radar - Settings > ICP "Suggested ICP" (app v1.30.0, 2026-12-02)
   Built from the account's personas, refined by its past leads, by /api/suggested-icp. The user reviews and edits it,
   then presses Validate: only then is it saved as the account's ICP link and used by Radar's runs.
   Accounts with too few past leads see "not enough leads yet" and no suggestion. */
(function () {
  'use strict';
  var API = '/api/suggested-icp';
  var data = null, armed = false;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var STYLE = '#sicpBox{margin-top:16px;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;background:#fafbfc}' +
    '#sicpBox h4{margin:0 0 4px;font-size:15px}#sicpBox .sicp-sub{color:#64748b;font-size:12.5px;margin-bottom:10px}' +
    '#sicpBox .sicp-grp{margin:10px 0 4px;font-weight:600;font-size:13px}#sicpBox label.sicp-chip{display:inline-flex;align-items:center;gap:5px;margin:3px 10px 3px 0;font-size:13px}' +
    '#sicpBox .sicp-pct{color:#94a3b8;font-size:11.5px}#sicpBox .sicp-off{color:#94a3b8}#sicpBox textarea{width:100%;box-sizing:border-box;font-size:13px}' +
    '#sicpBox .sicp-ok{color:#15803d;font-weight:600}#sicpBox .sicp-warn{color:#b45309}#sicpBox .sicp-actions{margin-top:12px;display:flex;gap:10px;flex-wrap:wrap;align-items:center}' +
    '#sicpBox a.sicp-link{color:var(--brand,#FE1B04);font-weight:600;font-size:13px}' +
    '#sicpBox .sicp-url{display:block;margin:4px 0 6px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;font-family:ui-monospace,Menlo,monospace;font-size:11.5px;line-height:1.45;word-break:break-all;max-height:7.5em;overflow:auto;color:#1d4ed8;text-decoration:underline}' +
    '#sicpBox details{margin-top:12px}#sicpBox summary{cursor:pointer;font-weight:600;font-size:13px}';

  function anchor() {
    var st = document.getElementById('icpTemplateStatus');
    if (!st) return null;
    var box = document.getElementById('sicpBox');
    if (!box) {
      if (!document.getElementById('sicpStyle')) { var s = document.createElement('style'); s.id = 'sicpStyle'; s.textContent = STYLE; document.head.appendChild(s); }
      box = document.createElement('div'); box.id = 'sicpBox';
      st.parentNode.insertBefore(box, st.nextSibling);
      box.addEventListener('click', onClick);
      box.addEventListener('change', function () { armed = false; refreshPreview(); });
    }
    return box;
  }

  function chips(name, list, checked, disabledNoId) {
    if (!list || !list.length) return '<div class="sicp-off" style="font-size:12.5px">Nothing clear enough to suggest.</div>';
    return list.map(function (x, i) {
      var noId = disabledNoId && !x.id;
      var on = !noId && checked(x);
      return '<label class="sicp-chip' + (noId ? ' sicp-off' : '') + '"><input type="checkbox" data-grp="' + name + '" data-i="' + i + '"' + (on ? ' checked' : '') + (noId ? ' disabled' : '') + '> ' +
        esc(x.text) + ' <span class="sicp-pct">' + (x.pct != null ? x.pct + '%' : '') + (noId ? ' - add it in Sales Navigator yourself' : '') + '</span></label>';
    }).join('');
  }

  function render() {
    var box = anchor(); if (!box || !data) return;
    var s = data.suggestion || {}, v = data.validated, b = s.based_on || {};
    var head = '<h4>Suggested ICP</h4>';
    if (s.status !== 'ready') {
      var why = s.reason === 'few_personas'
        ? 'Only ' + esc(b.personas || 0) + ' personas so far. Radar needs at least ' + esc(s.min_personas || 10) + ' to suggest an ICP.'
        : 'No personas yet for this account. Radar reads them from the Sales Navigator Recommended Leads list when the Chrome extension runs.';
      box.innerHTML = head + '<div class="sicp-warn">' + why + '</div>' +
        '<div class="sicp-sub" style="margin-top:6px">Paste a Sales Navigator search above for now. The suggestion appears here once the personas are read' + ((b.prospects || 0) ? '' : ' (or once Radar has collected ' + esc(s.min_leads || 20) + ' prospects)') + '.</div>';
      return;
    }
    var pick = (v && v.pick) || data.pick || {};
    var has = function (arr, f) { return function (x) { return (arr || []).some(function (y) { return f(y) === f(x); }); }; };
    var idOf = function (y) { return typeof y === 'object' ? String(y.id) : String(y); };
    var titles = (pick.titles && pick.titles.length ? pick.titles : s.titles.map(function (t) { return t.text; }));
    box.innerHTML = head +
      '<div class="sicp-sub">' + (b.personas ? 'Built from your ' + esc(b.personas) + ' personas (Sales Navigator Recommended Leads)' + (b.used ? ', refined with ' + esc(b.used) + (b.used_graded ? ' best-graded (A/B)' : '') + ' past prospects' : '') : 'Built from ' + esc(b.used) + (b.used_graded ? ' of your best-graded (A/B)' : '') + ' past prospects (no personas read yet)') + '. Radar does not use it until you validate it.</div>' +
      (v ? '<div class="' + (v.in_use ? 'sicp-ok' : 'sicp-warn') + '" style="font-size:13px;margin-bottom:6px">' + (v.in_use ? '&#10003; Validated on ' + esc(String(v.at || '').slice(0, 10)) + ' and in use as your ICP link.' : 'Validated on ' + esc(String(v.at || '').slice(0, 10)) + ', but the ICP link above was changed since.') + '</div>' : '') +
      '<div class="sicp-grp">Suggested ICP link <span class="sicp-pct">(click to check the search results in Sales Navigator before you validate)</span></div>' +
      '<a class="sicp-url" id="sicpUrl" href="' + esc(data.url || '#') + '" target="_blank" rel="noopener">' + esc(data.url || '') + '</a>' +
      '<div class="sicp-actions" style="margin-top:4px">' +
        (data.can_edit ? '<button type="button" class="btn-save" data-sicp="validate">' + (v && v.in_use ? 'Validate changes' : 'Validate and use as my ICP link') + '</button>' : '<span class="sicp-off" style="font-size:13px">Your access level cannot change Settings.</span>') +
        '<a class="sicp-link" id="sicpPreview" href="' + esc(data.url || '#') + '" target="_blank" rel="noopener">Open in Sales Navigator &#8599;</a>' +
        '<span id="sicpMsg" style="font-size:13px"></span></div>' +
      '<details><summary>Adjust the link</summary>' +
      '<div class="sicp-grp">Job titles <span class="sicp-pct">(one per line, edit freely)</span></div><textarea id="sicpTitles" rows="' + Math.min(8, Math.max(3, titles.length)) + '">' + esc(titles.join('\n')) + '</textarea>' +
      '<div class="sicp-grp">Seniority</div>' + chips('seniority', s.seniority, has(pick.seniority, idOf)) +
      '<div class="sicp-grp">Industries</div>' + chips('industries', s.industries, has(pick.industries, idOf), true) +
      '<div class="sicp-grp">Company size</div>' + chips('sizes', s.sizes, has(pick.sizes, idOf)) +
      '<div class="sicp-grp">Locations</div>' + chips('regions', s.regions, has(pick.regions, idOf), true) +
      '</details>';
  }

  function currentPick() {
    var s = data.suggestion, box = document.getElementById('sicpBox');
    var sel = function (grp) { return Array.prototype.slice.call(box.querySelectorAll('input[data-grp="' + grp + '"]:checked')).map(function (el) { return s[grp][+el.getAttribute('data-i')]; }); };
    var ta = document.getElementById('sicpTitles');
    return {
      titles: (ta ? ta.value : '').split('\n').map(function (t) { return t.trim(); }).filter(Boolean),
      seniority: sel('seniority').map(function (x) { return x.id; }),
      industries: sel('industries').map(function (x) { return { id: x.id, text: x.text }; }),
      sizes: sel('sizes').map(function (x) { return x.id; }),
      regions: sel('regions').map(function (x) { return { id: x.id, text: x.text }; })
    };
  }

  var pvTimer = null;
  function refreshPreview() {
    clearTimeout(pvTimer);
    pvTimer = setTimeout(function () {
      if (!data || !data.suggestion || data.suggestion.status !== 'ready') return;
      fetch(API + '?pick=' + encodeURIComponent(JSON.stringify(currentPick())), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (!j || !j.url) return; var a = document.getElementById('sicpPreview'), u = document.getElementById('sicpUrl'); data.url = j.url; if (a) a.href = j.url; if (u) { u.href = j.url; u.textContent = j.url; } })
        .catch(function () {});
    }, 400);
  }

  function msg(t, cls) { var m = document.getElementById('sicpMsg'); if (m) { m.className = cls || ''; m.textContent = t; } }

  function onClick(e) {
    var b = e.target && e.target.closest && e.target.closest('[data-sicp="validate"]');
    if (!b) return;
    e.preventDefault();
    var p = currentPick();
    if (!p.titles.length && !p.seniority.length && !p.industries.length) { msg('Keep at least one job title, seniority or industry.', 'sicp-warn'); return; }
    if (data.has_icp_link && !armed && !(data.validated && data.validated.in_use)) {
      armed = true; msg('This replaces your current ICP link (it is kept as a backup). Press Validate again to confirm.', 'sicp-warn'); return;
    }
    armed = false; b.disabled = true; msg('Saving...');
    fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pick: p }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.success) { b.disabled = false; msg((j && j.error) || 'Could not save.', 'sicp-warn'); return; }
        var inp = document.getElementById('inputIcpTemplate'); if (inp) inp.value = j.url;
        load(function () { msg('Validated. Radar uses this ICP from its next run.', 'sicp-ok'); });
        if (typeof window.radarSetupChecksReload === 'function') window.radarSetupChecksReload();
      })
      .catch(function () { b.disabled = false; msg('Could not save.', 'sicp-warn'); });
  }

  function load(after) {
    if (!anchor()) return;
    fetch(API, { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.success) { data = j; render(); if (after) after(); } })
      .catch(function () {});
  }

  function start() { if (document.getElementById('view-settings')) load(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
