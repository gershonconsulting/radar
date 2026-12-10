# Radar account cleanup and improvement plan — 2026-12-03

## Scope and verification

Owner requested cleanup after a live Supabase, email and Cloudflare assessment. Desktop validation is assigned to Juliana for Dmitri, Markus, Brone, Mikhaela, Charles, Amos, Anne and Vincent. Preserve prospects, historical logs, customer search choices and safety holds. No invitations, outreach, account reactivation or increases to collection limits are part of this cleanup.

Excluded by owner: Fred Ktorza, Olivier Dirdarian, David/Enzymicals, Thierry Zeitoun and Tunahan Cakir. Alexandre uses Dmitri's workspace; do not build a separate collector. Stéphane is a January onboarding case. Francesco's shared/standalone arrangement needs clarification before changing access.

## Cleanup release

- Hub v28.1: a nonempty `config.merged_into_owner_key` retires a duplicate identifier. GET returns an explicit error with empty data; authenticated POST returns 409 before writes. A collector must sign in again; it is never silently forwarded to another customer's workspace. This is a duplicate-account guard, not a replacement for the required authorization redesign.
- Daily-report v10.6: diagnose empty setup, recorded holds and zero search pages separately. Missing version telemetry means unconfirmed, not necessarily outdated. Positive collection remains visible. Delivery routing and send-once guards are unchanged.
- Operational transaction: `supabase/handoff/2026-12-03-client-cleanup.sql`. Idempotent run ID `2026-12-03-client-cleanup-v1`; validates identities, checks collisions, snapshots changed records into a service-only activity log, then records changed counts. Apply after hub deployment.
- Recover Brone's distinct legacy sources and 21 bridges into her main account. Keep recovered discovery held and bridges inactive until Juliana verifies them. Keep duplicate source rows in the old account as historical records rather than deleting them.
- Restore Vincent's known Sales Navigator list links only where absent. Do not copy the legacy saved-leads-only customer search: it is not a valid targeting definition.
- Retire four confirmed duplicate identifiers for Brone, Markus, Amos and Vincent. Preserve their history and existing canonical accounts.
- Correct the database's stale published-extension marker from 1.17.0 to the existing published 1.19.0. Do not advertise unreleased source 1.19.1.

## Verification required before calling an account green

1. Correct identity and workspace in the collector's actual Chrome profile.
2. Valid customer search and Sales Navigator output lists in that same seat.
3. Collection permitted by consistent safety controls; authentication and restrictions resolved.
4. A completed search, followed by new qualified prospects in Radar and the intended list.
5. A later scheduled run completes without manual retries.

Juliana performs desktop checks and representative prospect review. A successful deployment or an empty run is not client readiness. Account restrictions requiring LinkedIn verification stay with the account holder.

## Improvement backlog, in order

| Priority | Work | Acceptance evidence |
| --- | --- | --- |
| P0 | Replace public shared hub authentication with server-verified owner/team authorization and collector credentials; rotate the exposed shared secrets with coordinated cron/client rollout. | Cross-account and Viewer/Semi write tests fail closed; authorized collection works; old credentials rejected. |
| P0 | Reconcile shared gate pauses, local warning holds and global `gate_enforce=false`. Establish the intentional pause decisions before rollout. | Dashboard, gate decision and actual collector behavior agree; protected accounts cannot keep collecting; no blanket reactivation. |
| P1 | Permanent account lifecycle: explicit canonical identity, shared-account membership, account-retirement management and safe session refresh. | No new empty account on returning login; stale sessions rejected; history preserved; Alexandre reaches Dmitri's chosen workspace. |
| P1 | Setup diagnostics based on actual search and list delivery, with source/bridge readiness and configuration errors. | Missing setup is named accurately; unknown data is not green; client can identify the next action. |
| P1 | Collector heartbeat per desktop/profile and installed version; distinguish idle, signed out, blocked and failed. | Missing scheduled runs name the affected collector; absent version is not automatically an upgrade warning. |
| P1 | Bridge lifecycle: refresh first-degree evidence, track invitations/acceptances and evaluate productive connected bridges across active ICPs. | Disconnected, waiting, failed and exhausted bridges have distinct states; failed searches never count as zero-yield success. |
| P1 | Qualification and reporting correctness: first-seen counts, consistent published version, qualified output and list-delivery status. | Monthly/daily totals reconcile; sample grades match approved ICPs; reports show the observed cause rather than generic Chrome advice. |
| P2 | Deploy weekly onboarding report after secrets, schedule, routing and acceptance checks. | One internal weekly report is actually delivered with correct account gaps and no duplicates. |
| P2 | Release workflow and CI: published extension artifacts, runtime/source deployment parity, rollback evidence and Windows-compatible tests. | Matching downloadable extension and version markers; full offline tests run on changes; release record names each deployed component. |

## Remaining client-specific checks

- Dmitri: failed invitations, qualified coverage and delayed list delivery; Alexandre's workspace membership.
- Markus: fresh sign-in on every collector; verify no activity continues under the retired identifier; expand usable bridges.
- Brone: review recovered inventory, validate the current ICP and output lists, keep recovered bridges off until verified.
- Mikhaela: validate recent settings and weak prospect grades; check connected bridges.
- Charles: investigate pause reason and missing Connect controls before further invitations.
- Amos: investigate pause and low fresh yield; avoid treating repeated writes as new prospects.
- Anne: review LinkedIn 429 hold, scrape-window failure and the large disconnected-bridge backlog.
- Vincent: verify recovered list access, define a usable customer search and source companies, then first collection.

## Rollback

The pre-change snapshot is in `activity_log` action `account_cleanup_backup`, keyed by the run ID. Restore affected IDs/fields only after checking for concurrent new edits. Removing the retirement markers restores legacy hub behavior; do so only with an explicit operational reason. Previous Edge Function files were captured before deployment. No prospect data or historical logs are deleted by the transaction.
