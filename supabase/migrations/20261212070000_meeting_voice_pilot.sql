-- Service-only voice coordinator. Audio is never stored in Postgres.
alter table public.meeting_agent_messages
  add column if not exists voice_event_id uuid,
  drop constraint if exists meeting_agent_messages_message_type_check,
  add constraint meeting_agent_messages_message_type_check check (message_type in
    ('position','challenge','synthesis','ceo_contribution','ceo_decision','system','voice_turn','voice_interrupted'));
create unique index if not exists meeting_voice_event_unique
  on public.meeting_agent_messages(session_id,voice_event_id) where voice_event_id is not null;

create table if not exists public.meeting_voice_runs (
  session_id uuid primary key references public.meeting_agent_sessions(id) on delete cascade,
  organization_id uuid not null,
  chair_id uuid not null,
  connection_id uuid not null,
  expires_at timestamptz not null,
  call_id text,
  floor_id uuid,
  floor_sequence integer not null default 0,
  addressed_agent uuid,
  attempts integer not null default 0,
  used_agents uuid[] not null default '{}',
  turn_id uuid,
  agent_id uuid,
  pending_text text,
  await_clarification boolean not null default false
);
alter table public.meeting_voice_runs enable row level security;
revoke all on public.meeting_voice_runs from public, anon, authenticated;
grant select on public.meeting_voice_runs to service_role;

create or replace function public.meeting_voice_step(
  p_org uuid, p_session uuid, p_chair uuid, p_connection uuid, p_action text, p jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.meeting_agent_sessions%rowtype;
  v public.meeting_voice_runs%rowtype;
  event_id uuid := (p->>'eventId')::uuid;
  requested_agent uuid := (p->>'agentId')::uuid;
  written public.meeting_agent_messages%rowtype;
  charge numeric := coalesce((p->>'charge')::numeric,0);
  ceiling numeric := coalesce((p->>'ceiling')::numeric,0);
  transient_end boolean;
  event_sequence integer := coalesce((p->>'sequence')::integer,0);
begin
  select ses.* into s from public.meeting_agent_sessions ses
    join public.meetings m on m.id=ses.meeting_id and m.organization_id=ses.organization_id
      and m.project_id=ses.project_id and m.status='running' and m.human_join_allowed
    join public.projects project on project.id=ses.project_id and project.organization_id=ses.organization_id
    where ses.id=p_session and ses.organization_id=p_org and ses.status in ('ready','running')
      and not ses.external_research_allowed for update of ses;
  if not found then return jsonb_build_object('error','Meeting is unavailable for voice.'); end if;

  select * into v from public.meeting_voice_runs where session_id=p_session and organization_id=p_org;
  transient_end := p_action='stop' or (p_action='start' and v.expires_at <= now());
  if p_action='start' then
    if v.expires_at > now() then return jsonb_build_object('error','Voice is already connected.'); end if;
  elsif v.connection_id is distinct from p_connection or v.chair_id is distinct from p_chair
        or (v.expires_at <= now() and p_action <> 'stop') then
    return jsonb_build_object('error','Voice connection expired or changed.');
  end if;

  if p_action in ('speech','human','delivered','stop','start') then
    if p_action='human' and (v.floor_id is distinct from event_id or event_id is null) then
      return jsonb_build_object('error','Speech turn expired or changed.');
    end if;
    if p_action='delivered' and (v.turn_id is distinct from event_id or v.pending_text is null) then
      select * into written from public.meeting_agent_messages
       where session_id=p_session and meeting_id=s.meeting_id and organization_id=p_org
         and voice_event_id=event_id and message_type='voice_turn';
      if found then return jsonb_build_object('message',to_jsonb(written),'continue',false); end if;
      return jsonb_build_object('error','Voice turn expired or changed.');
    end if;
    if p_action='speech' and event_sequence <= v.floor_sequence then
      if v.floor_id=event_id then return jsonb_build_object('ok',true); end if;
      return jsonb_build_object('error','Speech turn expired or changed.');
    end if;

    if p_action in ('human','delivered') or ((p_action='speech' or transient_end) and v.pending_text is not null) then
      insert into public.meeting_agent_messages
        (organization_id,meeting_id,session_id,agent_id,turn_index,round_no,speaker_type,message_type,content,voice_event_id)
      select p_org,s.meeting_id,p_session,
        case when p_action='human' then null else v.agent_id end,
        coalesce(max(turn_index),0)+1,greatest(1,coalesce(max(round_no),1)),
        case when p_action='human' then 'human_ceo' else 'agent' end,
        case p_action when 'human' then 'ceo_contribution' when 'delivered' then 'voice_turn' else 'voice_interrupted' end,
        case p_action when 'human' then p->>'content' when 'delivered' then v.pending_text
          else '[Agent turn interrupted before playback was confirmed. No agent statement was recorded.]' end,
        case when p_action='human' then event_id else v.turn_id end
      from public.meeting_agent_messages where session_id=p_session and organization_id=p_org and meeting_id=s.meeting_id
      on conflict (session_id,voice_event_id) where voice_event_id is not null do nothing
      returning * into written;
    end if;
  end if;

  if p_action='start' then
    if charge <= 0 or s.estimated_cost_usd + charge > least(ceiling,s.budget_cap_usd) then
      return jsonb_build_object('error','Voice cannot fit the meeting AI budget.');
    end if;
    delete from public.meeting_voice_runs where session_id=p_session and organization_id=p_org;
    insert into public.meeting_voice_runs(session_id,organization_id,chair_id,connection_id,expires_at)
      values(p_session,p_org,p_chair,p_connection,now()+interval '5 minutes');
    update public.meeting_agent_sessions set estimated_cost_usd=estimated_cost_usd+charge where id=p_session;
    return jsonb_build_object('callId',v.call_id);
  elsif p_action='connect' then
    update public.meeting_voice_runs set call_id=p->>'callId' where session_id=p_session and call_id is null;
    if not found then return jsonb_build_object('error','Voice already connected.'); end if;
  elsif p_action='stop' then
    delete from public.meeting_voice_runs where session_id=p_session;
    return jsonb_build_object('callId',v.call_id,'message',to_jsonb(written));
  elsif p_action='speech' then
    update public.meeting_voice_runs set floor_id=event_id,floor_sequence=event_sequence,attempts=0,used_agents='{}',
      addressed_agent=null,turn_id=null,agent_id=null,pending_text=null,await_clarification=false
      where session_id=p_session;
  elsif p_action='human' then
    if written.id is not null then
      update public.meeting_voice_runs set addressed_agent=requested_agent where session_id=p_session;
    end if;
  elsif p_action='claim' then
    if v.call_id is null or v.floor_id is distinct from event_id or v.turn_id is not null
      or v.await_clarification or v.attempts >= (case when v.addressed_agent is null then 3 else 1 end)
      or requested_agent is null or requested_agent=any(v.used_agents)
      or (v.addressed_agent is not null and v.addressed_agent<>requested_agent)
      or not exists(select 1 from public.meeting_agent_messages where session_id=p_session and meeting_id=s.meeting_id
                    and organization_id=p_org and voice_event_id=event_id and speaker_type='human_ceo')
      or not exists(select 1 from public.meeting_agent_participants mp join public.agents a
                    on a.id=mp.agent_id and a.organization_id=p_org and a.enabled
                    where mp.session_id=p_session and mp.organization_id=p_org
                      and mp.agent_id=requested_agent and mp.explicitly_authorized_by_ceo)
    then return jsonb_build_object('error','The requested voice turn is no longer available.'); end if;
    if charge <= 0 or s.estimated_cost_usd + charge > least(ceiling,s.budget_cap_usd) then
      return jsonb_build_object('error','Voice cannot fit the remaining meeting AI budget.');
    end if;
    update public.meeting_voice_runs set turn_id=(p->>'turnId')::uuid, agent_id=requested_agent,
      attempts=attempts+1, used_agents=array_append(used_agents,requested_agent) where session_id=p_session;
    update public.meeting_agent_sessions set estimated_cost_usd=estimated_cost_usd+charge where id=p_session;
  elsif p_action in ('prepare','discard') then
    if v.turn_id is distinct from event_id or v.turn_id is null then
      return jsonb_build_object('error','Voice turn expired or changed.');
    end if;
    if p_action='prepare' then
      update public.meeting_voice_runs set pending_text=p->>'content',
        await_clarification=coalesce((p->>'clarify')::boolean,false)
        where session_id=p_session;
    else
      update public.meeting_voice_runs set turn_id=null,agent_id=null,pending_text=null where session_id=p_session;
    end if;
  elsif p_action='delivered' then
    update public.meeting_voice_runs set turn_id=null,agent_id=null,pending_text=null where session_id=p_session;
  else
    return jsonb_build_object('error','Unknown voice operation.');
  end if;
  return jsonb_build_object('ok',true,'message',to_jsonb(written),
    'continue',not v.await_clarification and v.attempts < case when v.addressed_agent is null then 3 else 1 end);
end $$;
revoke all on function public.meeting_voice_step(uuid,uuid,uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.meeting_voice_step(uuid,uuid,uuid,uuid,text,jsonb) to service_role;

-- SECURITY INVOKER preserves project-document RLS, including restrictive confidentiality rules.
create or replace function public.meeting_project_evidence(
  p_org uuid, p_project uuid, p_query text
) returns table(id uuid, title text, content text)
language sql stable security invoker set search_path = '' as $$
  with query as (
    select websearch_to_tsquery('simple',p_query) as terms
  )
  select c.id, d.file_name, left(c.content,1000)
  from public.project_document_chunks c
  join public.project_documents d on d.id=c.document_id and d.organization_id=c.organization_id
    and d.project_id=c.project_id
  join public.projects project on project.id=d.project_id and project.organization_id=d.organization_id
  cross join query
  where d.organization_id=p_org and d.project_id=p_project
    and d.confidentiality='operational' and c.confidentiality='operational'
    and not d.legal_document and d.extraction_status='completed' and c.search_vector @@ query.terms
  order by ts_rank(c.search_vector,query.terms) desc,c.id limit 6
$$;
revoke all on function public.meeting_project_evidence(uuid,uuid,text) from public, anon;
grant execute on function public.meeting_project_evidence(uuid,uuid,text) to authenticated;
