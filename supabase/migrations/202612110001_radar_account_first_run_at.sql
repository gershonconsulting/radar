-- 2026-12-11 (ext 1.19.3): account-level "first extension run" so the 14-day half-speed period
-- for new accounts survives a reinstall of the unpacked extension. The extension reads
-- config first_run_at via hub getConfig and uses the earlier of it and its own local clock.
-- Applied to production 2026-12-11 with Olivier's OK (20 accounts backfilled).

-- 1) Backfill: earliest extension sync log per account. Never overwrites an existing value.
insert into config (owner_key, key, value, updated_at)
select owner_key, 'first_run_at', to_char(min(at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), now()
from activity_log
where action = 'sync_log' and owner_key is not null
group by owner_key
on conflict (owner_key, key) do nothing;

-- 2) Keep it filled for new accounts: the first sync log stamps it once.
create or replace function radar_stamp_first_run_at() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.action = 'sync_log' and new.owner_key is not null then
    insert into config (owner_key, key, value, updated_at)
    values (new.owner_key, 'first_run_at', to_char(coalesce(new.at, now()) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), now())
    on conflict (owner_key, key) do nothing;
  end if;
  return new;
end $$;
revoke execute on function radar_stamp_first_run_at() from public, anon, authenticated;

create or replace trigger trg_radar_stamp_first_run_at after insert on activity_log
for each row execute function radar_stamp_first_run_at();
