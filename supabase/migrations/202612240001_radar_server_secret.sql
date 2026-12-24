-- 2026-12-24: one server secret, generated in the database, never written in code or shown to anyone.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'radar_server_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'radar_server_secret', 'Radar server-to-server calls (web app proxy, cron jobs, signup trigger)');
  end if;
end $$;

create or replace function public.radar_server_secret() returns text
language sql stable security definer set search_path = '' as
$$ select decrypted_secret from vault.decrypted_secrets where name = 'radar_server_secret' limit 1 $$;

create or replace function public.radar_server_secret_ok(p text) returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce(length(p) >= 32 and extensions.digest(p, 'sha256') = extensions.digest(
     (select decrypted_secret from vault.decrypted_secrets where name = 'radar_server_secret' limit 1), 'sha256'), false) $$;

revoke all on function public.radar_server_secret() from public, anon, authenticated;
revoke all on function public.radar_server_secret_ok(text) from public, anon, authenticated;
grant execute on function public.radar_server_secret() to service_role;
grant execute on function public.radar_server_secret_ok(text) to service_role;
