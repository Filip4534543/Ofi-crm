alter table public.searches
  add column if not exists has_website text not null default 'nie',
  add column if not exists min_reviews integer not null default 5;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'searches_has_website_check') then
    alter table public.searches
      add constraint searches_has_website_check check (has_website in ('tak', 'nie'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'searches_min_reviews_check') then
    alter table public.searches
      add constraint searches_min_reviews_check check (min_reviews between 0 and 100000);
  end if;
end $$;

drop function if exists public.start_search(text, text);

create function public.start_search(
  p_keyword text,
  p_city text,
  p_has_website text default 'nie',
  p_min_reviews integer default 5
)
returns public.searches
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  keyword text := btrim(coalesce(p_keyword, ''));
  city text := btrim(coalesce(p_city, ''));
  website text := case when lower(btrim(coalesce(p_has_website, 'nie'))) = 'tak' then 'tak' else 'nie' end;
  reviews integer := coalesce(p_min_reviews, 5);
  row public.searches;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if char_length(keyword) < 2 or char_length(keyword) > 80
     or char_length(city) < 2 or char_length(city) > 80
     or reviews < 0 or reviews > 100000 then
    raise exception 'invalid_search' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.searches s
    where s.requested_by = uid
      and s.status in ('pending', 'running')
  ) then
    raise exception 'search_busy' using errcode = 'P0001';
  end if;

  insert into public.searches (keyword, city, requested_by, status, has_website, min_reviews)
  values (keyword, city, uid, 'pending', website, reviews)
  returning * into row;

  return row;
end;
$$;

revoke all on function public.start_search(text, text, text, integer) from public, anon;
grant execute on function public.start_search(text, text, text, integer) to authenticated;
