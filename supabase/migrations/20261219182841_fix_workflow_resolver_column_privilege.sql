-- Retain caller permissions and column-level budget confidentiality.
-- The workflow resolver only needs status and blocker_type.
CREATE OR REPLACE FUNCTION public.resolve_project_workflow_state(target_project_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  p record;
begin
  select status, blocker_type into p from public.projects where id=target_project_id;
  if not found then raise exception 'Project not found'; end if;

  -- Terminal/explicit governance states first.
  if p.status='cancelled' then return 'CANCELLED'; end if;
  if p.status='blocked' or p.blocker_type is not null then return 'BLOCKED'; end if;

  -- Pending governed approval has precedence over other active work.
  if exists (
    select 1 from public.approval_requests a
    where a.project_id=target_project_id and a.status='pending'
  ) then return 'APPROVAL_PENDING'; end if;

  -- Legal review applies only to meetings/sessions within this project.
  if exists (
    select 1
    from public.meeting_legal_reviews l
    join public.meeting_agent_sessions s on s.id=l.session_id
    where s.project_id=target_project_id and l.status in ('pending','running')
  ) then return 'LEGAL_REVIEW'; end if;

  -- Completed synthesis without a Human CEO decision is decision-pending.
  if exists (
    select 1
    from public.meeting_agent_sessions s
    where s.project_id=target_project_id
      and s.status='completed'
      and s.synthesis is not null
      and not exists (
        select 1 from public.meeting_agent_messages m
        where m.session_id=s.id and m.message_type='ceo_decision'
      )
  ) then return 'DECISION_PENDING'; end if;

  if exists (
    select 1 from public.meeting_agent_sessions s
    where s.project_id=target_project_id and s.status='running'
  ) or exists (
    select 1 from public.meetings m
    where m.project_id=target_project_id and m.status='running'
  ) then return 'DELIBERATION'; end if;

  -- Approved governed actions indicate execution.
  if exists (
    select 1 from public.action_items x
    where x.project_id=target_project_id and x.status in ('open','in_progress','blocked')
  ) then return 'EXECUTION'; end if;

  if p.status='completed' then return 'COMPLETE'; end if;
  if p.status='idea' then return 'INTAKE'; end if;

  return 'DISCOVERY';
end $function$;
