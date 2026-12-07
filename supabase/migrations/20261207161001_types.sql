-- Lead and message enums. Order of lead_stage matches the kanban from left to right.

create type public.lead_status as enum (
  'analysis',
  'pipeline',
  'rejected',
  'deleted'
);

create type public.lead_stage as enum (
  'new',
  'attempt_1',
  'attempt_2',
  'missed_call',
  'gatekeeper',
  'contact_later',
  'meeting_booked',
  'after_meeting',
  'in_progress',
  'won',
  'lost'
);

create type public.lead_event_type as enum (
  'imported',
  'created_manual',
  'claimed',
  'rejected',
  'stage_changed',
  'deleted',
  'restored',
  'edited'
);

create type public.search_status as enum (
  'pending',
  'running',
  'done',
  'failed'
);

create type public.message_kind as enum (
  'info',
  'tip',
  'win'
);
