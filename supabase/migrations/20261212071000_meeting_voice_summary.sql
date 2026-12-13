-- Store the latest scoped voice summary alongside the existing advisory session output.
alter table public.meeting_agent_sessions
  add column if not exists voice_summary jsonb;
