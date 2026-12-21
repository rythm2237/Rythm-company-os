alter table public.agents add column if not exists meeting_voice text
  check (meeting_voice in ('nova','shimmer','onyx','echo','alloy'));

create table if not exists public.meeting_voice_budget_topups (
  session_id uuid not null references public.meeting_agent_sessions(id) on delete cascade,
  organization_id uuid not null,
  request_id uuid not null,
  chair_id uuid not null,
  initial_cap numeric(12,2) not null,
  amount numeric(12,2) not null check (amount > 0),
  resulting_cap numeric(12,2) not null,
  created_at timestamptz not null default now(),
  primary key (session_id, request_id)
);
alter table public.meeting_voice_budget_topups enable row level security;
revoke all on public.meeting_voice_budget_topups from public, anon, authenticated;
grant select, insert on public.meeting_voice_budget_topups to service_role;
drop policy if exists voice_budget_service_only on public.meeting_voice_budget_topups;
create policy voice_budget_service_only on public.meeting_voice_budget_topups
  for all to service_role using (true) with check (true);

-- The authenticated Boardroom service validates the configured pilot before
-- invoking this RPC. A session lock serializes approvals with turn reservations.
create or replace function public.meeting_voice_budget(
  p_org uuid, p_session uuid, p_chair uuid, p_ceiling numeric,
  p_request uuid default null, p_multiplier numeric default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  s public.meeting_agent_sessions%rowtype;
  initial_cap numeric;
  effective_ceiling numeric;
  increase numeric;
  previous_amount numeric;
  applied_amount numeric;
begin
  if p_ceiling is null or p_ceiling <= 0 or
     (p_request is null) <> (p_multiplier is null) or
     (p_multiplier is not null and p_multiplier not in (0.5, 1, 2)) then
    return jsonb_build_object('error','Invalid voice budget request.');
  end if;
  select ses.* into s
    from public.meeting_agent_sessions ses
    join public.meetings m on m.id=ses.meeting_id and m.organization_id=ses.organization_id
      and m.project_id=ses.project_id and m.status='running' and m.meeting_mode='voice'
    join public.organizations o on o.id=ses.organization_id and o.owner_user_id=p_chair
    where ses.id=p_session and ses.organization_id=p_org and ses.status in ('ready','running')
      and not ses.external_research_allowed
      and exists (select 1 from public.organization_members om where om.organization_id=p_org
        and om.user_id=p_chair and om.role='owner' and om.membership_status='active')
    for update of ses;
  if not found then return jsonb_build_object('error','Voice meeting budget is unavailable.'); end if;

  select least(p_ceiling, coalesce(e.ai_budget_limit,0)) into effective_ceiling
    from public.organization_entitlements e where e.organization_id=p_org and e.status='active'
      and (e.starts_at is null or e.starts_at <= now()) and (e.ends_at is null or e.ends_at > now());
  if not found or effective_ceiling <= 0 then return jsonb_build_object('error','An active AI entitlement is required.'); end if;

  select min(t.initial_cap) into initial_cap from public.meeting_voice_budget_topups t where t.session_id=p_session;
  initial_cap := coalesce(initial_cap, s.budget_cap_usd);
  if p_request is not null then
    increase := round(initial_cap * p_multiplier, 2);
    select t.amount into previous_amount from public.meeting_voice_budget_topups t
      where t.session_id=p_session and t.request_id=p_request and t.organization_id=p_org and t.chair_id=p_chair;
    if found then
      if previous_amount <> increase then return jsonb_build_object('error','This approval was already used.'); end if;
    elsif increase > 0 and s.budget_cap_usd + increase <= effective_ceiling then
      update public.meeting_agent_sessions set budget_cap_usd=budget_cap_usd+increase, updated_at=now()
        where id=s.id returning * into s;
      insert into public.meeting_voice_budget_topups
        (session_id,organization_id,request_id,chair_id,initial_cap,amount,resulting_cap)
        values (p_session,p_org,p_request,p_chair,initial_cap,increase,s.budget_cap_usd);
      applied_amount := increase;
    else
      return jsonb_build_object('error','This increase exceeds the workspace AI limit.');
    end if;
  end if;
  return jsonb_build_object('initial',initial_cap,'cap',s.budget_cap_usd,'used',s.estimated_cost_usd,
    'ceiling',effective_ceiling,'increase',applied_amount);
end;
$$;
revoke all on function public.meeting_voice_budget(uuid,uuid,uuid,numeric,uuid,numeric) from public, anon, authenticated;
grant execute on function public.meeting_voice_budget(uuid,uuid,uuid,numeric,uuid,numeric) to service_role;
