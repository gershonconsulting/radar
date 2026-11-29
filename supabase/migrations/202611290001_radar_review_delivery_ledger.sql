-- Internal preview delivery ledger only. No scheduler or activation is installed.
begin;
create table if not exists public.radar_review_delivery_ledger (
  mode text not null check (mode in ('daily','weekly')),
  through_day date not null,
  owner_slot text not null check (length(owner_slot) between 1 and 160),
  claim_id uuid not null,
  status text not null default 'claimed' check (status in ('claimed','sent','held')),
  provider_id text,
  claimed_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (mode, through_day, owner_slot),
  check ((mode = 'weekly' and owner_slot = 'master' and extract(isodow from through_day) = 7) or
         (mode = 'daily' and owner_slot like 'account:%')),
  check ((status = 'sent' and provider_id is not null) or (status <> 'sent' and provider_id is null))
);

alter table public.radar_review_delivery_ledger enable row level security;
revoke all on table public.radar_review_delivery_ledger from public, anon, authenticated;
grant select, insert, update on table public.radar_review_delivery_ledger to service_role;

create or replace function public.radar_claim_review_delivery(p_mode text, p_through date, p_owner_slot text, p_claim uuid)
returns boolean language sql security invoker set search_path = '' as $$
  with inserted as (
    insert into public.radar_review_delivery_ledger(mode, through_day, owner_slot, claim_id)
    select p_mode, p_through, p_owner_slot, p_claim
    where p_through < (now() at time zone 'America/New_York')::date
    on conflict (mode, through_day, owner_slot) do nothing
    returning 1
  )
  select exists (select 1 from inserted);
$$;

create or replace function public.radar_finish_review_delivery(
  p_mode text, p_through date, p_owner_slot text, p_claim uuid, p_status text, p_provider_id text
) returns boolean language sql security invoker set search_path = '' as $$
  with finished as (
    update public.radar_review_delivery_ledger
       set status = p_status, provider_id = p_provider_id, finished_at = now()
     where mode = p_mode and through_day = p_through and owner_slot = p_owner_slot
       and claim_id = p_claim and status = 'claimed'
       and p_status in ('sent', 'held')
    returning 1
  )
  select exists (select 1 from finished);
$$;

revoke execute on function public.radar_claim_review_delivery(text, date, text, uuid) from public, anon, authenticated;
revoke execute on function public.radar_finish_review_delivery(text, date, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.radar_claim_review_delivery(text, date, text, uuid) to service_role;
grant execute on function public.radar_finish_review_delivery(text, date, text, uuid, text, text) to service_role;
commit;
