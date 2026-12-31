# Changelog

## 1.21.0 — not released yet — tells our team when something is wrong
New permission `cookies`: Radar sees whether LinkedIn is signed in in this browser (is the sign-in cookie there, yes or no; its value is never
stored, logged or sent, and nothing is asked of LinkedIn). Every 30 minutes, and at once on a sign-in or sign-out, the server gets
{ linkedin, since, version }; the new function radar-watch emails the Gershon team. While signed out a run waits without using up the day and starts
10 to 30 minutes after the sign-in. Reloading the extension no longer loses a restart that was waiting. The popup's disclosure says so.
session-watch.js. tests/session-watch.test.js

## 1.20.1 — released 2026-12-31 (with 1.20.0) — interrupted runs are retried the same day
A run cut off half way (Chrome closed, worker killed, computer frozen) counted as the day's run, because the run time is
stamped at the start: nothing was collected until the next working day and the hub was not told (Olivier's account,
2026-12-21 to 23). Each run now leaves an "open" marker, removed when it ends. A leftover marker is checked every
5 minutes and at Chrome startup: the interrupted run's log is sent to the hub (`run:interrupted`, with the last step
reached) and the run starts again, at most 3 times a day. Office hours, LinkedIn holds, pauses and daily limits still
apply. sync-core.js. tests/interrupted-run.test.js

## 1.20.0 — released 2026-12-31 as part of 1.20.1 — one key per account
The shared value every extension carried is gone. The Radar app hands this account's own key to the extension when it is open and
signed in; every call to Radar carries it (x-radar-ext) and the server refuses a wrong one. After updating: open radar.gershon.ai
once in that Chrome. Older versions keep working until their account is switched to key-only. tests/ext-token.test.mjs
A paused or restricted account no longer files leads into Sales Navigator lists or reads Recommended Leads. tests/account-pause.test.mjs

## 1.19.3 — 2026-12-15 — new-account half limits follow the account
The 14-day half-speed period for new accounts now uses the account's first extension run (config first_run_at, from the database) when it is earlier than this Chrome's own install date, so reinstalling the unpacked extension no longer restarts it. limits.js. tests/limits.test.js (#89)

## 1.19.2 — 2026-12-09 — hand-added bridges get read (released together with 1.19.1)
Bridges added by hand (source "Manual", no Source row) used to fall in the MEDIUM tier behind every high-priority
source, so the day's prospect number was spent before they were reached (48 of 59 never scraped). Manual now counts
as high priority unless a Source named "Manual" says otherwise, and inside a tier never-read bridges go first.
Per-day number unchanged. sync-core.js orderBridges / bridgePriority. tests/manual-bridge-priority.test.mjs

## 1.19.1 — 2026-12-01 — collection consent (released 2026-12-09 as part of 1.19.2)
Collection starts only after the user accepts a disclosure in the extension popup (consent.js; new worker entry
service-worker.js wraps sync-core.js). Without acceptance, background fetches, triggers and collection messages are
blocked (fail closed); on install/update the disclosure opens. Permissions reduced: `tabs` and the Radar host
permissions removed. After updating, collection pauses on each desktop until someone opens the popup and clicks Accept.
tests/consent.test.js. Details: PRIORITY0-REVIEW.md

## 1.19.0 — 2026-11-26 — Personas: reads your Sales Nav "Recommended Leads" once a week
Every Sales Navigator seat has a system list "Recommended Leads" (~100 people LinkedIn suggests). Once a week
(first session of the day, not under a LinkedIn hold) the extension reads it with 3 read-only Sales API calls —
the list id (listSource RECOMMENDATION, different per seat), its leads (title, company, location, degree) and the
companies' industry + headcount — and sends the compact rows to the hub (saveRecommendedLeads, hub v28) for the
app's Intelligence > Personas page. Counted as 1 page + 1 lookup per 50 companies. Off per account with config
personas_collect=off. The app can ask for a refresh now (event radar-ext-refresh-personas, at most every 12 h).
Nothing is saved, viewed or sent on LinkedIn. tests/personas.test.mjs

## 1.18.4 — 2026-11-25 — bridge titles are filled in, so bridges can be graded
**What happened.** Discovery's visible-page fallback saved bridges with an empty title (Meteor 157/159,
Enzymicals 193/207, Gershon 102/249), so the Bridges page could not grade them against the ICP ("?").
**Fix.** Each run looks up the current job title of up to 8 title-less bridges (active bridges first) through
the Sales Nav profile API — 1 call each, counted as lookups, stops on 401/403/429 — and saves it with hub
setBridgeMeta {title} (hub v27; only fills, never blanks). Logs bridge-title:done / :refused.

## 1.18.3 — 2026-11-24 — an ICP link can no longer empty every bridge search
**What happened.** Flying Secoya, Valos and Altavia collected (almost) nothing. Valos and Altavia's ICP link
(set 09-22) was Sales Nav's "Saved leads" view (SAVED_LEADS_AND_ACCOUNTS = SL): every bridge search was
limited to people they had already saved, so pages came back empty. Flying Secoya's ICP required membership
of the LinkedIn group "Sustainability Professionals" on top of titles + industries + US + headcount → 0–2 people per bridge.
**Fix.** `icpFiltersFromTemplate` now drops SAVED_LEADS_AND_ACCOUNTS, GROUP and LEAD_LIST/ACCOUNT_LIST used as
an inclusion (exclusions are kept). A link that is only those falls back to the default search.
Accounts were also fixed in the data (config salesnav_search_template, backups in *_backup_20261124). tests/icp-template.test.js

## 1.18.2 — 2026-11-19 — Chrome Web Store clean-up
No collection change. Prepares the Chrome Web Store submission:
- Name "Radar — Prospect Collector" (no LinkedIn trademark in the name); short_name "Radar"; toolbar title "Radar".
- Description rewritten (single purpose, no more "Radar sheet"); homepage_url https://radar.gershon.ai.
- Host permissions reduced to what the code calls: removed script.google.com (old Apps Script hub),
  *.sandbox.novita.ai, api.botdog.io; Supabase narrowed from *.supabase.co to the Radar project host.
- Privacy policy published at https://radar.gershon.ai/privacy.

## 1.18.1 — 2026-11-18 — Radar moves to radar.gershon.ai
The extension now also talks to pages on https://radar.gershon.ai (host permission + content script),
so the app on the new address sees it. radar.gershoncrm.com still works. No collection change.

## 1.18.0 — 2026-11-18 — bridge invites (client accounts' Botdog) + empty sources stop eating the page budget
**What happened.** Valos, Altavia and Flying Secoya collected nothing for 1–2 weeks with the extension
up to date and LinkedIn signed in. Radar can only read the network of a 1st-degree bridge
(CONNECTION_OF); on these accounts almost every bridge is 2nd/3rd degree (Altavia 174/175, Valos 16/18,
Flying Secoya 47/65) and nothing ever invited them — Botdog only runs on Olivier's own account.
On Flying Secoya, two sources whose discovery always came back empty were searched again on every run
(76 times in 14 days) and used up the whole 2-pages-an-hour budget, so the 18 usable bridges were never read.

**Bridge invites (invites.js) — OFF by default, per account config:**
- `bridge_invites = on` sends connection invites to ACTIVE 2nd-degree bridges from the account's own
  Sales Navigator (lead page → "…" → Connect → optional note → Send Invitation). High-priority sources first.
  `bridge_invites = dry` does the whole flow once a day and cancels before Send (layout self-test).
- `bridge_invite_note`: optional note, `{first_name}` `{company}` `{source}` filled in, max 280 chars.
- Limits: 5 / day, 20 / week (`limit_invites_per_day`, `limit_invites_per_week`; halved for new installs),
  max 2 per run, 1–3 min apart, LinkedIn gate `profile_view` before each, each counts as a lookup.
- Never twice to the same person; "Connect — Pending" / "Connection sent" detected and skipped;
  LinkedIn's weekly-invitation-limit dialog pauses invites 7 days; a check page = the usual 48 h stop;
  Connect not found twice in a row = invites stop for the run (`invite:layout-changed`).
- Acceptance: 2 days after sending, then every 3 days (up to 30), one Sales API degree lookup per invite;
  degree 1 → hub `setBridgeMeta connection=1st` → the bridge is collected from on the next run.
- Logs: `invite:sent|accepted|already-pending|not-possible|failed|summary|off`, `run:done.invitesSent`.
- Verified live 2026-11-18 on Sales Nav (dry): Connect found in the "…" menu, note filled, "Send
  Invitation" found, cancelled; degree lookup returns 2/3 correctly; pending invite detected.

**Empty sources rest 30 days.** A discovery that finds no bridge is remembered (`radar_discover_empty`)
and the source is not searched again for 30 days (`discover:resting-empty`). "Find bridges" in the app
still forces a search.

## 1.17.2 — 2026-11-09 — hard LinkedIn limits (after David's and Amos's accounts were locked)
**What happened.** On 2026-11-04 both accounts read one 625-person bridge 25 pages deep, looked up
~400 profiles per pass, were stopped mid-bridge by the hourly gate and started the same bridge from
page 1 again an hour later — three times. ~1,000 Sales API profile lookups in ~3 hours -> 401 ->
LinkedIn locked both accounts. The "daily lead target = 10" setting was never read by the extension.

**Now (limits.js, values from the account's Radar config, these are the defaults):**
- New prospects / day: 10 (`daily_lead_target`, now a hard stop). New people found over the cap
  wait locally and are taken first the next day — their page is never read twice.
- Profile lookups: 25 / day, 8 / hour, one at a time 20–60 s apart, ONLY for new prospects (the
  URL backlog gets whatever is left). Location lead-page opens, bridge URL lookups and hand-added
  bridge lookups all count as lookups. Each lookup is also checked with the LinkedIn gate
  (`profile_view`). Was: 400 per run, 0.4–0.8 s apart, not metered.
- Search pages: 20 / day, 5 / hour, 30–90 s apart (bridge discovery counts too). Was 120 / day.
- Max 3 pages per bridge per day; the bridge resumes where it stopped the next day; a fully read
  bridge rests 14 days, then starts over from page 1.
- Sales Nav list saves: 25 / day for both lists together. Was 200 + 100 per run.
- Weekly cap = 5 × daily for each; unused budget never carries over.
- ANY LinkedIn warning (401 / 403 / 429 on a lookup, search or list call, or a check page) stops
  ALL LinkedIn activity for 48 h (was 24 h for check pages only, 6 h list cooldown, nothing for
  lookups) — manual "Sync now" included — and is pushed to the hub immediately.
- `limits_pause_until` / `limits_half_until` in config pause an account or halve its limits.
  A fresh install runs at half limits for 14 days.
- Every run logs `limits:loaded` (limits + what was used today / this week); `run:done` adds
  `limits`, `usedToday`, `prospectsFull`.

## 1.17.1 — 2026-10-23 — wording + Gershon red
- Notifications say "prospects" instead of "targets" ("New prospects", "Sync complete — N new
  prospects saved"), matching the app's Sources > Bridges > Prospects wording (app v1.16.0).
  Internal names (`targetsEveryHours`, `setTargetUrls`, `saveTargetsToSalesNavList`, hub fields) are
  unchanged, so nothing the hub or the app reads changes.
- Popup uses the Gershon.ai red #CC3333 (hover #a8281f) instead of the old #FE1B04 / #d11200; the
  "View log" link is red instead of blue.
- Repo source caught up: until now `salesnav-radar-extension/` held the v1.11.0 source while
  v1.15.0, v1.16.0 and v1.17.0 were built and uploaded to the radar-releases bucket. This version is
  the v1.17.0 release source (taken from radar-extension-v1.17.0.zip) plus the changes above.

## 1.17.0 — 2026-10-14 — Source priority
- Each Source has a priority (High / Medium / Low) set in the Radar app. Bridges of High sources are collected first in every session, then Medium, then Low (still randomized within each tier). Bridge discovery follows the same order.
- Logged on `scrape:bridges` as `order: priority-then-random` + a per-priority count.

## 1.16.0 — 2026-10-09

**Each account now searches its OWN ICP.** Up to 1.15.0 the bridge search was hard-coded to
Owner/CXO · 11-50 employees · Europe (Gershon's ICP) for every account. The saved Sales Nav
search template (Settings → ICP) was stored but never read — 0 of David Liese's 2,378 prospects
matched his US pharma/chemical R&D ICP. Now:
- `loadIcpFilters()` reads `salesnav_search_template` from the hub, lifts its `filters:List(...)`
  items as-is, drops CONNECTION_OF/RELATIONSHIP, and appends `CONNECTION_OF <bridge>`.
  No (or unreadable) template → the legacy default, so existing accounts are unchanged.
- Logged once per run as `icp:search` {source, filters}.

**Language-proof data.** The hidden capture never fired on real accounts (every page logged
`scrape:capture-fallback`), so data came from reading the cards — English-only:
- Results are now read from Sales Nav's own `salesApiLeadSearch` response (re-issued from the
  page, same URL) → title, company, location as data in every UI language. Logged `scrape:data`.
- DOM fallback strips translated a11y labels ("X zur Auswahl hinzufügen"), status suffixes
  ("ist erreichbar"), and translated CTA copy ("Speichern Sie diesen Lead…") — plus any title
  repeated on ≥3 cards of one page, and degree/credential junk in the country field.

## 1.15.0 — 2026-09-23 — human rhythm + invisible collection
- Collection runs in a MINIMIZED window: results are read from Sales Nav's own search API responses (new capture.js, MAIN world). Nothing pops up. If that read fails the window is shown unfocused for that page only; 3 misses in a row = visible mode for 3 days, then hidden is retried.
- Human rhythm: 120 search pages/day max, split into sessions of 25-40 pages with 45-110 min breaks; 18-55 s between pages (+ occasional 1-3 min pause); 40-120 s between bridges.
- Automatic runs only Mon-Fri 08:30-19:00 local; outside hours they wait for the next window. Manual Sync now is never deferred.
- LinkedIn checkpoint / login wall / captcha = everything stops for 24 h + desktop notification.
- Bridges already collected today are skipped by later sessions; URL backfill and bridge-URL resolution run in the first session of the day only.
- Prospect titles/companies/degree now come from the API response (real job titles).

## 1.14.0 — 2026-09-23 — bridges you add by hand actually collect

- **The bug.** A bridge added from a profile link (Bridges → Add) was stored with the placeholder urn
  `manual:<slug>`. No Sales Navigator search can be built from that, so every run logged
  `scrape:invalid-urn`, the hub switched the bridge OFF, and it never collected a single prospect.
  (Found 2026-09-23: Serge Saxonov and Lance Liotta on Amos Lee's account.)
- **The fix.** New phase `resolveManualBridges()` runs before collection: /in/ slug → LinkedIn member id
  (voyager identity) → Sales Nav member urn (salesApiProfiles), then hub `setBridgeUrn` swaps the urn,
  switches the bridge ON and records name, headline and degree. Two API calls per person, no page
  loads, no profile views, up to 10 per run; unresolved ones stay queued for the next run.
  Logs: `manual-bridge:resolve-start|resolved|unresolved|refused`; `run:done` reports
  `manualBridgesResolved` / `manualBridgesPending`.
- Includes everything in 1.13.0 (LinkedIn gate check before every page) — 1.13.0 itself was never published.

## 1.13.0 — 2026-09-17 — Radar now asks the LinkedIn gate first

- Before every Sales Navigator search page, every bridge-discovery search and every lead-page open, the
  extension asks the shared LinkedIn gate (via the `radar-gate` function) and stops when it says no.
  Up to 1.12.0 Radar only reported its volume afterwards, so nothing could hold it back.
- Unit = one search results page (25 cards) or one lead page, not one row.
- Short pacing holds (up to 7 min) are waited out; any other refusal stops LinkedIn work for the run,
  the rest of the run (list filing, Botdog, URL backfill) continues, and a `gateResume` alarm restarts
  the run when the gate says to come back (5 min – 12 h).
- Fails closed: gate unreachable = hold, retry in 15 min.
- Discovery only clears the sources it actually searched, so a held source stays pending.
- Not yet metered: Sales API URL lookups and lead-list filing.

## v1.12.0 - 2026-09-09 - the missing /in/ URLs

**The bug.** A prospect's public /in/ URL was only ever resolved in memory, during the run that
scraped them, under the shared `MAX_RESOLVE_PER_RUN` budget of 400. A run collects 1000+. Everything
past the budget was posted to the hub with a blank `linkedin_url` and was never looked at again by
anything - there was no backfill in the system at all. The shortfall compounded every single day
until **2150 of 2676 prospects (80%) had no URL**.

That is also why prospects never reached Botdog: Botdog addresses people BY public profile URL, so a
prospect without one is undeliverable. One defect, both symptoms.

The resolver itself was never at fault. On 2026-09-09 it was asked for 132 and returned 132, a 100%
hit rate. Nothing ever asked it a second time.

**The fix.** A new `backfillTargetUrls()` phase runs on EVERY sync, including runs that collect
nothing new - a quiet run still has yesterday's overflow to catch up on, and that catching up is
precisely what never happened. It pulls the standing backlog from the hub (`resolvePending`),
resolves it through the same cheap one-tab API path used in-run (no profile views, no page loads),
and writes the results back (`setTargetUrls`). `BACKFILL_URLS_PER_RUN = 500`, comfortably ahead of
what a day collects, so the backlog drains instead of growing.

`run:done` now reports `urlsBackfilled` and `urlsMissing`, so the number is visible in the daily
report rather than silently rotting.

Requires hub v18 (`resolvePending`, `setTargetUrls`) - already deployed.

Note: pushing prospects to Botdog is deliberately NOT done here. It needs no LinkedIn session, so it
runs server-side on a schedule (the `botdog-push` function, every 10 min) and no longer depends on a
browser being awake or an extension build being current.

## 1.11.0 - 2026-08-28
The Org ID stops being the user's problem.

- **NEW: Radar resolves a Source's Sales Navigator organization id itself.** A Source is added by
  pasting a LinkedIn **company URL**; bridge discovery needs the numeric
  `urn:li:organization:<id>` that Sales Nav filters by. Until now the app said "add a Sales Nav
  Org ID to enable bridge discovery" and simply stopped - asking the user to go and look up a
  number that is derivable from the page they had already pasted. Businesseurope sat that way:
  URL saved, `org_id` null, zero bridges, `discovered=false`, forever.
- **How.** Each run, every source with a URL and no id is resolved once, in one authenticated tab:
  voyager `organization/companies?q=universalName&universalName=<slug>` first, and if that answers
  nothing, the company page HTML itself (it embeds `urn:li:fsd_company:<id>`). A URL that already
  carries the number (`/company/1234`, `/organization/1234`) needs no call at all.
- **Same run, not the next one.** Resolution happens immediately before the discovery decisions,
  so a source added minutes ago is discovered in the very same run rather than waiting a cycle.
- **Saved without collateral damage.** The id goes back through a new hub action `setSourceOrg`
  (a PATCH of `org_id` alone). `addSource` is an upsert that rewrites every column in its payload,
  which is how `linkedin_url` got nulled on 17 of 21 sources - never reuse it to patch one field.

## 1.10.0 - 2026-08-28
Two Sales Navigator lists. Botdog is an add-on, not a prerequisite.

- **NEW: a dedicated Sales Navigator BRIDGES list.** Radar now files into two lists, and both are
  guaranteed outputs whether or not Botdog is connected: **Prospects** (`salesnav_list_url`, the
  people found through a bridge's network) and **Bridges** (`salesnav_bridges_list_url`). The
  bridges list carries the bridges discovered from Sources that we are **not connected to** -
  Sales Nav silently drops `CONNECTION_OF` for anyone but a 1st-degree connection, so those
  networks are unreachable until we connect. Filed into their own list, they become a workable
  connection campaign instead of a dead end.
- **Same call, no new risk.** A bridge has a Sales Nav member urn exactly like a prospect has a
  `lead_id`, so the bridges list reuses `bulkSaveByMembers` verbatim: one bulk call per 25, zero
  profile views, no public `/in/` URL needed. That last point matters - `pushBridges` needs an
  `/in/` URL and **0 of 75 bridges had one**, which is why the invite loop never closed. The list
  path does not need one at all.
- **Eligibility: every bridge whose degree is not positively 1st.** Only 6 of 80 bridges have a
  recorded degree, so a stricter rule would file nobody. An already-connected bridge costs one
  extra line in a list; a missed one costs a whole network.
- **Shared phase.** `saveTargetsToSalesNavList()` and the new `saveBridgesToSalesNavList()` are
  both thin wrappers over `fileIntoSalesNavList(kind)` - same tab handling, same seat probe, same
  cooldown, same chunked marking. Bridges are capped at 100/run and tracked server-side on
  `bridges.salesnav_listed_at` (hub v16), so nobody is filed twice.
- **An unset bridges list is not an error.** It logs `salesnav-bridges:not-configured` at info
  level and moves on. Only the prospects list, which is the product, still raises a desktop
  error when it is missing.
- Manual trigger: message `salesnavBridgesListNow`, or the page event
  `radar-ext-salesnav-bridges` -> `radar-ext-salesnav-bridges-result`.
- `run:done` now reports `bridgesListed`.

## 1.9.2 - 2026-08-28
The Sales Navigator list phase was firing before the page it fires from had loaded.

- **FIX: `403 SALES_SEAT_REQUIRED` was never a seat problem.** On 2026-08-28 the list phase logged
  `salesnav-list:start` at 06:58:59.370, `scrape-window:fallback` at 06:58:59.534 and
  `chunk-failed 403 SALES_SEAT_REQUIRED` at 06:59:01.825 - the chunk fired **2.3 seconds** after
  the tab was created. Verified live the same afternoon: the identical call, same headers, from a
  loaded list page returns **200**. The seat was active the whole time.
- **Root cause: the session probe could not tell a blank tab from a loaded one.** It checked only
  the `JSESSIONID` cookie (domain-wide, present immediately) and `location.pathname` (set before
  a single byte loads). Both are true at t=0, so the probe passed on the first attempt, ~2s in,
  and the backlog was spent against a page LinkedIn had not yet established a Sales Nav session
  for. `document.readyState` was never consulted.
- **The probe now proves the seat, not the cookie.** It requires `readyState === 'complete'` and
  then makes the real `bulkSaveByMembers` call with an **empty** entity list - same endpoint, same
  headers, adds nobody - and requires a 2xx. A 403 there just means "not ready yet", so it keeps
  polling instead of burning the backlog.
- **Waits for the tab to actually load.** New `waitForTabComplete()` (`tabs.onUpdated` status
  `complete`, 45s cap) replaces the blind 2s sleep. This matters most on the background-tab
  fallback taken when the off-screen scrape window is rejected for bounds - Chrome throttles
  background tabs, so they routinely need far longer than 2s.
- **A 403 having filed nobody no longer costs six hours.** That is the page-not-ready signature,
  so it retries the same chunk once after 20s (`salesnav-list:seat-retry`). Only a repeat failure
  sets the long cooldown, and the abort now says the seat was refused rather than blaming the
  session - the old copy told the user to log in again, which can never fix this.

- **FIX: only 90 of 2368 prospects had a public LinkedIn URL.** The resolver opened a Sales Nav
  lead page per person and polled the DOM for `a[href*="linkedin.com/in/"]`. Checked live against
  three real leads on 2026-08-28: **that anchor no longer exists.** A fully rendered lead page has
  107 anchors, none containing `/in/`, and no `publicIdentifier` anywhere in the source. The 1.9.0
  "poll for ~13s" fix could never have worked - it just polled longer for something absent, at the
  cost of a page load and a profile view each.
- **The URL comes from the API instead.** Captured Sales Navigator's own lead-page request:
  `GET /sales-api/salesApiProfiles/(profileId:<URN>,authType:NAME_SEARCH,authToken:undefined)`
  with `decoration=(entityUrn,fullName,degree,flagshipProfileUrl)` returns the public URL in
  `flagshipProfileUrl`. Verified 200 on three leads. No page render, **no profile view**, so
  `MAX_RESOLVE_PER_RUN` goes 100 -> 400 and all lookups share ONE tab.
  The same response carries `degree`, which now fills `connection` for free - the 1st-degree rules
  used to need a separate scrape to learn it.

## 1.9.1 - 2026-08-26
Stop scraping bridges we are not connected to, instead of discovering it by scraping them.

- **Discovery now records the connection DEGREE.** `extractCandidatesFromPage()` hardcoded
  `connection: ''`, so 69 of 75 bridges had no degree and every one had to be scraped to find out
  whether Sales Nav would honour its `CONNECTION_OF` filter. It now reads the degree badge from
  the same card the lead scraper already reads it from. Blank still means UNKNOWN, never "not connected".
- **Pre-flight skip.** A bridge whose degree is positively known to be non-1st is never scraped:
  `CONNECTION_OF` only works for your 1st-degree connections, and for anyone else Sales Nav
  silently drops the filter and returns a generic pool. Logs `scrape:skip-not-connected` with the
  count and the page loads saved. Unknown degree stays eligible and falls through to the cheap
  page-1 fingerprint guard. The per-run cap is applied AFTER this filter, so the budget is never
  spent on bridges we skip anyway.
- **Bridge URLs + invites (the loop that never closed).** 0 of 75 bridges had a public `/in/` URL,
  and the hub's `pushBridges` requires one — so the bridges campaign could never invite anyone and
  `botdog_pushed` was null for all 75. `resolveBridgeUrls()` now resolves up to
  `BRIDGE_URL_RESOLVE_PER_RUN` (10) per run and saves them via the new hub `setBridgeMeta` action.
  Deliberately NOT `addBridges`: that is an upsert which rewrites `active` from its payload, so
  reusing it to save a URL would silently switch bridges off.
  Public-URL resolution degrades with network distance, so some bridges are simply unresolvable —
  reported as `unresolvable` counts, never as errors.
- **Reporting.** `run:done` now also carries `skippedNotConnected`, `bridgeUrlsResolved`,
  `bridgeUrlsMissing` and `bridgesInvited`.
- Hub v15: `readBridges` returns `linkedin_url`, `health` and `botdog_pushed`; `setBridgeMeta`
  patches url/degree without touching `active`, marks a known non-1st bridge `not_connected`, and
  RE-ENABLES a bridge that has become 1st-degree.

## 1.9.0 - 2026-08-26
Audit of the 2026-08-25 run found collection working (3446 found / 3444 saved on 1.8.1) while
everything downstream of it was broken. Five fixes, all traced to that one run's logs.

- **FIX: the Sales Navigator 401.** That run filed 200 prospects perfectly at 08:16, then scraped
  for SEVEN HOURS and was refused with a 401 at 14:53. The list phase was never broken — the
  scrape burned the session it depends on. Runs are now bounded (`MAX_BRIDGES_PER_RUN` 15,
  `MAX_PAGES_PER_RUN` 150, order still randomized so the pool rotates across runs), the list
  phase runs every 4 bridges instead of only at the ends, chunk pacing is 4–9s, and a 401/403
  sets a 6h cooldown (`salesnav-list:cooldown`) instead of re-asking every run.
- **The list phase now proves the session before spending the backlog.** It polls for a genuinely
  authenticated Sales Nav page (`ajax:` csrf shape, not on a login/checkpoint/authwall path)
  rather than firing blind after a fixed 7s. A cold browser needs far longer than 7s, and firing
  early is what turns a healthy backlog into a 401. Logs `salesnav-list:not-authenticated`.
- **FIX: `title` was the screen-reader label.** 1562 of the 1722 targets collected on 2026-08-25
  have `title = "Add <Name> to selection"`. The title picker took the longest text leaf in the
  card, and on the 2026 Sales Nav DOM that leaf is the `.a11y-text` selection label. Every
  `.a11y-text` leaf is now excluded, as is Sales Nav marketing copy (one row's title was
  "InMails get 5x more responses than emails"). Same exclusion applied to the location picker.
- **FIX: `linkedin_url` was empty on all 1722 rows.** `resolveUrn()` read the `/in/` anchor once,
  2500ms after opening a Sales Nav lead page — an SPA that has essentially never rendered it by
  then, so it returned null every time. It now polls inside the page (~13s).
- **FIX: Botdog had never run.** The extension reads the key from `chrome.storage.local`, but the
  key lives on the hub and `getConfig` redacts every `*_api_key`, so it could never arrive —
  `bridge-push:skip "not configured"` on every run since 2026-07-27 while a valid key sat on the
  hub and `bridges.botdog_pushed` stayed null for all 80 rows. With no local key the extension
  now delegates to the hub's server-side `pushBridges`, where the key actually is.
- **The dropped-filter guard now fires after page 1, not after 25.** "Nicolas MILONAS" cost 25
  page loads to return the same 625 people as another bridge. Those wasted loads are precisely
  what exhausts the session. Page-1 fingerprints use their own scope (`p1:`).
- **`run:done.status` is derived, not hardcoded.** A run with 49 scrape errors, or one that ended
  in a 401 having filed nobody, used to report `status:"ok"` — which is what let a dead system
  look alive for days. Status is now `error` on any error-level log or found>0/saved==0, and
  `degraded` while the Sales Nav cooldown is active. `run:done` also carries `errors`,
  `bridges`, `pagesLeft` and `listCooling`.

## 1.8.1 - 2026-08-24
- **FIX: nothing had been filed into the Sales Navigator lead list since 2026-08-15.** Every run
  logged `salesnav-list:start` and then `salesnav-list:no-tab` — 1853 prospects sat pending.
  Root cause: Chrome now rejects `windows.create()` bounds that put a window fully outside the
  visible desktop, so the dedicated off-screen scrape window failed to open and EVERY page-open
  in the extension failed with it (bridge scraping too — `scrape window/tab unavailable`).
  `getScrapeWindow()` now tries off-screen, then on-screen-unfocused, and logs the real error
  instead of swallowing it (`scrape-window:create-failed` / `scrape-window:fallback`).
- **The list phase no longer depends on that window at all.** Filing needs a logged-in
  linkedin.com origin to fetch from, not a rendered page, so it falls back to a plain background
  tab in the user's own window (`salesnav-list:bg-tab-fallback`). It cannot be silently skipped.
- **The list phase now runs FIRST, before scraping, and again at the end.** Getting prospects
  into the dedicated lead list is the product; scraping is only how the list gets fed. A slow or
  killed scrape can no longer starve it. It still no-ops when nothing is pending.
- **Botdog is explicitly optional.** No key = an info-level skip that reports success, never an
  error. Radar is complete without Botdog.

## 1.8.0 - 2026-08-22
- **Dropped-filter guard.** Sales Navigator silently ignores a `CONNECTION_OF` filter it
  rejects (bridge not 1st-degree, or not a real member urn) and returns a GENERIC result set
  instead. That read as a successful scrape while being nobody's network, and because every
  affected bridge returned the same people, dedup threw them all away - 54 of 88 bridges sat
  at zero. Each bridge's result set is now fingerprinted; if the identical set already came
  from another bridge, the run logs `scrape:filter-ignored`, ingests nothing, and the hub
  switches that bridge off.
- Bridges without a real `ACwAA...` urn are skipped up front (`scrape:invalid-urn`).
- Bridge health (runs, last yield, verdict) is now tracked server-side from the sync log.

## 1.7.4 - 2026-08-21
### Removed
- **The hardcoded "The Triana Group" seed bridges are gone.** Up to 1.7.3 the extension shipped
  six real bridges belonging to one account and, whenever `getBridges()` returned no ACTIVE
  bridge, pushed them into that user's hub via `addBridges('The Triana Group', ...)` and then
  scraped them. On a brand-new account that meant a stranger's organization appeared in their
  Sources and their network got collected. `BRIDGES` is now `[]` and `resolveActiveBridges()`
  returns `[]` when nothing is switched on — it logs `bridges:none-active` with a hint instead
  of inventing work. Never reintroduce a seed list.

## 1.7.3 - 2026-08-20
### Added
- **The extension now reports its own build number to the server.** `EXT_VERSION` is read from
  the manifest and stamped into the `run:start` and `run:done` entries of the run log, which
  `pushLog()` already forwards to the hub (`activity_log.action = 'sync_log'`).
- This is what powers the "old Chrome extension still installed" warning in the daily report
  (`daily-report` edge function v2). The report compares the reported version against the
  `latest_ext_version` config key; if no version is reported at all, the installed build is
  older than 1.7.3 and the report says so.
- Version is stamped on BOTH `run:start` and `run:done` because `pushLog()` only forwards the
  most recent 150 log entries, and a long multi-bridge run can push `run:start` past that cut.

## 1.7.2 - 2026-08-15
### Added
- **New prospects are now filed automatically into the dedicated Sales Navigator lead list.**
  Every sync ends with a `salesnav-list` phase that adds newly collected targets to the list
  configured in Settings -> "Sales Navigator list URL" (`salesnav_list_url` on the hub).
- Uses Sales Navigator's own bulk endpoint
  `POST /sales-api/salesApiLeads?action=bulkSaveByMembers`
  with `{entities:["urn:li:fs_salesProfile:(<urn>,NAME_SEARCH,undefined)"], lists:["<listId>"]}`
  and a `csrf-token` header taken from the JSESSIONID cookie. 25 prospects per call,
  200 per run, **zero profile views** - saving to a list also saves the lead, so the old
  "open the /in/ profile and click Save in Sales Navigator" two-step is no longer needed.
- Progress is stamped server-side on `targets.salesnav_listed_at` (hub v13,
  `?action=salesnavPending` + `{action:'markSalesnavListed'}`), so nobody is ever added twice
  and an interrupted run resumes where it stopped. Newest prospects go first, so the historical
  backlog drains behind them without ever delaying a fresh lead.
- Manual trigger: `salesnavListNow` message / `radar-ext-salesnav-list` page event.

# Radar — Sales Nav Connections — Changelog

Version lives in `manifest.json` (`"version"`), is shown in the popup (top-right), and is
stamped on every collected row via the `source` field (`radar-ext-vX.Y.Z`). Bump it in
`manifest.json` on every release and add an entry here. (Bump the source tag in
`sync-core.js` too if you want collected rows to record the new version.)

## v1.3.1 — 2026-06-19  (reconciliation)
- **Merged the GitHub `main` (v1.3.0) lineage with the local lineage** — the two had forked.
  Kept from GitHub: **background service worker** (`sync-core.js` is now the worker; `background.js`
  deprecated), **`radarLog` dashboard logging** + `getLog`/`clearLog`/`syncNow` message API,
  the **deployed hub URL**, and the **6 bridges + Europe/11-50/exclude-messaged** targeting.
  Kept from local: **new-connection notifications** (+ click-to-open), **cookie `li_at` login
  check**, the **validated lead-anchor scraper** (GitHub's `data-anonymize` selectors were the
  stale ones), and **source/bridge/category** fields in the payload.
- Popup now drives the worker via messages and shows the live `radarLog`.
- **Process rule going forward:** GitHub `main` is the single source of truth. Every agent
  (Ariel, Charles, …) branches from it and commits back — no more private local forks. Bump
  `manifest.json` on every change (patch = fix, minor = feature) so the local copy gets reloaded.

## v1.2.0 — 2026-06-17
- **Desktop notifications**: pops "{name} from {company} is a new connection of {bridge}" for
  each genuinely-new connection found (capped per run; clicking opens the LinkedIn profile).
  Adds the `notifications` permission.
- Shared "known leads" lookup (`fetchKnownLeadIds`) powers both new-lead detection and the
  resolve-skip, so profiles are never re-opened.

## v1.1.0 — 2026-06-17
- New **radar icon** (16/48/128).
- **Rebuilt scraper** against current Sales Navigator markup (no longer relies on
  `data-anonymize`/class names; anchors on `/sales/lead/` cards). Captures name, title,
  company, **location**, and the Sales Nav lead URN.
- **Public LinkedIn URL resolver**: opens each lead, reads the public `/in/` URL (required by
  Botdog). Capped at 100 profile-views/run; **skips already-resolved leads**.
- **Source column** added end to end (each bridge tagged with its origin list/network).
- Per-bridge config simplified to `{ bridge, category, source, urn }` with a shared filter
  template (CXO/Owner · France · 11–50).

## v1.0.0 — 2026-06-16
- Initial build: daily alarm + manual "Sync Now"; scrape a bridge's Sales Nav connections;
  POST to the Google Apps Script ingest endpoint → Google Sheet. (Original `data-anonymize`
  selectors — superseded in v1.1.0.)

## Backlog (likely next versions)
- Backend-driven bridge list + ICP filters (edit in the app instead of code).
- URN resolution at scale for onboarding many bridges (~150 contacts).
- Resume/region tuning, per-bridge campaign routing.
