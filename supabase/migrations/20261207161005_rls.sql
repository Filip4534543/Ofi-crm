alter table public.profiles enable row level security;
alter table public.searches enable row level security;
alter table public.leads enable row level security;
alter table public.lead_events enable row level security;
alter table public.messages enable row level security;
alter table public.message_reads enable row level security;

revoke all on public.profiles, public.searches, public.leads, public.lead_events, public.messages, public.message_reads
  from public, anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

grant select on public.searches to authenticated;
grant select on public.leads to authenticated;
grant select on public.lead_events to authenticated;

grant select, insert, delete on public.messages to authenticated;
grant select, insert on public.message_reads to authenticated;

grant select, insert, update, delete on public.profiles, public.searches, public.leads, public.lead_events, public.messages, public.message_reads
  to service_role;

create policy profiles_select_authenticated
  on public.profiles
  for select
  to authenticated
  using (true);

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy searches_select_authenticated
  on public.searches
  for select
  to authenticated
  using (true);

create policy leads_select_visible
  on public.leads
  for select
  to authenticated
  using (
    status = 'analysis'
    or owner_id = (select auth.uid())
  );

create policy lead_events_select_visible
  on public.lead_events
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.leads l
      where l.id = lead_id
        and (
          l.status = 'analysis'
          or l.owner_id = (select auth.uid())
        )
    )
  );

create policy messages_select_authenticated
  on public.messages
  for select
  to authenticated
  using (true);

create policy messages_insert_own
  on public.messages
  for insert
  to authenticated
  with check (author_id = (select auth.uid()));

create policy messages_delete_own
  on public.messages
  for delete
  to authenticated
  using (author_id = (select auth.uid()));

create policy message_reads_select_authenticated
  on public.message_reads
  for select
  to authenticated
  using (true);

create policy message_reads_insert_own
  on public.message_reads
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));
