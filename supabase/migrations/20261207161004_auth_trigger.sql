-- Copies a new auth user into profiles. display_name and created_by are taken
-- from raw_user_meta_data only at insert time (the creating edge function sets them).
-- They are not used for authorization.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  display_name text := nullif(btrim(meta->>'display_name'), '');
  created_by uuid := nullif(meta->>'created_by', '')::uuid;
begin
  if display_name is null then
    display_name := split_part(new.email, '@', 1);
  end if;

  insert into public.profiles (id, email, display_name, created_by, must_change_password)
  values (new.id, new.email, display_name, created_by, true);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.mark_password_changed()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.profiles
  set must_change_password = false
  where id = auth.uid();
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.mark_password_changed() from public, anon, authenticated;
grant execute on function public.mark_password_changed() to authenticated;
