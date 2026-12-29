-- Radar watch (2026-12-29). Run in project "radar" (pkzeeqehwmtnqxdpdesl) after radar-watch and gate-bridge (Cookie project)
-- are deployed. No table is created or changed; no new secret.

-- 1) Who is watched. TEST: Olivier's account only (Olivier, Dec 29: one computer first, "once it works, then we do that for the others").
insert into config(owner_key, key, value, updated_at) values ('xTVW0K1qKi', 'li_watch_accounts', 'xTVW0K1qKi', now())
on conflict (owner_key, key) do update set value = excluded.value, updated_at = now();
-- LATER, on Olivier's word, everybody:  update config set value='all', updated_at=now() where owner_key='xTVW0K1qKi' and key='li_watch_accounts';

-- 2) Every 10 minutes, Monday to Friday, 12:00 to 23:59 UTC (7 AM to 7 PM New York in winter, 8 AM to 8 PM in summer).
select cron.schedule('radar-watch', '*/10 12-23 * * 1-5', $$
  select net.http_post(
    url := 'https://pkzeeqehwmtnqxdpdesl.supabase.co/functions/v1/radar-watch',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('secret',(select decrypted_secret from vault.decrypted_secrets where name='li_health_cron_secret' limit 1)),
    timeout_milliseconds := 60000);
$$);
-- Verify:   select jobname, schedule, active from cron.job where jobname = 'radar-watch';
-- Rollback: select cron.unschedule('radar-watch'); delete from config where key='li_watch_accounts';
