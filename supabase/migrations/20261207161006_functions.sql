create or replace function public.find_duplicate(
  p_fields jsonb,
  p_exclude_id bigint default null
)
returns table (
  id bigint,
  status public.lead_status,
  matched_fields text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  with input as (
    select
      public.norm_phone(p_fields->>'phone') as phone,
      public.norm_url(p_fields->>'website') as website,
      public.norm_url(p_fields->>'maps_url') as maps_url,
      public.norm_text(p_fields->>'company_name') as company_raw,
      public.norm_text(p_fields->>'prospect_name') as prospect_raw,
      public.norm_text(p_fields->>'contact_name') as contact,
      public.norm_text(p_fields->>'address') as address_raw
  ),
  normed as (
    select
      phone,
      website,
      maps_url,
      case when company_raw is not null and char_length(company_raw) >= 3 then company_raw end as company,
      case when prospect_raw is not null and char_length(prospect_raw) >= 3 then prospect_raw end as prospect,
      contact,
      case when address_raw is not null and char_length(address_raw) >= 6 then address_raw end as address
    from input
  ),
  candidates as (
    select l.id, l.status, l.phone_norm, l.website_norm, l.maps_url_norm,
           l.company_norm, l.prospect_norm, l.contact_norm, l.address_norm
    from public.leads l
    cross join normed n
    where (p_exclude_id is null or l.id <> p_exclude_id)
      and (
        (n.phone is not null and l.phone_norm = n.phone)
        or (n.website is not null and l.website_norm = n.website)
        or (n.maps_url is not null and l.maps_url_norm = n.maps_url)
        or (n.company is not null and l.company_norm = n.company)
        or (n.prospect is not null and l.prospect_norm = n.prospect)
        or (n.contact is not null and l.contact_norm = n.contact)
        or (n.address is not null and l.address_norm = n.address)
      )
  ),
  scored as (
    select
      c.id,
      c.status,
      array_remove(array[
        case when n.phone is not null and c.phone_norm = n.phone then 'phone' end,
        case when n.website is not null and c.website_norm = n.website then 'website' end,
        case when n.maps_url is not null and c.maps_url_norm = n.maps_url then 'maps_url' end,
        case when n.company is not null and c.company_norm = n.company then 'company_name' end,
        case when n.prospect is not null and c.prospect_norm = n.prospect then 'prospect_name' end,
        case when n.contact is not null and c.contact_norm = n.contact then 'contact_name' end,
        case when n.address is not null and c.address_norm = n.address then 'address' end
      ], null) as matched_fields
    from candidates c
    cross join normed n
  )
  select s.id, s.status, s.matched_fields
  from scored s
  where 'phone' = any (s.matched_fields)
     or 'website' = any (s.matched_fields)
     or 'maps_url' = any (s.matched_fields)
     or cardinality(s.matched_fields) >= 2
  order by s.id
  limit 1;
$$;

create or replace function public.claim_lead(p_lead_id bigint)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.leads
  set status = 'pipeline',
      owner_id = uid,
      stage = 'new',
      claimed_at = pg_catalog.now(),
      decided_by = uid
  where id = p_lead_id
    and status = 'analysis'
  returning * into row;

  if row.id is null then
    raise exception 'already_taken' using errcode = 'P0001';
  end if;

  insert into public.lead_events (lead_id, actor_id, type, to_stage)
  values (row.id, uid, 'claimed', 'new');

  return row;
end;
$$;

create or replace function public.reject_lead(p_lead_id bigint)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.leads
  set status = 'rejected',
      decided_by = uid
  where id = p_lead_id
    and status = 'analysis'
  returning * into row;

  if row.id is null then
    raise exception 'already_taken' using errcode = 'P0001';
  end if;

  insert into public.lead_events (lead_id, actor_id, type)
  values (row.id, uid, 'rejected');

  return row;
end;
$$;

create or replace function public.undo_reject(p_lead_id bigint)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.leads
  set status = 'analysis',
      decided_by = null
  where id = p_lead_id
    and status = 'rejected'
    and decided_by = uid
    and exists (
      select 1
      from public.lead_events e
      where e.lead_id = p_lead_id
        and e.actor_id = uid
        and e.type = 'rejected'
        and e.created_at > pg_catalog.now() - interval '5 minutes'
    )
  returning * into row;

  if row.id is null then
    raise exception 'undo_expired' using errcode = 'P0001';
  end if;

  delete from public.lead_events
  where id = (
    select e.id
    from public.lead_events e
    where e.lead_id = p_lead_id
      and e.actor_id = uid
      and e.type = 'rejected'
    order by e.created_at desc
    limit 1
  );

  return row;
end;
$$;

create or replace function public.release_lead(p_lead_id bigint)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.leads
  set status = 'analysis',
      owner_id = null,
      stage = null,
      claimed_at = null,
      decided_by = null
  where id = p_lead_id
    and status = 'pipeline'
    and owner_id = uid
    and stage = 'new'
    and decided_by = uid
    and claimed_at > pg_catalog.now() - interval '5 minutes'
  returning * into row;

  if row.id is null then
    raise exception 'release_expired' using errcode = 'P0001';
  end if;

  delete from public.lead_events
  where id = (
    select e.id
    from public.lead_events e
    where e.lead_id = p_lead_id
      and e.actor_id = uid
      and e.type = 'claimed'
    order by e.created_at desc
    limit 1
  );

  return row;
end;
$$;

create or replace function public.move_lead(
  p_lead_id bigint,
  p_to_stage public.lead_stage,
  p_note text default null,
  p_amount numeric default null,
  p_next_contact_on date default null
)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
  previous public.lead_stage;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select stage into previous
  from public.leads
  where id = p_lead_id
    and status = 'pipeline'
    and owner_id = uid
  for update;

  if previous is null and not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  update public.leads
  set stage = p_to_stage,
      agreed_sum = case when p_amount is not null then p_amount else agreed_sum end,
      earnings = case
        when p_to_stage = 'won' then coalesce(p_amount, agreed_sum)
        when previous = 'won' and p_to_stage <> 'won' then null
        else earnings
      end,
      next_contact_on = p_next_contact_on
  where id = p_lead_id
  returning * into row;

  insert into public.lead_events (lead_id, actor_id, type, from_stage, to_stage, note, amount)
  values (row.id, uid, 'stage_changed', previous, p_to_stage, nullif(btrim(coalesce(p_note, '')), ''), p_amount);

  return row;
end;
$$;

create or replace function public.update_lead(p_lead_id bigint, p_fields jsonb)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
  changed text[] := array[]::text[];
  key text;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into row
  from public.leads
  where id = p_lead_id
    and status = 'pipeline'
    and owner_id = uid
  for update;

  if row.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  foreach key in array array[
    'company_name', 'prospect_name', 'contact_name', 'phone', 'email',
    'address', 'city', 'website', 'note', 'agreed_sum', 'next_contact_on'
  ]
  loop
    if p_fields ? key then
      changed := changed || key;
    end if;
  end loop;

  if cardinality(changed) = 0 then
    return row;
  end if;

  if coalesce(
    case when p_fields ? 'company_name' then nullif(btrim(p_fields->>'company_name'), '') else row.company_name end,
    case when p_fields ? 'prospect_name' then nullif(btrim(p_fields->>'prospect_name'), '') else row.prospect_name end
  ) is null then
    raise exception 'name_required' using errcode = 'P0001';
  end if;

  update public.leads
  set company_name = case when p_fields ? 'company_name' then nullif(btrim(p_fields->>'company_name'), '') else company_name end,
      prospect_name = case when p_fields ? 'prospect_name' then nullif(btrim(p_fields->>'prospect_name'), '') else prospect_name end,
      contact_name = case when p_fields ? 'contact_name' then nullif(btrim(p_fields->>'contact_name'), '') else contact_name end,
      phone = case when p_fields ? 'phone' then nullif(btrim(p_fields->>'phone'), '') else phone end,
      email = case when p_fields ? 'email' then nullif(btrim(p_fields->>'email'), '') else email end,
      address = case when p_fields ? 'address' then nullif(btrim(p_fields->>'address'), '') else address end,
      city = case when p_fields ? 'city' then nullif(btrim(p_fields->>'city'), '') else city end,
      website = case when p_fields ? 'website' then nullif(btrim(p_fields->>'website'), '') else website end,
      note = case when p_fields ? 'note' then nullif(btrim(p_fields->>'note'), '') else note end,
      agreed_sum = case
        when p_fields ? 'agreed_sum' then nullif(p_fields->>'agreed_sum', '')::numeric
        else agreed_sum
      end,
      next_contact_on = case
        when p_fields ? 'next_contact_on' then nullif(p_fields->>'next_contact_on', '')::date
        else next_contact_on
      end
  where id = p_lead_id
  returning * into row;

  if coalesce(row.company_name, row.prospect_name) is null then
    raise exception 'name_required' using errcode = 'P0001';
  end if;

  insert into public.lead_events (lead_id, actor_id, type, note)
  values (row.id, uid, 'edited', array_to_string(changed, ','));

  return row;
end;
$$;

create or replace function public.create_manual_lead(p_fields jsonb, p_note text default null)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
  dup record;
  company text := nullif(btrim(p_fields->>'company_name'), '');
  prospect text := nullif(btrim(p_fields->>'prospect_name'), '');
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if company is null and prospect is null then
    raise exception 'name_required' using errcode = 'P0001';
  end if;

  select d.id, d.status into dup
  from public.find_duplicate(p_fields, null) d;

  if dup.id is not null then
    raise exception 'duplicate' using errcode = 'P0001', detail = dup.status::text;
  end if;

  insert into public.leads (
    status, owner_id, stage, company_name, prospect_name, contact_name,
    phone, email, address, city, website, note, source
  )
  values (
    'pipeline',
    uid,
    'new',
    company,
    prospect,
    nullif(btrim(p_fields->>'contact_name'), ''),
    nullif(btrim(p_fields->>'phone'), ''),
    nullif(btrim(p_fields->>'email'), ''),
    nullif(btrim(p_fields->>'address'), ''),
    nullif(btrim(p_fields->>'city'), ''),
    nullif(btrim(p_fields->>'website'), ''),
    nullif(btrim(coalesce(p_note, p_fields->>'note', '')), ''),
    'manual'
  )
  returning * into row;

  insert into public.lead_events (lead_id, actor_id, type, to_stage, note)
  values (row.id, uid, 'created_manual', 'new', nullif(btrim(coalesce(p_note, '')), ''));

  return row;
end;
$$;

create or replace function public.delete_lead(p_lead_id bigint)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.leads
  set status = 'deleted',
      deleted_at = pg_catalog.now()
  where id = p_lead_id
    and status = 'pipeline'
    and owner_id = uid
  returning * into row;

  if row.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  insert into public.lead_events (lead_id, actor_id, type, from_stage, to_stage)
  values (row.id, uid, 'deleted', row.stage, row.stage);

  return row;
end;
$$;

create or replace function public.restore_lead(p_lead_id bigint)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.leads;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  update public.leads
  set status = 'pipeline',
      deleted_at = null
  where id = p_lead_id
    and status = 'deleted'
    and owner_id = uid
  returning * into row;

  if row.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  insert into public.lead_events (lead_id, actor_id, type, to_stage)
  values (row.id, uid, 'restored', row.stage);

  return row;
end;
$$;

create or replace function public.purge_lead(p_lead_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  removed bigint;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  delete from public.leads
  where id = p_lead_id
    and status = 'deleted'
    and owner_id = uid
  returning id into removed;

  if removed is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.team_stats(p_from date, p_to date)
returns table (
  user_id uuid,
  display_name text,
  email text,
  analyzed bigint,
  taken bigint,
  contacts bigint,
  meetings bigint,
  wins bigint,
  earnings numeric,
  pipeline_count bigint,
  stages jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'invalid_range' using errcode = 'P0001';
  end if;

  return query
  with bounds as (
    select
      (p_from::timestamp at time zone 'Europe/Warsaw') as start_at,
      ((p_to + 1)::timestamp at time zone 'Europe/Warsaw') as end_at
  ),
  events as (
    select e.lead_id, e.actor_id, e.type, e.from_stage, e.to_stage
    from public.lead_events e
    cross join bounds b
    where e.actor_id is not null
      and e.created_at >= b.start_at
      and e.created_at < b.end_at
  ),
  agg as (
    select
      e.actor_id,
      count(distinct e.lead_id) filter (where e.type in ('claimed', 'rejected')) as analyzed,
      count(distinct e.lead_id) filter (where e.type = 'claimed') as taken,
      count(distinct e.lead_id) filter (
        where e.type = 'stage_changed'
          and e.from_stage is distinct from e.to_stage
          and not (e.from_stage = 'new' and e.to_stage = 'lost')
      ) as contacts,
      count(distinct e.lead_id) filter (
        where e.type = 'stage_changed' and e.to_stage = 'meeting_booked'
      ) as meetings,
      count(distinct e.lead_id) filter (
        where e.type = 'stage_changed' and e.to_stage = 'won'
      ) as wins
    from events e
    group by e.actor_id
  ),
  earn as (
    select l.owner_id, coalesce(sum(l.earnings), 0) as earnings
    from public.leads l
    cross join bounds b
    where l.owner_id is not null
      and l.status = 'pipeline'
      and l.stage = 'won'
      and exists (
        select 1
        from public.lead_events e
        where e.lead_id = l.id
          and e.type = 'stage_changed'
          and e.to_stage = 'won'
          and e.created_at >= b.start_at
          and e.created_at < b.end_at
      )
    group by l.owner_id
  ),
  pipe as (
    select
      s.owner_id,
      sum(s.cnt)::bigint as pipeline_count,
      jsonb_object_agg(s.stage, s.cnt) as stages
    from (
      select owner_id, stage::text as stage, count(*) as cnt
      from public.leads
      where status = 'pipeline'
      group by owner_id, stage
    ) s
    group by s.owner_id
  )
  select
    p.id,
    p.display_name,
    p.email,
    coalesce(a.analyzed, 0),
    coalesce(a.taken, 0),
    coalesce(a.contacts, 0),
    coalesce(a.meetings, 0),
    coalesce(a.wins, 0),
    coalesce(e.earnings, 0),
    coalesce(pi.pipeline_count, 0),
    coalesce(pi.stages, '{}'::jsonb)
  from public.profiles p
  left join agg a on a.actor_id = p.id
  left join earn e on e.owner_id = p.id
  left join pipe pi on pi.owner_id = p.id
  order by coalesce(a.meetings, 0) desc, p.display_name;
end;
$$;

create or replace function public.start_search(p_keyword text, p_city text)
returns public.searches
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  keyword text := btrim(coalesce(p_keyword, ''));
  city text := btrim(coalesce(p_city, ''));
  row public.searches;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if char_length(keyword) < 2 or char_length(keyword) > 80
     or char_length(city) < 2 or char_length(city) > 80 then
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

  insert into public.searches (keyword, city, requested_by, status)
  values (keyword, city, uid, 'pending')
  returning * into row;

  return row;
end;
$$;

create or replace function public.complete_search(
  p_search_id bigint,
  p_status public.search_status,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('running', 'failed', 'done') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;

  update public.searches
  set status = p_status,
      error = p_error,
      finished_at = case when p_status in ('done', 'failed') then pg_catalog.now() else finished_at end
  where id = p_search_id;
end;
$$;

-- n8n posts a normalized batch. done omitted or true finishes the search.
-- done false keeps it running so later batches can append.
-- A payload with "error" and no leads marks the search failed.
create or replace function public.ingest_n8n_batch(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  search_id bigint := nullif(p_payload->>'search_id', '')::bigint;
  done_flag boolean := case
    when p_payload ? 'done' then (p_payload->>'done')::boolean
    else true
  end;
  err text := nullif(btrim(coalesce(p_payload->>'error', '')), '');
  lead jsonb;
  created_ids bigint[] := array[]::bigint[];
  skipped_duplicate integer := 0;
  skipped_invalid integer := 0;
  city_fallback text;
  company text;
  prospect text;
  new_id bigint;
  dup record;
begin
  if err is not null and (p_payload->'leads' is null or jsonb_typeof(p_payload->'leads') <> 'array' or jsonb_array_length(p_payload->'leads') = 0) then
    if search_id is not null then
      update public.searches
      set status = 'failed',
          error = err,
          finished_at = pg_catalog.now()
      where id = search_id;
    end if;
    return jsonb_build_object('created', 0, 'skipped', jsonb_build_object('duplicate', 0, 'invalid', 0), 'ids', '[]'::jsonb, 'failed', true);
  end if;

  if search_id is not null then
    select s.city into city_fallback from public.searches s where s.id = search_id;
  end if;

  if p_payload ? 'leads' and jsonb_typeof(p_payload->'leads') = 'array' then
    for lead in select value from jsonb_array_elements(p_payload->'leads')
    loop
      company := nullif(btrim(coalesce(lead->>'company_name', '')), '');
      prospect := nullif(btrim(coalesce(lead->>'prospect_name', '')), '');

      if company is null and prospect is null then
        skipped_invalid := skipped_invalid + 1;
        continue;
      end if;

      select d.id, d.status into dup
      from public.find_duplicate(lead, null) d;

      if dup.id is not null then
        skipped_duplicate := skipped_duplicate + 1;
        continue;
      end if;

      insert into public.leads (
        status, company_name, prospect_name, contact_name, phone, email,
        address, city, website, maps_url, rating, rating_count, note,
        search_id, source, raw
      )
      values (
        'analysis',
        company,
        prospect,
        nullif(btrim(coalesce(lead->>'contact_name', '')), ''),
        nullif(btrim(coalesce(lead->>'phone', '')), ''),
        nullif(btrim(coalesce(lead->>'email', '')), ''),
        nullif(btrim(coalesce(lead->>'address', '')), ''),
        coalesce(nullif(btrim(coalesce(lead->>'city', '')), ''), city_fallback),
        nullif(btrim(coalesce(lead->>'website', '')), ''),
        nullif(btrim(coalesce(lead->>'maps_url', '')), ''),
        case when lead->>'rating' ~ '^-?[0-9]+(\.[0-9]+)?$' then (lead->>'rating')::numeric else null end,
        case when lead->>'rating_count' ~ '^[0-9]+$' then (lead->>'rating_count')::integer else null end,
        nullif(btrim(coalesce(lead->>'note', '')), ''),
        search_id,
        'n8n',
        coalesce(lead->'raw', '{}'::jsonb)
      )
      returning id into new_id;

      created_ids := created_ids || new_id;

      insert into public.lead_events (lead_id, actor_id, type)
      values (new_id, null, 'imported');
    end loop;
  end if;

  if search_id is not null then
    update public.searches
    set leads_received = leads_received + cardinality(created_ids),
        leads_skipped = leads_skipped + skipped_duplicate + skipped_invalid,
        status = case when done_flag then 'done'::public.search_status else status end,
        finished_at = case when done_flag then pg_catalog.now() else finished_at end,
        error = case when done_flag then null else error end
    where id = search_id;
  end if;

  return jsonb_build_object(
    'created', cardinality(created_ids),
    'skipped', jsonb_build_object('duplicate', skipped_duplicate, 'invalid', skipped_invalid),
    'ids', to_jsonb(created_ids)
  );
end;
$$;

revoke all on function public.find_duplicate(jsonb, bigint) from public, anon, authenticated;
revoke all on function public.claim_lead(bigint) from public, anon, authenticated;
revoke all on function public.reject_lead(bigint) from public, anon, authenticated;
revoke all on function public.undo_reject(bigint) from public, anon, authenticated;
revoke all on function public.release_lead(bigint) from public, anon, authenticated;
revoke all on function public.move_lead(bigint, public.lead_stage, text, numeric, date) from public, anon, authenticated;
revoke all on function public.update_lead(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.create_manual_lead(jsonb, text) from public, anon, authenticated;
revoke all on function public.delete_lead(bigint) from public, anon, authenticated;
revoke all on function public.restore_lead(bigint) from public, anon, authenticated;
revoke all on function public.purge_lead(bigint) from public, anon, authenticated;
revoke all on function public.team_stats(date, date) from public, anon, authenticated;
revoke all on function public.start_search(text, text) from public, anon, authenticated;
revoke all on function public.complete_search(bigint, public.search_status, text) from public, anon, authenticated;
revoke all on function public.ingest_n8n_batch(jsonb) from public, anon, authenticated;

grant execute on function public.find_duplicate(jsonb, bigint) to authenticated, service_role;
grant execute on function public.claim_lead(bigint) to authenticated;
grant execute on function public.reject_lead(bigint) to authenticated;
grant execute on function public.undo_reject(bigint) to authenticated;
grant execute on function public.release_lead(bigint) to authenticated;
grant execute on function public.move_lead(bigint, public.lead_stage, text, numeric, date) to authenticated;
grant execute on function public.update_lead(bigint, jsonb) to authenticated;
grant execute on function public.create_manual_lead(jsonb, text) to authenticated;
grant execute on function public.delete_lead(bigint) to authenticated;
grant execute on function public.restore_lead(bigint) to authenticated;
grant execute on function public.purge_lead(bigint) to authenticated;
grant execute on function public.team_stats(date, date) to authenticated;
grant execute on function public.start_search(text, text) to authenticated;
grant execute on function public.complete_search(bigint, public.search_status, text) to service_role;
grant execute on function public.ingest_n8n_batch(jsonb) to service_role;
