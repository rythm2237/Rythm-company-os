-- Additive, service-only chair command journal; no existing policy changes.
create table public.meeting_voice_chair_commands (
  session_id uuid not null references public.meeting_agent_sessions(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_id uuid not null,
  command text not null check (command in ('advance','revisit','resume','pause','next_slide','previous_slide','slow','brief','end_discussion')),
  from_index integer not null,
  to_index integer not null,
  disposition text not null check (disposition in ('deferred','revisited','control')),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (session_id,event_id)
);
alter table public.meeting_voice_chair_commands enable row level security;
revoke all on public.meeting_voice_chair_commands from public,anon,authenticated,service_role;
alter table public.meeting_voice_agenda_progress add column paused boolean not null default false,
  add column deferred_indices integer[] not null default '{}',
  add column speech_preference text not null default 'normal' check (speech_preference in ('normal','slow','brief'));
create function public.meeting_voice_chair_command(p_org uuid,p_session uuid,p_chair uuid,p_connection uuid,p_event uuid,p_command text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  s public.meeting_agent_sessions%rowtype;
  v public.meeting_voice_runs%rowtype;
  count_items integer; previous_index integer; next_index integer;
  is_paused boolean; preference text; deferred integer[]; existing_command text; outcome jsonb; disposition text := 'control';
begin
  if p_command not in ('advance','revisit','resume','pause','next_slide','previous_slide','slow','brief','end_discussion') or p_command is null or p_event is null then
    return jsonb_build_object('error','Unknown chair command.'); end if;
  select ses.* into s from public.meeting_agent_sessions ses
    join public.meetings m on m.id=ses.meeting_id and m.organization_id=p_org and m.project_id=ses.project_id
      and m.status='running' and m.human_join_allowed and m.meeting_mode='voice'
    join public.organizations o on o.id=ses.organization_id and o.owner_user_id=p_chair
    join public.projects pr on pr.id=ses.project_id and pr.organization_id=p_org
    where ses.id=p_session and ses.organization_id=p_org and ses.status in ('ready','running') and not ses.external_research_allowed
      and exists(select 1 from public.organization_members om where om.organization_id=p_org and om.user_id=p_chair and om.role='owner' and om.membership_status='active')
    for update of ses;
  if not found then return jsonb_build_object('error','Voice meeting is unavailable.'); end if;
  select * into v from public.meeting_voice_runs where session_id=p_session and organization_id=p_org and chair_id=p_chair
    and connection_id=p_connection and expires_at>now() and call_id is not null;
  if not found or v.floor_id is distinct from p_event or v.auto_floor or v.turn_id is not null then
    return jsonb_build_object('error','Chair floor expired or changed.'); end if;
  if not exists(select 1 from public.meeting_agent_messages mm where mm.organization_id=p_org and mm.session_id=p_session
    and mm.meeting_id=s.meeting_id and mm.voice_event_id=p_event and mm.speaker_type='human_ceo' and mm.message_type='ceo_contribution') then
    return jsonb_build_object('error','Recorded chair contribution required.'); end if;
  select c.command,c.result into existing_command,outcome from public.meeting_voice_chair_commands c
    where c.session_id=p_session and c.organization_id=p_org and c.event_id=p_event;
  if found then
    if existing_command=p_command then return outcome; end if;
    return jsonb_build_object('error','Chair command already used.');
  end if;
  select greatest(1,case when jsonb_typeof(m.agenda)='array' then jsonb_array_length(m.agenda) else 0 end) into count_items from public.meetings m where m.id=s.meeting_id and m.organization_id=p_org;
  if count_items>12 then return jsonb_build_object('error','Agenda exceeds pilot limit.'); end if;
  select ap.agenda_index,ap.paused,ap.speech_preference,ap.deferred_indices into previous_index,is_paused,preference,deferred from public.meeting_voice_agenda_progress ap where ap.session_id=p_session and ap.organization_id=p_org;
  previous_index:=coalesce(previous_index,0); is_paused:=coalesce(is_paused,false); preference:=coalesce(preference,'normal'); next_index:=previous_index; deferred:=coalesce(deferred,'{}'::integer[]);
  case p_command
    when 'advance' then next_index:=least(count_items,previous_index+1); if next_index>previous_index then disposition:='deferred'; if not previous_index=any(deferred) then deferred:=array_append(deferred,previous_index); end if; end if; is_paused:=false;
    when 'revisit' then next_index:=greatest(0,previous_index-1); if next_index<previous_index then disposition:='revisited'; end if; is_paused:=false;
    when 'resume' then is_paused:=false;
    when 'pause' then is_paused:=true;
    when 'end_discussion' then is_paused:=true;
    when 'slow' then preference:='slow';
    when 'brief' then preference:='brief';
    else null;
  end case;
  insert into public.meeting_voice_agenda_progress(session_id,organization_id,agenda_index,paused,speech_preference,deferred_indices)
    values(p_session,p_org,next_index,is_paused,preference,deferred)
    on conflict(session_id) do update set agenda_index=excluded.agenda_index,paused=excluded.paused,speech_preference=excluded.speech_preference,deferred_indices=excluded.deferred_indices,updated_at=now()
    where public.meeting_voice_agenda_progress.organization_id=p_org;
  if not found then return jsonb_build_object('error','Agenda scope changed.'); end if;
  update public.meeting_voice_runs set auto_floor=false,await_clarification=false,attempts=3,addressed_agent=null
    where session_id=p_session and organization_id=p_org and floor_id=p_event;
  outcome:=jsonb_build_object('ok',true,'command',p_command,'agendaIndex',next_index,'agendaCount',count_items,
    'paused',is_paused,'deferredIndices',to_jsonb(deferred),'preference',preference,'continue',false,'needsChair',false,'disposition',disposition);
  insert into public.meeting_voice_chair_commands(session_id,organization_id,event_id,command,from_index,to_index,disposition,result)
    values(p_session,p_org,p_event,p_command,previous_index,next_index,disposition,outcome);
  return outcome;
end $$;
revoke all on function public.meeting_voice_chair_command(uuid,uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.meeting_voice_chair_command(uuid,uuid,uuid,uuid,uuid,text) to service_role;

-- Reuse the authoritative step RPC; enforce pause and clear deferred marker only upon recorded completion.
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
    if exists(select 1 from public.meeting_voice_agenda_progress ap where ap.session_id=p_session and ap.organization_id=p_org and ap.paused) then
      return jsonb_build_object('error','Agenda paused by the chair.'); end if;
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
    on conflict(session_id) do update set agenda_index=excluded.agenda_index,deferred_indices=array_remove(public.meeting_voice_agenda_progress.deferred_indices,v_agenda_index),updated_at=now()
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
