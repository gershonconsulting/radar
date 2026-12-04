begin;
create table public.radar_fleet_deliveries (
  mode text not null check(mode in ('daily','weekly')),
  report_day date not null,
  claim_id uuid not null,
  status text not null default 'claimed' check(status in ('claimed','sent','held')),
  provider_id text,
  claimed_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key(mode,report_day)
);
alter table public.radar_fleet_deliveries enable row level security;
revoke all on public.radar_fleet_deliveries from public,anon,authenticated;
grant select,insert,update on public.radar_fleet_deliveries to service_role;
do $$ begin
  if not exists(select 1 from vault.secrets where name='radar_fleet_report_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'radar_fleet_report_secret');
  end if;
end $$;
commit;
