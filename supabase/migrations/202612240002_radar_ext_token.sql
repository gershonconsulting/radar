-- 2026-12-24 (extension 1.20): one key per account for the Chrome extension, derived from the Vault secret, stored nowhere.
-- Replace one account's key: raise its config row ext_token_rev ('1' -> '2'); its Chromes get the new one when Radar is opened.
create or replace function public.radar_ext_token(o text) returns text
language sql stable security definer set search_path = '' as
$$ select encode(extensions.hmac(
     'radar-ext:v1:' || o || ':' || coalesce((select value from public.config where owner_key = o and key = 'ext_token_rev' limit 1), '1'),
     (select decrypted_secret from vault.decrypted_secrets where name = 'radar_server_secret' limit 1), 'sha256'), 'hex')
   where o ~ '^[A-Za-z0-9_-]{4,64}$' $$;

create or replace function public.radar_ext_token_ok(o text, t text) returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce(length(t) = 64 and extensions.digest(t, 'sha256') = extensions.digest(public.radar_ext_token(o), 'sha256'), false) $$;

revoke all on function public.radar_ext_token(text) from public, anon, authenticated;
revoke all on function public.radar_ext_token_ok(text, text) from public, anon, authenticated;
grant execute on function public.radar_ext_token(text) to service_role;
grant execute on function public.radar_ext_token_ok(text, text) to service_role;
