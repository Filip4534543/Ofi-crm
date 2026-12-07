-- Manual acceptance checks. The script rolls back, so it leaves no rows behind.
-- Run with a role that can set role authenticated (postgres / supabase_admin).

begin;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, aud, role)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a.ofitest@example.com', '{"display_name":"Anna"}'::jsonb, now(), 'authenticated', 'authenticated'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b.ofitest@example.com', '{"display_name":"Bartek"}'::jsonb, now(), 'authenticated', 'authenticated');

insert into public.leads (status, company_name, phone, source)
values ('analysis', 'Klinika Test', '+48 600 100 200', 'n8n');

insert into public.leads (status, owner_id, stage, company_name, source)
values (
  'pipeline',
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'new',
  'Czyjaś firma',
  'manual'
);

insert into public.leads (status, company_name, address, phone, source)
values ('rejected', 'Dentysta Alfa', 'ul. Długa 12 Kraków', '600200300', 'n8n');

insert into public.leads (status, owner_id, stage, company_name, source)
values (
  'pipeline',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'new',
  'Odrzut bez kontaktu',
  'manual'
);

insert into public.lead_events (lead_id, actor_id, type, from_stage, to_stage)
select id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'stage_changed', 'new', 'lost'
from public.leads
where company_name = 'Odrzut bez kontaktu';

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
set local role authenticated;

do $$
declare
  visible int;
  queue int;
  claimed public.leads;
  won public.leads;
  left_won public.leads;
  dup record;
  weak record;
  single record;
  stats record;
begin
  select count(*) into visible
  from public.leads
  where company_name = 'Czyjaś firma';
  if visible <> 0 then
    raise exception 'user A can see pipeline B (% rows)', visible;
  end if;

  select count(*) into queue
  from public.leads
  where status = 'analysis';
  if queue < 1 then
    raise exception 'user A cannot see analysis queue';
  end if;

  select * into claimed
  from public.claim_lead((select id from public.leads where company_name = 'Klinika Test' limit 1));

  begin
    perform public.claim_lead(claimed.id);
    raise exception 'second claim should fail';
  exception
    when others then
      if sqlerrm <> 'already_taken' then
        raise;
      end if;
  end;

  select * into won
  from public.move_lead(claimed.id, 'won', null, 5000, null);
  if won.earnings is distinct from 5000 then
    raise exception 'earnings expected 5000, got %', won.earnings;
  end if;

  select * into left_won
  from public.move_lead(claimed.id, 'lost', null, null, null);
  if left_won.earnings is not null then
    raise exception 'leaving won should clear earnings, got %', left_won.earnings;
  end if;

  select * into dup
  from public.find_duplicate('{"phone":"600100200"}'::jsonb);
  if dup.id is null then
    raise exception 'phone +48 and local form should match';
  end if;

  select * into weak
  from public.find_duplicate('{"company_name":"Dentysta Alfa","address":"ul. Długa 12 Kraków"}'::jsonb);
  if weak.id is null then
    raise exception 'company + address should be a duplicate';
  end if;

  select * into single
  from public.find_duplicate('{"company_name":"Dentysta Alfa"}'::jsonb);
  if single.id is not null then
    raise exception 'company alone should not be a duplicate';
  end if;

  select * into dup
  from public.find_duplicate('{"phone":"+48 600 200 300"}'::jsonb);
  if dup.status is distinct from 'rejected' then
    raise exception 'rejected lead should block import, got %', dup.status;
  end if;

  select * into stats
  from public.team_stats(current_date, current_date)
  where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  if stats.contacts <> 1 then
    raise exception 'new -> lost should not add a contact, contacts=%', stats.contacts;
  end if;
end $$;

do $$
begin
  update public.profiles
  set must_change_password = false
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  raise exception 'direct password flag update should fail';
exception
  when insufficient_privilege then
    null;
  when others then
    if sqlerrm = 'direct password flag update should fail' then
      raise exception 'user updated must_change_password directly';
    end if;
end $$;

do $$
declare
  flag boolean;
begin
  perform public.mark_password_changed();
  select must_change_password into flag
  from public.profiles
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if flag is not false then
    raise exception 'mark_password_changed did not clear the flag';
  end if;
end $$;

rollback;
