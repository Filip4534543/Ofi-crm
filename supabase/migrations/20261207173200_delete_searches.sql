-- Removes one search, or every search when p_search_id is null.
-- Imported leads stay; only their link to the search is cleared.

create or replace function public.delete_searches(p_search_id bigint default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  removed integer;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.leads
  set search_id = null
  where search_id is not null
    and (p_search_id is null or search_id = p_search_id);

  delete from public.searches
  where p_search_id is null or id = p_search_id;

  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.delete_searches(bigint) from public, anon, authenticated;
grant execute on function public.delete_searches(bigint) to authenticated;
