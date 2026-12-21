-- Keep workflow maintenance privileges separate from the synthetic chair.
create schema if not exists rythm_voice_pilot_private;
revoke all on schema rythm_voice_pilot_private from public, anon, authenticated;
grant usage on schema rythm_voice_pilot_private to authenticated;

create or replace function rythm_voice_pilot_private.start_meeting(
  target_org uuid, target_meeting uuid, target_session uuid, target_mode text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  chair uuid := auth.uid();
  started_id uuid;
begin
  if chair is null or target_mode is null or target_mode not in ('text', 'voice') then
    return null;
  end if;

  update public.meetings m
  set status='running', started_at=now(), meeting_mode=target_mode
  from public.organizations o, public.meeting_agent_sessions s, public.organization_entitlements e
  where m.id=target_meeting and m.organization_id=target_org and m.status in ('draft','scheduled')
    and m.human_join_allowed and m.involvement_mode='CEO_REQUIRED' and m.created_by_user_id=chair
    and o.id=m.organization_id and o.slug='voice-pilot-rythm-dec15' and o.owner_user_id=chair
    and public.is_org_owner(o.id)
    and s.id=target_session and s.organization_id=o.id and s.meeting_id=m.id
    and s.project_id=m.project_id and s.status='ready' and not s.external_research_allowed
    and e.organization_id=o.id and e.plan_code='voice_synthetic' and e.status='active'
    and e.ends_at>now() and (e.starts_at is null or e.starts_at<=now())
  returning m.id into started_id;
  return started_id;
end;
$$;
revoke all on function rythm_voice_pilot_private.start_meeting(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function rythm_voice_pilot_private.start_meeting(uuid,uuid,uuid,text) to authenticated;

create or replace function public.start_internal_voice_pilot_meeting(
  target_org uuid, target_meeting uuid, target_session uuid, target_mode text
) returns uuid
language sql security invoker set search_path = '' as $$
  select rythm_voice_pilot_private.start_meeting(target_org,target_meeting,target_session,target_mode)
$$;
revoke all on function public.start_internal_voice_pilot_meeting(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.start_internal_voice_pilot_meeting(uuid,uuid,uuid,text) to authenticated;
