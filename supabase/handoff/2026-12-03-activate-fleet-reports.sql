-- Apply only after a successful live dry run and confirmed provider IDs for both recipients.
-- pg_cron runs in UTC. The local-hour guard keeps delivery at 08:00 New York across DST.
begin;
select cron.schedule('radar-fleet-daily-warnings','0 * * * *',$job$
  select net.http_post(
    url := 'https://pkzeeqehwmtnqxdpdesl.supabase.co/functions/v1/fleet-report',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('mode','daily','secret',(select decrypted_secret from vault.decrypted_secrets where name='radar_fleet_report_secret')),
    timeout_milliseconds := 60000
  ) where extract(hour from now() at time zone 'America/New_York')=8;
$job$);
select cron.schedule('radar-fleet-weekly-overview','0 * * * *',$job$
  select net.http_post(
    url := 'https://pkzeeqehwmtnqxdpdesl.supabase.co/functions/v1/fleet-report',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('mode','weekly','secret',(select decrypted_secret from vault.decrypted_secrets where name='radar_fleet_report_secret')),
    timeout_milliseconds := 60000
  ) where extract(hour from now() at time zone 'America/New_York')=8
      and extract(isodow from now() at time zone 'America/New_York')=1;
$job$);
select cron.alter_job(job_id:=jobid,active:=false) from cron.job where jobname in ('radar-daily-report','radar-health-check');
commit;

-- Rollback: deactivate the two radar-fleet-* jobs and reactivate radar-daily-report / radar-health-check.
-- Do not clear delivery claims: claimed/held outcomes require provider verification before any resend.
