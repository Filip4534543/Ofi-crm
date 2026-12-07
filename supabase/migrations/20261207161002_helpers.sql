-- Immutable normalizers used by generated columns and duplicate detection.
-- '-' and blank strings become null so they never match.

create or replace function public.norm_text(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when cleaned is null or cleaned = '-' then null
    else cleaned
  end
  from (
    select nullif(regexp_replace(lower(btrim(coalesce(value, ''))), '\s+', ' ', 'g'), '') as cleaned
  ) s;
$$;

create or replace function public.norm_phone(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when digits is null or digits = '' then null
    when digits ~ '^48[0-9]{9}$' then substring(digits from 3)
    else digits
  end
  from (
    select regexp_replace(coalesce(value, ''), '\D', '', 'g') as digits
  ) s;
$$;

create or replace function public.norm_url(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(
    regexp_replace(
      regexp_replace(
        regexp_replace(lower(btrim(coalesce(value, ''))), '^https?://', ''),
        '^www\.',
        ''
      ),
      '/+$',
      ''
    ),
    ''
  );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.norm_text(text) from public, anon, authenticated;
revoke all on function public.norm_phone(text) from public, anon, authenticated;
revoke all on function public.norm_url(text) from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;

grant execute on function public.norm_text(text) to authenticated, service_role;
grant execute on function public.norm_phone(text) to authenticated, service_role;
grant execute on function public.norm_url(text) to authenticated, service_role;
