-- Paid users on Radar and Campaign (2026-12-29, Olivier: "$200 per user per month on both platforms ... for now, all
-- the users are free ... an admin section where I can start putting the users from free to paid").
-- Additive: no existing table changes. No row here = free, so everybody starts free.
-- Only the server (service role) reads or writes these tables; the browser never does.

create table public.billing_users (
  product text not null check (product in ('radar','campaign')),
  person_ref text not null check (person_ref<>'' and length(person_ref)<=200),   -- see billing_people()
  person_name text,                                                             -- as it was when they were made paid
  company text check (length(company)<=120),                                    -- typed on the admin page
  plan text not null default 'free' check (plan in ('free','paid')),            -- what the administrator chose
  payer_name text check (length(payer_name)<=120),
  payer_email text check (payer_email=lower(btrim(payer_email)) and payer_email like '%_@_%'),
  pay_token text unique check (length(pay_token)>=40),                          -- the personal payment link
  livemode boolean not null default false,                                      -- Stripe test and live never mix
  checkout_session_id text,
  subscription_id text unique,
  subscription_status text,                                                     -- as Stripe says it
  period_end timestamptz,
  ends_at timestamptz,                                                          -- set when it will not renew
  problem text,
  changed_by text,
  changed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (product,person_ref)
);
-- One Stripe customer per payer, so a company that pays for three people has one card and one history.
create table public.billing_payers (
  livemode boolean not null, email text not null, customer_id text not null,
  created_at timestamptz not null default now(), primary key (livemode,email)
);
-- Every Stripe message is applied once.
create table public.billing_events (
  id text primary key, type text not null, outcome text, received_at timestamptz not null default now()
);
create table public.billing_audit (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  actor text not null, product text, person_ref text, action text not null, detail jsonb
);
alter table public.billing_users enable row level security;
alter table public.billing_payers enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_audit enable row level security;
revoke all on public.billing_users, public.billing_payers, public.billing_events, public.billing_audit from public, anon, authenticated;
grant all on public.billing_users, public.billing_payers, public.billing_events, public.billing_audit to service_role;

-- Everybody who can sign in to Radar or Campaign, one line per person and platform.
--   radar     <owner_key>             a Radar account            <owner_key>:<member id>  someone given access to it
--   campaign  team:<campaign_team.id> someone who was invited    member:<user id>         a member without an invitation
create function public.billing_people() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(p) order by p.product desc, p.name, p.person_ref),'[]'::jsonb) from (
    select 'radar' product, u.owner_key person_ref, coalesce(nullif(btrim(u.display_name),''),u.email,'No name') name,
      u.email, u.owner_key account, null::text company, coalesce(u.status,'invited') status
      from public.users u where u.owner_key is not null
    union all
    select 'radar', c.owner_key||':'||(m->>'id'), coalesce(nullif(btrim(m->>'name'),''),nullif(m->>'email',''),'No name'),
      nullif(m->>'email',''), c.owner_key, null, coalesce(m->>'status','invited')
      from public.config c
      cross join lateral jsonb_array_elements(case when pg_catalog.pg_input_is_valid(c.value,'jsonb')
        then case when jsonb_typeof(c.value::jsonb)='array' then c.value::jsonb end end) m
      where c.key='team_members' and coalesce(m->>'id','')<>''
        and exists(select 1 from public.users u where u.owner_key=c.owner_key)
    union all
    select 'campaign', 'team:'||t.id, t.name, t.email, t.workspace_id::text, w.name,
      case when t.user_id is null then 'invited' else 'active' end
      from public.campaign_team t join public.campaign_workspaces w on w.id=t.workspace_id
    union all
    select 'campaign', 'member:'||m.user_id, coalesce(nullif(i.identity_data->>'name',''),a.email,'No name'),
      a.email, m.workspace_id::text, w.name, 'active'
      from public.campaign_members m join public.campaign_workspaces w on w.id=m.workspace_id
      left join auth.users a on a.id=m.user_id
      left join lateral (select identity_data from auth.identities x where x.user_id=m.user_id
        and x.provider='linkedin_oidc' limit 1) i on true
      where not exists(select 1 from public.campaign_team t where t.user_id=m.user_id)
  ) p;
$$;
revoke all on function public.billing_people() from public, anon, authenticated;
grant execute on function public.billing_people() to service_role;
