-- Store the chair's pre-entry choice atomically with the meeting start.
alter table public.meetings
  add column if not exists meeting_mode text not null default 'text'
    check (meeting_mode in ('text', 'voice'));
