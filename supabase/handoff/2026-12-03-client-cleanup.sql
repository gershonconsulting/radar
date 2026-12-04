-- Authorized account cleanup, 2026-12-03. DML only; preserves all prospects and history.
-- Run only after deploying hub v28.1's retired-account guard.
-- Legacy collectors must sign in again; no silent cross-account forwarding.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
do $cleanup$
declare
  run_id constant text := '2026-12-03-client-cleanup-v1';
  sources_moved integer;
  bridges_moved integer;
  source_ids_filled integer;
  vincent_lists_restored integer;
begin
  perform pg_advisory_xact_lock(hashtext(run_id));
  if exists(select 1 from public.activity_log where action='account_cleanup_completed' and detail->>'run_id'=run_id) then
    return;
  end if;
  if (select count(*) from public.users where
      (owner_key='vlsBroneZp' and email='brone.lenkeviciute@gmail.com') or
      (owner_key='mrb4bdd3pi' and email='markus.bernasconi@amphasys.com') or
      (owner_key='rQMCgf1vcv' and email='amoslee89@gmail.com') or
      (owner_key='Z6uKqzGOmA' and email='vincent.puard@gmail.com')) <> 4 then
    raise exception 'Canonical identities changed: re-inspect before cleanup';
  end if;
  if exists(select 1 from public.users where owner_key in ('XdlrntJsNt','d57Ea2HaaL','t7SGPtEUsQ','cjzJZHqxQy'))
     or exists(select 1 from public.targets where owner_key in ('XdlrntJsNt','d57Ea2HaaL','t7SGPtEUsQ','cjzJZHqxQy')) then
    raise exception 'Legacy account acquired a user or prospects: re-inspect before cleanup';
  end if;
  if exists(select 1 from public.bridges a join public.bridges b
      on a.urn=b.urn or (b.urn like 'manual:%' and public.norm_li_profile_url(a.linkedin_url)=public.norm_li_profile_url(b.linkedin_url))
      where a.owner_key='XdlrntJsNt' and b.owner_key='vlsBroneZp') then
    raise exception 'Bridge collision: reconcile explicitly before cleanup';
  end if;

  insert into public.activity_log(owner_key,action,detail)
  select 'xTVW0K1qKi','account_cleanup_backup',jsonb_build_object(
    'run_id',run_id,
    'sources',(select jsonb_agg(to_jsonb(s)) from public.sources s where owner_key in ('XdlrntJsNt','vlsBroneZp')),
    'bridges',(select jsonb_agg(to_jsonb(b)) from public.bridges b where owner_key in ('XdlrntJsNt','vlsBroneZp')),
    'config',(select jsonb_agg(to_jsonb(c)) from public.config c where
      (owner_key in ('XdlrntJsNt','d57Ea2HaaL','t7SGPtEUsQ','cjzJZHqxQy','Z6uKqzGOmA') and key in ('merged_into_owner_key','salesnav_list_url','salesnav_bridges_list_url'))
      or (owner_key='xTVW0K1qKi' and key='latest_ext_version')),
    'prospect_counts',(select jsonb_object_agg(owner_key,n) from (select owner_key,count(*) n from public.targets group by owner_key)x));

  -- Fill only missing company IDs; keep the current account's source choices.
  update public.sources dst set org_id=src.org_id
  from public.sources src
  where dst.owner_key='vlsBroneZp' and src.owner_key='XdlrntJsNt'
    and lower(dst.name)=lower(src.name)
    and nullif(dst.org_id,'') is null and nullif(src.org_id,'') is not null;
  get diagnostics source_ids_filled = row_count;

  -- Recover distinct legacy sources. Keep discovery held pending Juliana's review.
  update public.sources src set owner_key='vlsBroneZp',discover_pending=false,discover_held=true
  where src.owner_key='XdlrntJsNt'
    and not(src.name ~ '^[0-9]+$' and exists(
      select 1 from public.sources named where named.owner_key=src.owner_key
        and named.org_id=src.org_id and named.name !~ '^[0-9]+$'))
    and not exists(
    select 1 from public.sources dst where dst.owner_key='vlsBroneZp'
      and (lower(dst.name)=lower(src.name) or
           (nullif(src.org_id,'') is not null and dst.org_id=src.org_id)));
  get diagnostics sources_moved = row_count;

  -- Recovery must not activate previously stranded bridges.
  update public.bridges set owner_key='vlsBroneZp',active=false where owner_key='XdlrntJsNt';
  get diagnostics bridges_moved = row_count;

  -- Restore known list links, never overwrite newer settings or copy the old saved-leads-only ICP.
  insert into public.config(owner_key,key,value,updated_at)
  select 'Z6uKqzGOmA',key,value,now() from public.config
  where owner_key='cjzJZHqxQy' and key in ('salesnav_list_url','salesnav_bridges_list_url')
  on conflict(owner_key,key) do nothing;
  get diagnostics vincent_lists_restored = row_count;

  insert into public.config(owner_key,key,value,updated_at) values
    ('XdlrntJsNt','merged_into_owner_key','vlsBroneZp',now()),
    ('d57Ea2HaaL','merged_into_owner_key','mrb4bdd3pi',now()),
    ('t7SGPtEUsQ','merged_into_owner_key','rQMCgf1vcv',now()),
    ('cjzJZHqxQy','merged_into_owner_key','Z6uKqzGOmA',now())
  on conflict(owner_key,key) do update set value=excluded.value,updated_at=excluded.updated_at;

  update public.config set value='1.19.0',updated_at=now()
    where owner_key='xTVW0K1qKi' and key='latest_ext_version' and value='1.17.0';

  insert into public.activity_log(owner_key,action,detail) values
    ('xTVW0K1qKi','account_cleanup_completed',jsonb_build_object(
      'run_id',run_id,'sources_moved',sources_moved,'bridges_moved',bridges_moved,
      'source_ids_filled',source_ids_filled,'vincent_lists_restored',vincent_lists_restored,
      'legacy_accounts_retired',4,'new_bridges_activated',0,'prospects_deleted',0,
      'safety_settings_changed',false));
end;
$cleanup$;
commit;

