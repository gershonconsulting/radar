# Component versions

Repository source versions, re-inspected on 2026-12-01 (rebuilt from PR #42 on top of main). They do not certify what is deployed. Follow [CONTRIBUTING.md](CONTRIBUTING.md) for releases and [STATUS.md](STATUS.md) for deployment work.

| Component | Version | Source of truth |
| --- | --- | --- |
| Pages app and Pages Functions | 1.35.0 | `APP_VERSION` in `functions/_lib/version.js` (reported by `/api/health`); no `app/package.json` exists |
| Extension source | 1.20.1 (not published) | `version` in `salesnav-radar-extension/manifest.json` |
| Published extension download marker | 1.19.3 | `LATEST_EXT` in `functions/_lib/version.js`; advance only after publishing the matching artifact |
| EOD cron Worker | Git commit of `cron/` | No independent semantic version; `cron/package.json` declares module type only |
| Supabase hub | v32 | Source header in `supabase/functions/hub/index.ts`; deployment revision numbers are separate |
| Supabase daily-report | v10.6 | `REPORT_VERSION` in `supabase/functions/daily-report/index.ts` |
| Supabase billing | v1 (not deployed) | Source header in `supabase/functions/billing/index.ts` |
| Supabase health-check | v4-working-hours | Response `version` in `supabase/functions/health-check/index.ts` |
| Supabase monthly-report | v1.1 | Source header in `supabase/functions/monthly-report/index.ts`; renderer in `report.js` |
| Supabase li-health, review-report, review-delivery, onboarding-report | unversioned | Source in `supabase/functions/`; record the deploy commit (review-report + review-delivery: 6193eea, Supabase version 1, 2026-12-01) |
| Legacy Apps Script | Git commit of `google-apps-script/` | No independent version declaration; separate deployment |

The extension source and the published download marker describe different states deliberately: never advertise an unpublished build. Historical versions belong in changelogs (STATUS.md "Done", `salesnav-radar-extension/CHANGELOG.md`, PRIORITY0-REVIEW.md for 1.19.1), not here. ZIP filenames are release artifacts, never version authorities.

When changing a component, bump its source authority and update this table in the same PR. For unversioned components, record the release commit in the GitHub Release/deployment record; do not invent a semantic version from old handoff notes.
