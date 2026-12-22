-- Exact cents approval and conservative full-agenda admission.
CREATE OR REPLACE FUNCTION public.meeting_voice_budget_v2(p_org uuid, p_session uuid, p_chair uuid, p_ceiling numeric, p_request uuid DEFAULT NULL::uuid, p_amount_cents integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  s public.meeting_agent_sessions%rowtype;
  initial_cap numeric;
  effective_ceiling numeric;
  increase numeric;
  previous_amount numeric;
  applied_amount numeric;
begin
  if p_ceiling is null or p_ceiling <= 0 or
     (p_request is null) <> (p_amount_cents is null) or
     (p_amount_cents is not null and (p_amount_cents <= 0 or p_amount_cents > 10000000)) then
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
    increase := p_amount_cents::numeric / 100;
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
$function$
;
revoke all on function public.meeting_voice_budget_v2(uuid,uuid,uuid,numeric,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.meeting_voice_budget_v2(uuid,uuid,uuid,numeric,uuid,integer) to service_role;
CREATE OR REPLACE FUNCTION public.meeting_voice_step_v2(p_org uuid, p_session uuid, p_chair uuid, p_connection uuid, p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  agenda_count integer;
  v_agenda_index integer;
  auto_done boolean := false;
  pass_turn boolean := coalesce((p->>'pass')::boolean,false);
begin
  select ses.* into s from public.meeting_agent_sessions ses
    join public.meetings m on m.id=ses.meeting_id and m.organization_id=ses.organization_id
      and m.project_id=ses.project_id and m.status='running' and m.human_join_allowed and m.meeting_mode='voice'
    join public.organizations o on o.id=ses.organization_id and o.owner_user_id=p_chair
    join public.projects project on project.id=ses.project_id and project.organization_id=ses.organization_id
    where ses.id=p_session and ses.organization_id=p_org and ses.status in ('ready','running')
      and not ses.external_research_allowed
      and exists (select 1 from public.organization_members om where om.organization_id=p_org and om.user_id=p_chair and om.role='owner' and om.membership_status='active')
      for update of ses;
  if not found then return jsonb_build_object('error','Meeting is unavailable for voice.'); end if;

  select greatest(1,case when jsonb_typeof(m.agenda)='array' then jsonb_array_length(m.agenda) else 0 end) into agenda_count from public.meetings m where m.id=s.meeting_id and m.organization_id=p_org;
  if agenda_count>12 then return jsonb_build_object('error','Voice agenda exceeds the 12-item pilot limit.'); end if;
  select coalesce((select ap.agenda_index from public.meeting_voice_agenda_progress ap where ap.session_id=p_session and ap.organization_id=p_org),0) into v_agenda_index;
  select * into v from public.meeting_voice_runs where session_id=p_session and organization_id=p_org;
  transient_end := p_action='stop' or (p_action='start' and v.expires_at <= now());
  if p_action='start' then
    if v.expires_at > now() then return jsonb_build_object('error','Voice is already connected.'); end if;
    if charge <= 0 or s.estimated_cost_usd + charge + greatest(1,(agenda_count-v_agenda_index)*3)*0.060 > least(ceiling,s.budget_cap_usd) then return jsonb_build_object('error','Voice budget cannot fund the planned remaining agenda.'); end if;
  elsif v.connection_id is distinct from p_connection or v.chair_id is distinct from p_chair
        or (v.expires_at <= now() and p_action <> 'stop') then
    return jsonb_build_object('error','Voice connection expired or changed.');
  end if;

  if p_action in ('speech','human','delivered','stop','start') then
    if p_action='human' and (v.floor_id is distinct from event_id or event_id is null or v.auto_floor) then
      return jsonb_build_object('error','Speech turn expired or changed.');
    end if;
    if p_action='delivered' and (v.turn_id is distinct from event_id or v.pending_text is null) then
      select * into written from public.meeting_agent_messages
       where session_id=p_session and meeting_id=s.meeting_id and organization_id=p_org
         and voice_event_id=event_id and message_type='voice_turn';
      if found then return jsonb_build_object('message',to_jsonb(written),'continue',false,'agendaIndex',v_agenda_index,'agendaCount',agenda_count,'needsChair',v.await_clarification); end if;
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
        coalesce(max(turn_index),0)+1,least(agenda_count,v_agenda_index+1),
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
    return jsonb_build_object('callId',v.call_id,'agendaIndex',v_agenda_index,'agendaCount',agenda_count);
  elsif p_action='connect' then
    update public.meeting_voice_runs set call_id=p->>'callId' where session_id=p_session and call_id is null;
    if not found then return jsonb_build_object('error','Voice already connected.'); end if;
  elsif p_action='stop' then
    delete from public.meeting_voice_runs where session_id=p_session;
    return jsonb_build_object('callId',v.call_id,'message',to_jsonb(written),'agendaIndex',v_agenda_index,'agendaCount',agenda_count);
  elsif p_action='speech' then
    update public.meeting_voice_runs set floor_id=event_id,floor_sequence=event_sequence,attempts=0,used_agents='{}',
      addressed_agent=null,turn_id=null,agent_id=null,pending_text=null,await_clarification=false,auto_floor=false,auto_delivered=0
      where session_id=p_session;
  elsif p_action='speech-empty' then
    if v.floor_id is distinct from event_id or event_id is null or v.auto_floor or v.turn_id is not null or exists(select 1 from public.meeting_agent_messages mm where mm.session_id=p_session and mm.organization_id=p_org and mm.voice_event_id=event_id) then return jsonb_build_object('error','Speech floor changed.'); end if;
    update public.meeting_voice_runs set floor_id=null,attempts=0,used_agents='{}',addressed_agent=null,await_clarification=false where session_id=p_session;
  elsif p_action='agenda' then
    if event_id is null or event_sequence<=v.floor_sequence or v.call_id is null or v.turn_id is not null or v.auto_floor or v.await_clarification
      or (v.floor_id is not null and not exists(select 1 from public.meeting_agent_messages mm where mm.session_id=p_session and mm.organization_id=p_org and mm.voice_event_id=v.floor_id and mm.speaker_type='human_ceo') and v.attempts=0) then
      return jsonb_build_object('error','The current voice floor must finish before continuing the agenda.');
    end if;
    if v_agenda_index>=agenda_count then return jsonb_build_object('ok',true,'continue',false,'agendaIndex',v_agenda_index,'agendaCount',agenda_count); end if;
    update public.meeting_voice_runs set floor_id=event_id,floor_sequence=event_sequence,attempts=0,used_agents='{}',addressed_agent=null,turn_id=null,agent_id=null,pending_text=null,await_clarification=false,auto_floor=true,auto_delivered=0 where session_id=p_session;
    return jsonb_build_object('ok',true,'continue',true,'agendaIndex',v_agenda_index,'agendaCount',agenda_count);
  elsif p_action='human' then
    if written.id is not null then
      update public.meeting_voice_runs set addressed_agent=requested_agent where session_id=p_session;
    end if;
  elsif p_action='claim' then
    if v.call_id is null or v.floor_id is distinct from event_id or v.turn_id is not null
      or v.await_clarification or v.attempts >= (case when v.addressed_agent is null then 3 else 1 end)
      or requested_agent is null or requested_agent=any(v.used_agents)
      or (v.addressed_agent is not null and v.addressed_agent<>requested_agent)
      or (v.auto_floor and v_agenda_index>=agenda_count)
      or (not v.auto_floor and not exists(select 1 from public.meeting_agent_messages where session_id=p_session and meeting_id=s.meeting_id
                    and organization_id=p_org and voice_event_id=event_id and speaker_type='human_ceo'))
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
      if v.auto_floor then
        auto_done := pass_turn and v.attempts>=3 and v.auto_delivered>=2 and not v.await_clarification;
        if not pass_turn or (v.attempts>=3 and not auto_done) then
          update public.meeting_voice_runs set await_clarification=true,auto_floor=false where session_id=p_session;
        end if;
      end if;
      update public.meeting_voice_runs set turn_id=null,agent_id=null,pending_text=null where session_id=p_session;
    end if;
  elsif p_action='delivered' then
    if v.auto_floor then
      auto_done := v.attempts>=3 and v.auto_delivered+1>=2 and not v.await_clarification;
      update public.meeting_voice_runs set auto_delivered=auto_delivered+1,await_clarification=v.await_clarification or (v.attempts>=3 and not auto_done),auto_floor=not v.await_clarification and (v.attempts<3 or auto_done) where session_id=p_session;
    end if;
    update public.meeting_voice_runs set turn_id=null,agent_id=null,pending_text=null where session_id=p_session;
  else
    return jsonb_build_object('error','Unknown voice operation.');
  end if;
  if auto_done then
    insert into public.meeting_voice_agenda_progress(session_id,organization_id,agenda_index) values(p_session,p_org,v_agenda_index+1)
    on conflict(session_id) do update set agenda_index=excluded.agenda_index,updated_at=now()
    where public.meeting_voice_agenda_progress.organization_id=p_org and public.meeting_voice_agenda_progress.agenda_index=v_agenda_index;
    if not found then return jsonb_build_object('error','Agenda checkpoint changed.'); end if;
    v_agenda_index:=v_agenda_index+1;
    update public.meeting_voice_runs set auto_floor=false where session_id=p_session;
  end if;
  select * into v from public.meeting_voice_runs where session_id=p_session and organization_id=p_org;
  return jsonb_build_object('ok',true,'message',to_jsonb(written),'agendaIndex',v_agenda_index,'agendaCount',agenda_count,'needsChair',v.await_clarification,
    'continue',not v.await_clarification and v.attempts < case when v.addressed_agent is null then 3 else 1 end and not auto_done);
end $function$
;
