-- Additive, service-only bridge trial evidence. Does not update bridges or enable invitations.
begin;

create table if not exists public.radar_bridge_trials (
  id uuid primary key default gen_random_uuid(),
  owner_key text not null,
  bridge_urn text not null,
  first_degree_confirmed_at timestamptz not null default clock_timestamp(),
  persona_revisions text[] not null check (cardinality(persona_revisions) between 1 and 50),
  closed_at timestamptz,
  close_reason text,
  check ((closed_at is null and close_reason is null) or
         (closed_at is not null and close_reason in ('disconnected', 'persona_changed', 'disabled', 'manual_reset')))
);
create unique index if not exists radar_bridge_one_open_trial
  on public.radar_bridge_trials(owner_key, bridge_urn) where closed_at is null;

create table if not exists public.radar_bridge_trial_checks (
  trial_id uuid not null references public.radar_bridge_trials(id),
  evidence_id uuid not null,
  observed_at timestamptz not null,
  coverage text not null check (coverage in ('complete', 'incomplete', 'failed')),
  evaluated_revisions text[] not null check (cardinality(evaluated_revisions) <= 50),
  unique_matches integer,
  primary key (trial_id, evidence_id),
  check ((coverage = 'complete' and unique_matches is not null and unique_matches >= 0) or
         (coverage <> 'complete' and unique_matches is null))
);
create index if not exists radar_bridge_checks_timeline
  on public.radar_bridge_trial_checks(trial_id, observed_at);

alter table public.radar_bridge_trials enable row level security;
alter table public.radar_bridge_trial_checks enable row level security;
revoke all on table public.radar_bridge_trials, public.radar_bridge_trial_checks from public, anon, authenticated;
grant select, insert, update on table public.radar_bridge_trials to service_role;
grant select, insert on table public.radar_bridge_trial_checks to service_role;

create or replace function public.radar_bridge_persona_revisions(p_values text[])
returns text[] language sql immutable security invoker set search_path = '' as $$
  select case
    when p_values is null or cardinality(p_values) > 50
         or exists(select 1 from unnest(p_values) a(v) where v is null or v !~ '^[a-zA-Z0-9:_-]{1,160}$')
      then null
    else coalesce((select array_agg(distinct v order by v) from unnest(p_values) a(v)), '{}'::text[])
  end;
$$;

create or replace function public.radar_start_bridge_trial(p_owner text, p_urn text, p_revisions text[])
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  revisions text[] := public.radar_bridge_persona_revisions(p_revisions);
  trial public.radar_bridge_trials%rowtype;
begin
  if revisions is null or cardinality(revisions) = 0 then
    raise exception 'verified persona revision list is required';
  end if;
  -- Serialize opens for the existing owner/URN. A current first-degree state is mandatory.
  perform 1 from public.bridges b where b.owner_key = p_owner and b.urn = p_urn and b.active
    and lower(btrim(b.connection)) in ('1st','1','first','distance_1','1st degree','1st-degree')
    for update;
  if not found then raise exception 'active first-degree bridge required'; end if;
  select * into trial from public.radar_bridge_trials
    where owner_key = p_owner and bridge_urn = p_urn and closed_at is null;
  if found then
    if trial.persona_revisions <> revisions then raise exception 'close prior trial before changing personas'; end if;
    return trial.id;
  end if;
  insert into public.radar_bridge_trials(owner_key, bridge_urn, persona_revisions)
    values(p_owner, p_urn, revisions) returning * into trial;
  return trial.id;
end;
$$;

create or replace function public.radar_record_bridge_trial_check(
    p_owner text, p_urn text, p_trial uuid, p_evidence uuid, p_observed_at timestamptz,
    p_coverage text, p_evaluated_revisions text[], p_unique_matches integer
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  revisions text[] := public.radar_bridge_persona_revisions(p_evaluated_revisions);
  trial public.radar_bridge_trials%rowtype;
  result boolean;
begin
  -- Share-lock current active/connected state before taking the episode lock, matching start's order.
  perform 1 from public.bridges b where b.owner_key = p_owner and b.urn = p_urn and b.active
    and lower(btrim(b.connection)) in ('1st','1','first','distance_1','1st degree','1st-degree')
    for share;
  if not found then raise exception 'active first-degree bridge required'; end if;
  select * into trial from public.radar_bridge_trials
    where id = p_trial and owner_key = p_owner and bridge_urn = p_urn and closed_at is null for update;
  if not found then raise exception 'current owner-scoped trial required'; end if;
  if p_observed_at is null or p_observed_at < trial.first_degree_confirmed_at or p_observed_at > clock_timestamp() then
    raise exception 'check must be observed after the confirmed connection and not in the future';
  end if;
  if p_coverage is null or p_coverage not in ('complete','incomplete','failed') or revisions is null
     or (p_coverage = 'complete' and (revisions <> trial.persona_revisions or p_unique_matches is null or p_unique_matches < 0))
     or (p_coverage <> 'complete' and p_unique_matches is not null) then
    raise exception 'complete checks require exact persona revision coverage and a known distinct match count';
  end if;
  insert into public.radar_bridge_trial_checks(trial_id,evidence_id,observed_at,coverage,evaluated_revisions,unique_matches)
    values(p_trial,p_evidence,p_observed_at,p_coverage,revisions,p_unique_matches)
    on conflict (trial_id,evidence_id) do nothing returning true into result;
  return coalesce(result,false);
end;
$$;

create or replace function public.radar_close_bridge_trial(p_owner text, p_urn text, p_trial uuid, p_reason text)
returns boolean language sql security invoker set search_path = '' as $$
  with closed as (
    update public.radar_bridge_trials set closed_at = clock_timestamp(), close_reason = p_reason
      where id = p_trial and owner_key = p_owner and bridge_urn = p_urn and closed_at is null
        and p_reason in ('disconnected','persona_changed','disabled','manual_reset')
    returning 1
  ) select exists(select 1 from closed);
$$;

create or replace function public.radar_review_bridge_trial(p_owner text, p_urn text, p_revisions text[])
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  trial public.radar_bridge_trials%rowtype;
  revisions text[] := public.radar_bridge_persona_revisions(p_revisions);
  days integer;
  span integer;
  matched boolean;
  current_active boolean;
  degree text;
  disposition text;
begin
  select b.active, lower(btrim(b.connection)) into current_active, degree
    from public.bridges b where b.owner_key = p_owner and b.urn = p_urn;
  if not found or current_active is not true then
    return jsonb_build_object('disposition','inactive-retain-history');
  end if;
  if degree is null or degree not in ('1st','1','first','distance_1','1st degree','1st-degree') then
    return jsonb_build_object('disposition','not-confirmed-first-degree');
  end if;
  select * into trial from public.radar_bridge_trials
    where owner_key = p_owner and bridge_urn = p_urn and closed_at is null;
  if not found or revisions is null or revisions <> trial.persona_revisions then
    return jsonb_build_object('disposition','insufficient-evidence');
  end if;
  select count(distinct local_day) filter(where unique_matches = 0),
         max(local_day) filter(where unique_matches = 0) - min(local_day) filter(where unique_matches = 0),
         coalesce(bool_or(unique_matches > 0),false)
    into days, span, matched
    from (
      select (observed_at at time zone 'America/New_York')::date local_day, unique_matches
      from public.radar_bridge_trial_checks where trial_id = trial.id and coverage = 'complete'
        and evaluated_revisions = revisions and observed_at >= trial.first_degree_confirmed_at
    ) as evidence;
  disposition := case when matched then 'productive'
    when days >= 3 and coalesce(span,0) >= 14 then 'eligible-for-disable-review'
    else 'insufficient-evidence' end;
  return jsonb_build_object('disposition',disposition,'trial_id',trial.id,
    'complete_zero_days',days,'covered_days',coalesce(span,0));
end;
$$;

revoke execute on function public.radar_bridge_persona_revisions(text[]) from public, anon, authenticated;
revoke execute on function public.radar_start_bridge_trial(text,text,text[]) from public, anon, authenticated;
revoke execute on function public.radar_record_bridge_trial_check(text,text,uuid,uuid,timestamptz,text,text[],integer) from public, anon, authenticated;
revoke execute on function public.radar_close_bridge_trial(text,text,uuid,text) from public, anon, authenticated;
revoke execute on function public.radar_review_bridge_trial(text,text,text[]) from public, anon, authenticated;
grant execute on function public.radar_bridge_persona_revisions(text[]) to service_role;
grant execute on function public.radar_start_bridge_trial(text,text,text[]) to service_role;
grant execute on function public.radar_record_bridge_trial_check(text,text,uuid,uuid,timestamptz,text,text[],integer) to service_role;
grant execute on function public.radar_close_bridge_trial(text,text,uuid,text) to service_role;
grant execute on function public.radar_review_bridge_trial(text,text,text[]) to service_role;

commit;
