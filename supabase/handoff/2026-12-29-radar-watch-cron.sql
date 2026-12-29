-- Radar watch (2026-12-29). NOT APPLIED: needs Olivier's yes. Run in project "radar" (pkzeeqehwmtnqxdpdesl) after
-- gate-bridge (Cookie project), hub v33 and li-health are deployed. No table is created or changed; no new secret.
-- Every 10 minutes, Monday to Friday, 12:00 to 23:59 UTC (7 AM to 7 PM New York in winter, 8 AM to 8 PM in summer).
select cron.schedule('radar-watch', '*/10 12-23 * * 1-5', $$
  select net.http_post(
    url := 'https://pkzeeqehwmtnqxdpdesl.supabase.co/functions/v1/li-health',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('mode','watch','secret',(select decrypted_secret from vault.decrypted_secrets where name='li_health_cron_secret' limit 1)),
    timeout_milliseconds := 60000);
$$);
-- Verify:   select jobname, schedule, active from cron.job where jobname = 'radar-watch';
-- Rollback: select cron.unschedule('radar-watch');
