-- HANDOFF (2026-12-02, app v1.29.0). NOT APPLIED. Run once in the SQL editor of project "radar"
-- (pkzeeqehwmtnqxdpdesl) AFTER the onboarding-report function is deployed (verify_jwt OFF) and its
-- secret ONBOARDING_REPORT_SECRET is set. Weekly "Radar by Gershon.AI - All clients - Weekly onboarding status".
-- pg_cron runs in UTC: Monday 12:00 UTC = 8:00 AM in Sint Maarten (America/Curacao, UTC-4, no daylight saving)
-- = 7:00 AM New York in winter. No table is created or changed.
--
-- Prerequisite (Vault, once):
--   select vault.create_secret('<same value as the ONBOARDING_REPORT_SECRET function secret>', 'onboarding_report_secret');

select cron.schedule('radar-onboarding-report-weekly', '0 12 * * 1', $$
  select net.http_post(
    url := 'https://pkzeeqehwmtnqxdpdesl.supabase.co/functions/v1/onboarding-report',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('secret',(select decrypted_secret from vault.decrypted_secrets where name='onboarding_report_secret' limit 1)),
    timeout_milliseconds := 120000);
$$);

-- Verify:   select jobname, schedule from cron.job where jobname = 'radar-onboarding-report-weekly';
-- Rollback: select cron.unschedule('radar-onboarding-report-weekly');
