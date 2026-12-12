-- A staging pilot registry of curated project records and explicit project-to-project sharing.
-- No discovery query reads meeting transcripts.
create table if not exists public.meeting_discovery_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete cascade,
  shared_with_project_id uuid references public.projects(id) on delete cascade,
  kind text not null check (kind in ('decision','milestone','dependency','work_in_progress')),
  record_status text not null check (record_status in ('approved','proposed','planned','active')),
  recorded_on date not null,
  system_key text not null check (system_key ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  work_key text not null check (work_key ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  title text not null check (length(title) between 1 and 160),
  finding text not null check (length(finding) between 1 and 500),
  check (shared_with_project_id is null or shared_with_project_id <> project_id)
);
alter table public.meeting_discovery_records enable row level security;
revoke all on public.meeting_discovery_records from public, anon, authenticated;
grant select,insert,update,delete on public.meeting_discovery_records to service_role;
create index if not exists meeting_discovery_records_shared_idx
  on public.meeting_discovery_records(organization_id,shared_with_project_id,system_key,work_key)
  where shared_with_project_id is not null;
create index if not exists meeting_discovery_records_project_idx
  on public.meeting_discovery_records(organization_id,project_id,system_key,work_key);

-- Service only. The caller must resolve the organization and current meeting project
-- from authenticated server context before invoking this RPC.
create or replace function public.meeting_discovery_findings(p_org uuid, p_project uuid)
returns table(
  id uuid, source_project_id uuid, source_project text, source_department text,
  source_kind text, source_status text, recorded_on date, title text, finding text, reason text
)
language sql stable security invoker set search_path = '' as $$
  with permitted as (
    select r.*, source.project_code as project_code, department.name as department_name
    from public.meeting_discovery_records r
    join public.projects source on source.id=r.project_id and source.organization_id=r.organization_id
    join public.projects target on target.id=r.shared_with_project_id and target.organization_id=r.organization_id
    join public.departments department on department.id=r.department_id and department.organization_id=r.organization_id and department.status='active'
    where r.organization_id=p_org and r.shared_with_project_id=p_project and r.project_id<>p_project
  ), matches as (
    select r.*, case
      when r.kind='decision' and local.kind='decision' and r.starts_on<>local.starts_on then
        'Potential date conflict for ' || r.system_key || ': ' || to_char(local.starts_on,'YYYY-MM-DD') ||
        ' in this project and ' || to_char(r.starts_on,'YYYY-MM-DD') || ' in the source project.'
      when r.kind in ('dependency','milestone') and daterange(local.starts_on,local.ends_on,'[]') && daterange(r.starts_on,r.ends_on,'[]') then
        'Shared ' || r.system_key || ' dependency for ' || r.work_key || ' with overlapping rollout dates.'
      when r.kind='work_in_progress' and local.kind='work_in_progress'
        and daterange(local.starts_on,local.ends_on,'[]') && daterange(r.starts_on,r.ends_on,'[]') then
        'Possible duplicate work on ' || r.work_key || ' in ' || r.system_key || ' during overlapping dates.'
      end as match_reason
    from permitted r
    join public.meeting_discovery_records local on local.organization_id=p_org and local.project_id=p_project
      and local.department_id<>r.department_id and local.system_key=r.system_key and local.work_key=r.work_key
    join public.departments department on department.id=local.department_id and department.organization_id=p_org and department.status='active'
  )
  select distinct on (m.id) m.id,m.project_id,m.project_code,m.department_name,m.kind,m.record_status,
    m.recorded_on,m.title,m.finding,m.match_reason
  from matches m where m.match_reason is not null
  order by m.id,m.match_reason limit 6
$$;
revoke all on function public.meeting_discovery_findings(uuid,uuid) from public,anon,authenticated;
grant execute on function public.meeting_discovery_findings(uuid,uuid) to service_role;
