create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  display_name text not null,
  created_by uuid references public.profiles (id) on delete set null,
  must_change_password boolean not null default true,
  created_at timestamptz not null default pg_catalog.now()
);

create table public.searches (
  id bigint generated always as identity primary key,
  keyword text not null,
  city text not null,
  requested_by uuid not null references public.profiles (id),
  status public.search_status not null default 'pending',
  leads_received integer not null default 0,
  leads_skipped integer not null default 0,
  error text,
  created_at timestamptz not null default pg_catalog.now(),
  finished_at timestamptz
);

create table public.leads (
  id bigint generated always as identity primary key,
  status public.lead_status not null,
  owner_id uuid references public.profiles (id),
  stage public.lead_stage,
  company_name text,
  prospect_name text,
  contact_name text,
  phone text,
  email text,
  address text,
  city text,
  website text,
  maps_url text,
  rating numeric,
  rating_count integer,
  note text,
  agreed_sum numeric(12, 2),
  earnings numeric(12, 2),
  next_contact_on date,
  search_id bigint references public.searches (id),
  source text not null,
  raw jsonb,
  phone_norm text generated always as (public.norm_phone(phone)) stored,
  website_norm text generated always as (public.norm_url(website)) stored,
  maps_url_norm text generated always as (public.norm_url(maps_url)) stored,
  company_norm text generated always as (public.norm_text(company_name)) stored,
  prospect_norm text generated always as (public.norm_text(prospect_name)) stored,
  contact_norm text generated always as (public.norm_text(contact_name)) stored,
  address_norm text generated always as (public.norm_text(address)) stored,
  claimed_at timestamptz,
  decided_by uuid references public.profiles (id),
  deleted_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint leads_source_check check (source in ('n8n', 'manual')),
  constraint leads_name_check check (coalesce(company_name, prospect_name) is not null),
  constraint leads_pipeline_owner_check check (
    status not in ('pipeline', 'deleted')
    or (owner_id is not null and stage is not null)
  ),
  constraint leads_queue_owner_check check (
    status not in ('analysis', 'rejected')
    or owner_id is null
  ),
  constraint leads_queue_stage_check check (
    status not in ('analysis', 'rejected')
    or stage is null
  )
);

create trigger leads_set_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

create table public.lead_events (
  id bigint generated always as identity primary key,
  lead_id bigint not null references public.leads (id) on delete cascade,
  actor_id uuid references public.profiles (id),
  type public.lead_event_type not null,
  from_stage public.lead_stage,
  to_stage public.lead_stage,
  note text,
  amount numeric(12, 2),
  created_at timestamptz not null default pg_catalog.now()
);

create table public.messages (
  id bigint generated always as identity primary key,
  author_id uuid not null references public.profiles (id),
  body text not null,
  kind public.message_kind not null default 'info',
  created_at timestamptz not null default pg_catalog.now(),
  constraint messages_body_len check (char_length(body) between 1 and 1000)
);

create table public.message_reads (
  message_id bigint not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  read_at timestamptz not null default pg_catalog.now(),
  primary key (message_id, user_id)
);

create index leads_status_idx on public.leads (status);
create index leads_owner_status_stage_idx on public.leads (owner_id, status, stage);
create index leads_status_created_idx on public.leads (status, created_at desc);
create index leads_phone_norm_idx on public.leads (phone_norm) where phone_norm is not null;
create index leads_website_norm_idx on public.leads (website_norm) where website_norm is not null;
create index leads_maps_url_norm_idx on public.leads (maps_url_norm) where maps_url_norm is not null;
create index leads_company_norm_idx on public.leads (company_norm) where company_norm is not null;
create index leads_prospect_norm_idx on public.leads (prospect_norm) where prospect_norm is not null;
create index leads_contact_norm_idx on public.leads (contact_norm) where contact_norm is not null;
create index leads_address_norm_idx on public.leads (address_norm) where address_norm is not null;

create index lead_events_lead_created_idx on public.lead_events (lead_id, created_at desc);
create index lead_events_actor_type_created_idx on public.lead_events (actor_id, type, created_at);

create index searches_requested_status_idx on public.searches (requested_by, status);
create index messages_author_created_idx on public.messages (author_id, created_at desc);
