-- Run only against authorized Staging. psql -v fixture_meeting=... -v fixture_org=... -v fixture_session=... -f scripts/validate-voice-agenda-staging.sql
-- Both synthetic test transactions roll back; no provider calls.
begin;
select set_config('rythm.fixture_meeting', :'fixture_meeting', true),set_config('rythm.fixture_org', :'fixture_org', true),set_config('rythm.fixture_session', :'fixture_session', true);
create temporary table voice_agenda_test_results(name text,result text) on commit drop;
do $test$
declare
  m public.meetings%rowtype; s public.meeting_agent_sessions%rowtype;
  mid uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); cid uuid:=gen_random_uuid(); eid uuid; tid uuid; roster uuid[];
  res jsonb; seq int:=0; idx int; j int; org uuid; chair uuid; base_charge numeric;
begin
  select * into strict m from public.meetings where id=current_setting('rythm.fixture_meeting')::uuid and organization_id=current_setting('rythm.fixture_org')::uuid;
  select * into strict s from public.meeting_agent_sessions where id=current_setting('rythm.fixture_session')::uuid and meeting_id=m.id;
  org:=m.organization_id;chair:=m.created_by_user_id;
  insert into public.meetings(id,organization_id,project_id,title,purpose,status,meeting_mode,started_at,agenda,human_join_allowed,created_by_user_id) values(mid,org,m.project_id,'Rollback-only voice loop evaluation','Synthetic test','running','voice',now(),'["Agenda A","Agenda B","Agenda C"]',true,chair);
  insert into public.meeting_agent_sessions(id,organization_id,meeting_id,project_id,decision_question,budget_cap_usd) values(sid,org,mid,m.project_id,'Synthetic evaluation',2.00);
  insert into public.meeting_agent_participants(organization_id,session_id,agent_id,seat_order,session_role,explicitly_authorized_by_ceo,authorization_source)
    select org,sid,p.agent_id,p.seat_order,p.session_role,true,p.authorization_source from public.meeting_agent_participants p where p.session_id=s.id and p.explicitly_authorized_by_ceo;
  select array_agg(agent_id order by seat_order) into roster from public.meeting_agent_participants where session_id=sid;
  if cardinality(roster)<>3 then raise exception 'Unexpected roster'; end if;
  res:=public.meeting_voice_step_v2(org,sid,gen_random_uuid(),cid,'start','{"charge":0.4,"ceiling":2}');
  if not (res?'error') then raise exception 'Wrong chair accepted'; end if;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'start','{"charge":0.4,"ceiling":2}'); if res?'error' then raise exception 'Start: %',res; end if;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'connect','{"callId":"rollback-test"}'); if res?'error' then raise exception 'Connect: %',res; end if;
  for idx in 0..2 loop
    eid:=gen_random_uuid();seq:=seq+1;
    res:=public.meeting_voice_step_v2(org,sid,chair,cid,'agenda',jsonb_build_object('eventId',eid,'sequence',seq));
    if res?'error' or (res->>'agendaIndex')::int<>idx or not (res->>'continue')::boolean then raise exception 'Agenda %: %',idx,res; end if;
    if idx=0 then
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'agenda',jsonb_build_object('eventId',gen_random_uuid(),'sequence',seq+1));
      if not (res?'error') then raise exception 'Overlapping floor accepted'; end if;
      res:=public.meeting_voice_step_v2(org,sid,chair,gen_random_uuid(),'claim',jsonb_build_object('eventId',eid,'agentId',roster[1],'turnId',gen_random_uuid(),'charge',0.06,'ceiling',2));
      if not (res?'error') then raise exception 'Wrong connection accepted'; end if;
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'claim',jsonb_build_object('eventId',eid,'agentId',roster[1],'turnId',gen_random_uuid(),'charge',5,'ceiling',2));
      if not (res?'error') then raise exception 'Budget overrun accepted'; end if;
    end if;
    for j in 1..3 loop
      tid:=gen_random_uuid();
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'claim',jsonb_build_object('eventId',eid,'agentId',roster[j],'turnId',tid,'charge',0.06,'ceiling',2)); if res?'error' then raise exception 'Claim: %',res; end if;
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'prepare',jsonb_build_object('eventId',tid,'content','Synthetic confirmed audio fixture','clarify',false)); if res?'error' then raise exception 'Prepare: %',res; end if;
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'delivered',jsonb_build_object('eventId',tid));
      if res?'error' or (res->>'agendaIndex')::int<>(idx+(case when j=3 then 1 else 0 end)) then raise exception 'Delivery/checkpoint: %',res; end if;
      if j=3 then
        res:=public.meeting_voice_step_v2(org,sid,chair,cid,'delivered',jsonb_build_object('eventId',tid));
        if res?'error' or (res->>'agendaIndex')::int<>idx+1 then raise exception 'Duplicate delivery: %',res; end if;
      end if;
    end loop;
    if idx=0 then
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'stop','{}'); if res?'error' then raise exception 'Stop: %',res; end if;
      cid:=gen_random_uuid();seq:=0;
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'start','{"charge":0.4,"ceiling":2}'); if res?'error' or (res->>'agendaIndex')::int<>1 then raise exception 'Reconnect checkpoint: %',res; end if;
      res:=public.meeting_voice_step_v2(org,sid,chair,cid,'connect','{"callId":"rollback-test-reconnect"}'); if res?'error' then raise exception 'Reconnect: %',res; end if;
    end if;
  end loop;
  eid:=gen_random_uuid();seq:=seq+1;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'agenda',jsonb_build_object('eventId',eid,'sequence',seq));
  if res?'error' or (res->>'continue')::boolean or (res->>'agendaIndex')::int<>3 then raise exception 'Agenda completion: %',res; end if;
  if (select count(*) from public.meeting_agent_messages where session_id=sid and message_type='voice_turn')<>9 or (select count(*) from public.meeting_agent_messages where session_id=sid and speaker_type='human_ceo')<>0 then raise exception 'False human transcript or duplicate'; end if;
  select estimated_cost_usd into base_charge from public.meeting_agent_sessions where id=sid;
  if base_charge<>1.34 then raise exception 'Budget accounting: %',base_charge; end if;
  insert into voice_agenda_test_results values('three agenda items / nine confirmed audio turns','PASS'),('checkpoint after reconnect / duplicate delivery','PASS'),('wrong chair / wrong connection / overlapping floor rejected','PASS'),('no fabricated human transcript / bounded cost','PASS');
end
$test$;
select * from voice_agenda_test_results;
rollback;

begin;
select set_config('rythm.fixture_meeting', :'fixture_meeting', true),set_config('rythm.fixture_org', :'fixture_org', true),set_config('rythm.fixture_session', :'fixture_session', true);
create temporary table voice_agenda_test_results(name text,result text) on commit drop;
do $test$
declare
  m public.meetings%rowtype; s public.meeting_agent_sessions%rowtype;
  mid uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); cid uuid:=gen_random_uuid(); eid uuid; tid uuid; roster uuid[];
  res jsonb; seq int:=0; idx int; j int; org uuid; chair uuid; base_charge numeric;
begin
  select * into strict m from public.meetings where id=current_setting('rythm.fixture_meeting')::uuid and organization_id=current_setting('rythm.fixture_org')::uuid;
  select * into strict s from public.meeting_agent_sessions where id=current_setting('rythm.fixture_session')::uuid and meeting_id=m.id;
  org:=m.organization_id;chair:=m.created_by_user_id;
  insert into public.meetings(id,organization_id,project_id,title,purpose,status,meeting_mode,started_at,agenda,human_join_allowed,created_by_user_id) values(mid,org,m.project_id,'Rollback-only voice loop evaluation','Synthetic test','running','voice',now(),'["Agenda A","Agenda B","Agenda C"]',true,chair);
  insert into public.meeting_agent_sessions(id,organization_id,meeting_id,project_id,decision_question,budget_cap_usd) values(sid,org,mid,m.project_id,'Synthetic evaluation',2.00);
  insert into public.meeting_agent_participants(organization_id,session_id,agent_id,seat_order,session_role,explicitly_authorized_by_ceo,authorization_source)
    select org,sid,p.agent_id,p.seat_order,p.session_role,true,p.authorization_source from public.meeting_agent_participants p where p.session_id=s.id and p.explicitly_authorized_by_ceo;
  select array_agg(agent_id order by seat_order) into roster from public.meeting_agent_participants where session_id=sid;
  if cardinality(roster)<>3 then raise exception 'Unexpected roster'; end if;
  res:=public.meeting_voice_step_v2(org,sid,gen_random_uuid(),cid,'start','{"charge":0.4,"ceiling":2}');
  if not (res?'error') then raise exception 'Wrong chair accepted'; end if;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'start','{"charge":0.4,"ceiling":2}'); if res?'error' then raise exception 'Start: %',res; end if;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'connect','{"callId":"rollback-test"}'); if res?'error' then raise exception 'Connect: %',res; end if;
  eid:=gen_random_uuid();seq:=seq+1;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'agenda',jsonb_build_object('eventId',eid,'sequence',seq)); if res?'error' then raise exception 'Agenda: %',res; end if;
  tid:=gen_random_uuid();
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'claim',jsonb_build_object('eventId',eid,'agentId',roster[1],'turnId',tid,'charge',0.06,'ceiling',2)); if res?'error' then raise exception 'Claim: %',res; end if;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'prepare',jsonb_build_object('eventId',tid,'content','Undelivered simulated words','clarify',false)); if res?'error' then raise exception 'Prepare: %',res; end if;
  eid:=gen_random_uuid();seq:=seq+1;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'speech',jsonb_build_object('eventId',eid,'sequence',seq)); if res?'error' then raise exception 'Speech: %',res; end if;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'delivered',jsonb_build_object('eventId',tid));
  if not (res?'error') then raise exception 'Stale delivery accepted'; end if;
  if (select count(*) from public.meeting_agent_messages where session_id=sid and message_type='voice_interrupted')<>1 or (select count(*) from public.meeting_agent_messages where session_id=sid and message_type='voice_turn')<>0 then raise exception 'Interruption evidence wrong'; end if;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'speech-empty',jsonb_build_object('eventId',eid)); if res?'error' then raise exception 'Empty speech: %',res; end if;
  eid:=gen_random_uuid();seq:=seq+1;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'agenda',jsonb_build_object('eventId',eid,'sequence',seq)); if res?'error' then raise exception 'Resume after empty speech: %',res; end if;
  for j in 1..3 loop
    tid:=gen_random_uuid();
    res:=public.meeting_voice_step_v2(org,sid,chair,cid,'claim',jsonb_build_object('eventId',eid,'agentId',roster[j],'turnId',tid,'charge',0.06,'ceiling',2)); if res?'error' then raise exception 'Claim pass: %',res; end if;
    res:=public.meeting_voice_step_v2(org,sid,chair,cid,'discard',jsonb_build_object('eventId',tid,'pass',true)); if res?'error' then raise exception 'Pass: %',res; end if;
  end loop;
  if (res->>'agendaIndex')::int<>0 or not (res->>'needsChair')::boolean then raise exception 'All pass falsely advanced: %',res; end if;
  eid:=gen_random_uuid();seq:=seq+1;
  res:=public.meeting_voice_step_v2(org,sid,chair,cid,'agenda',jsonb_build_object('eventId',eid,'sequence',seq));
  if not (res?'error') then raise exception 'Wait for chair ignored'; end if;
  insert into voice_agenda_test_results values('stale playback rejected / interruption recorded without testimony','PASS'),('empty speech recovered without forged human turn','PASS'),('all-pass no false agenda progress / chair gate','PASS');
end
$test$;
select * from voice_agenda_test_results;
rollback;
