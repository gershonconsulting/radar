// functions/_middleware.js (2026-09-23)
// 1) Serves extension builds that live in Supabase Storage (public bucket radar-releases) at the
//    usual /radar-extension-vX.Y.Z.zip path, so a release no longer needs a binary commit.
//    A zip committed to app/ still wins.
// 2) Keeps the download links / "outdated extension" checks on / and /app pointing at LATEST_EXT
//    without re-uploading the 260 KB app.html: an older LATEST_EXT_VERSION in the page is raised
//    to LATEST_EXT on the fly (never lowered). Bump LATEST_EXT here for the next release.
//    ⚑ 2026-10-26: LATEST_EXT had been left at 1.15.0 when 1.16.0/1.17.0 shipped (only Supabase
//    config latest_ext_version was bumped), so new users downloaded 1.15.0. Bump it HERE too.
// 3) (2026-10-20, app v1.14.1) Loads app/sources-list.js into the app page - Sources as a priority
//    list, newest first, with an effectiveness status, plus a Priority picker on Add a Source - and stamps the sidebar version, again
//    without re-uploading app.html. Only applies to a page that still has the old card grid
//    (`id="sourcesBody"` + `card-grid`) and does not already load the script, so it switches itself
//    off once the list is folded into app.html.
// 4) (2026-10-21, app v1.15.0) Unified Gershon design: links app/unified-theme.css (served at
//    /unified-theme.css) into the app page AND the landing page, so Radar looks like Linalysis
//    (the master design: white sidebar, solid-red active pill, white 12px cards) in the Gershon.ai
//    red #FE1B04 - again without re-uploading app.html. Inserted once, before </head>, and only if
//    the page does not already reference unified-theme.css (so it switches itself off once the
//    theme is folded into the HTML). The sidebar version stamp is raised to APP_VERSION here too.
//    4b) Chart colours: the charts' colours live in app.html's JavaScript, so CSS cannot reach them.
//    CHART_RED swaps those exact literals (each unique in app.html) for the Gershon red family:
//    Dashboard trend line + 'targets per bridge' bars (PRIMARY/ACCENT), Home 'new prospects' trend,
//    Home 'top bridges' bars. Stage colours (Growth charts: sources green / bridges orange /
//    targets blue), ICP-grade colours and the per-source palette are deliberately NOT touched.
//    Exact-string swaps are idempotent: once replaced, the old literal is gone.
// 6) (2026-10-27, app v1.18.0) Loads app/suggestions.js into the app page: the "Suggested by
//    Gershon" panel on Sources (pre-analysis ICP, competitor sources and bridges, all OFF, each
//    with an ON switch). Only on the app page (has id="sourcesBody"), once.
//    v1.18.1 (2026-10-28): suggestions are real OFF rows too (hub v24). v1.18.2: ON items can be switched OFF.
//    v1.18.3: company / person names are clickable LinkedIn links (panel, Sources list, Bridges page).
// 5) (2026-10-29, app v1.18.4 - first shipped in PR #5 as v1.16.0, re-applied on current main) "Targets"
//    is now called "Prospects" (Olivier's vocabulary: Sources > Bridges > Prospects).
//    app/prospects-wording.js re-words the visible text in the browser (menu, headings, tiles,
//    tooltips, search box, empty states, sign-in card - never ids, data, prospect rows or company /
//    person names; "Daily lead target" is a goal and keeps its wording); CHART_WORDS renames the chart
//    legends, which are drawn on a canvas the script cannot reach. Inserted once before </body>, only
//    if the page does not already load the script. The landing page, admin page and sources-list.js
//    are re-worded at the source. v1.18.5: PR #7's colour leftovers (indigo -> Gershon red #FE1B04,
//    dark #d11200, tint #fff5f5) fixed at the source in admin / extension / landing pages, favicon
//    and manifest; the literals inside app.html are rewritten when served (APP_RED).
//    Stage colours (Sources green, Bridges orange, Prospects blue, Leads red) and grades are untouched.
//    The landing footer version (id="siteVer") is stamped like the sidebar's.
//    v1.18.6 (2026-11-04): PR #8 rebuilt on main - extension source v1.17.1 (not yet released:
//    LATEST_EXT stays 1.17.0 until the 1.17.1 zip is in radar-releases), help page links 1.17.0.
// 7) (2026-10-29, app v1.19.0 - first shipped in PR #16, re-applied on current main 2026-11-07) Loads
//    app/bridge-icp.js into the app page: "Which bridges bring your ICP" panel on the Bridges page + a
//    verdict badge per bridge (Focus / Keep / Slow down / Not enough data) and the best source companies,
//    from /api/bridge-icp (owner from the session only - each account sees only its own bridges).
//    v1.18.7 (2026-11-09): extension 1.17.2 (hard LinkedIn limits) - zip committed in app/.
//    v1.18.12 (2026-11-15): LATEST_EXT now lives in functions/_lib/version.js (also served by /api/health).
const RELEASES = 'https://pkzeeqehwmtnqxdpdesl.supabase.co/storage/v1/object/public/radar-releases/';
const HTML_PATHS = new Set(['/', '/index.html', '/app', '/app.html', '/app/app', '/app/app.html']);
//    v1.18.8 (2026-11-09): /app colours off indigo/blue to Gershon red (PR #19, rebuilt on main).
//    v1.18.9 (2026-11-13): APP_VERSION now lives in functions/_lib/version.js (shared with /api/health) and
//    ALSO stamps the app's JS `VERSION` constant; before, three places disagreed (footer 1.18.8, JS 1.17.2, health 1.11.0).
//    v1.18.10 (2026-11-14): brand red #CC3333 -> #FE1B04 (logo and website red, PR #26).
//    v1.18.11 (2026-11-14): app.html itself says Prospects (was Target/Targets); prospects-wording.js now finds nothing.
import { APP_VERSION, LATEST_EXT } from './_lib/version.js';
// 9) (2026-11-18, app v1.22.0) Radar moves to radar.gershon.ai - see _lib/hosts.js. Old-address page
//    visits are 301'd to the new address only when REDIRECT_LEGACY is on (API + zips never redirected).
import { PRIMARY_ORIGIN, LEGACY_HOST, REDIRECT_LEGACY } from './_lib/hosts.js';
//    v1.19.0 (2026-11-15): PR #22 merged on main - bridge ICP panel (item 7 above); APP_VERSION bumped in _lib/version.js.
const WORDING_SRC = '/prospects-wording.js?v=' + APP_VERSION;
// Pages serves the app/ folder at the site root, so app/sources-list.js is /sources-list.js.
const SOURCES_LIST_SRC = '/sources-list.js?v=' + APP_VERSION;
const SUGGESTIONS_SRC = '/suggestions.js?v=' + APP_VERSION;
const BRIDGE_ICP_SRC = '/bridge-icp.js?v=' + APP_VERSION;
// 8) (2026-11-17, app v1.20.0) Intelligence menu (AI Analysis / AI Suggestions / AI Chat on Cloudflare Workers AI,
//    /api/intelligence reads the signed-in account's own data server-side). App page only, once.
const INTEL_SRC = '/intelligence.js?v=' + APP_VERSION;
// 10) (2026-11-26, app v1.26.0) Personas - ICP optimization from the Sales Nav "Recommended Leads" list
//     (/api/personas, owner from the session only). App page only, once, after Intelligence.
const PERSONAS_SRC = '/personas.js?v=' + APP_VERSION;
// 11) (2026-11-26, app v1.27.0) app/team.js - Settings > Team (Full / Semi / Viewer access), role guard,
//     account switcher. App page only (has id="view-settings"), once.
const TEAM_SRC = '/team.js?v=' + APP_VERSION;
// 12) (2026-12-02, app v1.29.0) app/setup-checks.js - Onboarding "Radar checklist" (6 items), green checks on
//     the Settings onboarding links, Settings > Bridge invitations On/Off (/api/setup-status, /api/bridge-invites).
const SETUP_CHECKS_SRC = '/setup-checks.js?v=' + APP_VERSION;
// 13) (2026-12-02, app v1.30.0) app/suggested-icp.js - Settings > ICP "Suggested ICP" from past leads and
//     personas, edited and validated by the user (/api/suggested-icp). App page only, once.
const SUGGESTED_ICP_SRC = '/suggested-icp.js?v=' + APP_VERSION;
const THEME_HREF = '/unified-theme.css?v=' + APP_VERSION;
const CHART_RED = [
  // Dashboard (renderCharts): trend line colour + 'targets per bridge' bar colour
  ["const PRIMARY='#1e40af', ACCENT='#3b82f6';", "const PRIMARY='#d11200', ACCENT='#FE1B04';"],
  ["backgroundColor:'rgba(59,130,246,0.12)'", "backgroundColor:'rgba(254,27,4,0.12)'"],
  // Home: 'new prospects' trend line
  ["data:counts, borderColor:'#2563eb',", "data:counts, borderColor:'#FE1B04',"],
  ["backgroundColor:'rgba(37,99,235,.12)'", "backgroundColor:'rgba(254,27,4,.12)'"],
  ["pointBackgroundColor:'#2563eb'", "pointBackgroundColor:'#FE1B04'"],
  // Home: 'top bridges' leaderboard bars
  ["lbRows(topBrg, (()=> '#6366f1')", "lbRows(topBrg, (()=> '#FE1B04')"]
];
// Leftover indigo / old-red literals still inside app.html (v1.18.5, PR #7 colour leftovers). The
// unified theme already overrides the tokens; these are the hard-coded ones it cannot reach.
const APP_RED = [
  ['<meta name="theme-color" content="#E01000"', '<meta name="theme-color" content="#FE1B04"'],
  ['--brand:#6366f1; --brand-ink:#4f46e5; --brand-soft:#eef0fe;', '--brand:#FE1B04; --brand-ink:#d11200; --brand-soft:#fff5f5;'],
  ['.signin-box .logo{ color:#6366f1;', '.signin-box .logo{ color:#FE1B04;'],
  ['.signin-box .sub{ color:#6366f1;', '.signin-box .sub{ color:#FE1B04;'],
  ['border-radius:50%; background:#6366f1;', 'border-radius:50%; background:#FE1B04;'],
  ['box-shadow:0 4px 14px rgba(99,102,241,0.14); border-color:#c7cbf5;', 'box-shadow:0 4px 14px rgba(254,27,4,0.14); border-color:#f3c4c4;'],
  ["const SOURCE_PALETTE = ['#6366f1',", "const SOURCE_PALETTE = ['#64748b',"],
  ["var(--brand,#4f46e5)", "var(--brand,#FE1B04)"],
  ["var(--brand-ink,#4f46e5)", "var(--brand-ink,#d11200)"],
  ["var(--brand-soft,#eef0fe)", "var(--brand-soft,#fff5f5)"]
];
const CHART_WORDS = [
  ["label:'Targets'", "label:'Prospects'"],
  ["label:'New targets'", "label:'New prospects'"]
];

function cmpVer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);
  if (url.pathname.startsWith('/api/')) return ctx.next();
  if (REDIRECT_LEGACY && url.hostname === LEGACY_HOST && !/\.zip$/.test(url.pathname)) {
    return Response.redirect(PRIMARY_ORIGIN + url.pathname + url.search, 301);
  }

  const zip = url.pathname.match(/^\/radar-extension-v(\d+\.\d+\.\d+)\.zip$/);
  if (zip) {
    const res = await ctx.next();
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.indexOf('text/html') === -1) return res;   // committed static zip
    try {
      const r = await fetch(RELEASES + 'radar-extension-v' + zip[1] + '.zip');
      if (!r.ok) return res;
      return new Response(r.body, { status: 200, headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="radar-extension-v' + zip[1] + '.zip"',
        'Cache-Control': 'no-cache'
      } });
    } catch (e) { return res; }
  }

  const res = await ctx.next();
  if (!HTML_PATHS.has(url.pathname) || res.status !== 200) return res;
  if ((res.headers.get('content-type') || '').indexOf('text/html') === -1) return res;
  try {
    const html = await res.clone().text();
    let out = html;
    const m = html.match(/LATEST_EXT_VERSION\s*=\s*'(\d+\.\d+\.\d+)'/);
    if (m && cmpVer(m[1], LATEST_EXT) < 0) {
      const old = m[1];
      out = out
        .replace(/(LATEST_EXT_VERSION\s*=\s*')\d+\.\d+\.\d+(')/g, '$1' + LATEST_EXT + '$2')
        .split('/radar-extension-v' + old + '.zip').join('/radar-extension-v' + LATEST_EXT + '.zip');
    }
    // 3) Sources priority list (app v1.14.x)
    if (/id="sourcesBody"/.test(out) && /class="card-grid" id="sourcesBody"/.test(out)
        && out.indexOf('sources-list.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      // sources-list.js stamps 'v1.14.1' at run time; the inline line after it puts APP_VERSION back.
      out = out.slice(0, at) + '<script src="' + SOURCES_LIST_SRC + '"></script>\n'
        + '<script>try{var sv=document.getElementById("sideVer");if(sv)sv.textContent="v' + APP_VERSION + '";}catch(e){}</script>\n'
        + out.slice(at);
      out = out.replace(/(id="sideVer">)v\d+\.\d+\.\d+(<)/, (all, a, b) => a + 'v' + APP_VERSION + b);
    }
    // 6) Suggested by Gershon - OFF panel (app v1.18.x); after sources-list.js so it sits above the list
    if (/id="sourcesBody"/.test(out) && out.indexOf('suggestions.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + SUGGESTIONS_SRC + '"></script>\n' + out.slice(at);
    }
    // 7) Bridge ICP ranking panel (app v1.19.0) - app page only (has id="bridgesBody"), once
    if (/id="bridgesBody"/.test(out) && out.indexOf('bridge-icp.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + BRIDGE_ICP_SRC + '"></script>\n' + out.slice(at);
    }
    // 8) Intelligence menu (app v1.20.0) - app page only (has id="nav-growth"), once
    if (/id="nav-growth"/.test(out) && out.indexOf('intelligence.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + INTEL_SRC + '"></script>\n' + out.slice(at);
    }
    // 10) Personas (app v1.26.0) - app page only (has id="nav-growth"), once
    if (/id="nav-growth"/.test(out) && out.indexOf('personas.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + PERSONAS_SRC + '"></script>\n' + out.slice(at);
    }
    // 11) Team access (app v1.27.0)
    if (/id="view-settings"/.test(out) && out.indexOf('team.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + TEAM_SRC + '"></script>\n' + out.slice(at);
    }
    // 12) Onboarding checklist + Settings green checks + bridge invitation switch (app v1.29.0)
    if (/id="view-settings"/.test(out) && out.indexOf('setup-checks.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + SETUP_CHECKS_SRC + '"></script>\n' + out.slice(at);
    }
    // 13) Suggested ICP in Settings (app v1.30.0)
    if (/id="view-settings"/.test(out) && out.indexOf('suggested-icp.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + SUGGESTED_ICP_SRC + '"></script>\n' + out.slice(at);
    }
    // 4) Unified Gershon design (app v1.15.0)
    if (out.indexOf('unified-theme.css') === -1 && out.indexOf('</head>') !== -1) {
      const at = out.indexOf('</head>');
      out = out.slice(0, at) + '<link rel="stylesheet" href="' + THEME_HREF + '">\n' + out.slice(at);
    }
    // 4b) Chart colours -> Gershon red (app page only: it is the one that builds charts)
    if (out.indexOf('id="appShell"') !== -1 && out.indexOf('new Chart(') !== -1) {
      for (const [from, to] of CHART_RED) out = out.split(from).join(to);
      for (const [from, to] of CHART_WORDS) out = out.split(from).join(to);
    }
    // 6) Leftover indigo literals -> Gershon red (app v1.18.5)
    for (const [from, to] of APP_RED) out = out.split(from).join(to);
    // 5) "Targets" -> "Prospects" wording (app page + landing page)
    if (out.indexOf('prospects-wording.js') === -1 && out.lastIndexOf('</body>') !== -1) {
      const at = out.lastIndexOf('</body>');
      out = out.slice(0, at) + '<script src="' + WORDING_SRC + '"></script>\n' + out.slice(at);
    }
    // the app's own JS VERSION constant (not LATEST_EXT_VERSION: the lookbehind excludes it)
    out = out.replace(/((?<![A-Za-z0-9_$])VERSION\s*=\s*')(\d+\.\d+\.\d+)(')/g, (all, a, v, b) =>
      cmpVer(v, APP_VERSION) < 0 ? a + APP_VERSION + b : all);
    out = out.replace(/(id="(?:sideVer|siteVer)">)v(\d+\.\d+\.\d+)(<)/g, (all, a, v, b) =>
      cmpVer(v, APP_VERSION) < 0 ? a + 'v' + APP_VERSION + b : all);
    if (out === html) return res;
    const h = new Headers(res.headers);
    h.delete('content-length'); h.delete('etag');
    h.set('cache-control', 'no-cache');
    return new Response(out, { status: 200, headers: h });
  } catch (e) { return res; }
}
