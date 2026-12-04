# Radar reporting

Two production emails replace the previous per-account daily report and generic health-check email:

- Weekly overview: Monday 08:00 America/New_York, to report@gershonconsulting.com. Covers the previous complete Monday–Sunday, with current safety/configuration status clearly timestamped.
- Daily warnings: every day 08:00 America/New_York, to juliana.ravao@gershonconsulting.com. French actions for accounts requiring attention; silent when there are no detected issues. Metrics cover the seven completed New York dates, safety/configuration are current, gate-hold evidence covers the last 24 hours.

Scope is the eight managed canonical accounts: Dmitri, Markus, Brone, Mikhaela, Charles, Amos, Anne and Vincent. Excluded accounts, retired duplicates, Alexandre and Stéphane are not included. This deliberately does not claim to cover all registered Radar users.

Each account has text and color status. Red: paused/non-active, safety signal requiring confirmation, missing setup, absent/stale collector. Orange: missing gate evidence/version, holds, incomplete runs, no output, no A/B, ungraded prospects or selected prospects not observed in the Sales Navigator list. Green requires no detected blocker in available evidence. Gate reachability failures are visible and never treated as healthy. No pauses are lifted and no LinkedIn actions are performed by reporting.

New prospects are counted from first_seen_at, not repeat writes/collected_date. Period boundaries use New York local dates, including daylight saving. Stored grades and current stocks are labeled; historical attribution or actual Chrome device health is not claimed. Backlog is selected/not-listed across all dates, shown separately from new prospects listed in the period cohort.

Delivery uses a secret stored in Supabase Vault, POST-only fixed-recipient requests, the shared Resend retry helper, and a private RLS-protected delivery ledger. A unique mode/date claim prevents concurrent or later duplicate sends. Unknown/failed outcomes stay held for manual review rather than risking duplicate mail. No recipient, date, owner or force overrides are accepted. Never publish the Vault secret or Resend key.

Deploy fleet-report with its relative dependencies, then apply the migration. Generate authenticated dry previews before activating the handoff SQL. Keep the independent LinkedIn safety jobs, gate sync and Botdog push unchanged. The existing monthly report is unchanged.

Checks: node --test tests/fleet-report.test.mjs tests/review-report.test.mjs tests/review-delivery.test.mjs tests/daily-report.test.mjs

For rollback, deactivate radar-fleet-daily-warnings and radar-fleet-weekly-overview, then reactivate radar-daily-report and radar-health-check. Keep delivery records to avoid repeats. A Chrome extension release is not needed for this server-side reporting change.
