alter table public.leads replica identity full;
alter table public.messages replica identity full;
alter table public.message_reads replica identity full;
alter table public.searches replica identity full;

alter publication supabase_realtime add table public.leads;
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.message_reads;
alter publication supabase_realtime add table public.searches;
