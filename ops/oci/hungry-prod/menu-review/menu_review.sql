-- Approval step for menu photo lines (dishes_draft): list them, then move the approved ones into
-- the stall's menu. Run as postgres on the server; nothing here is reachable from the app.
create schema if not exists app_private;

-- Lines of one upload, numbered the same way every time (by name, then price).
create or replace function app_private.menu_photo_lines(p_submission uuid)
returns table (line int, draft_id uuid, name text, price numeric(10,2), review_status text)
language sql stable set search_path = public, pg_catalog as $$
  select (row_number() over (order by d.name_normalized, d.price_cents nulls last, d.id))::int,
         d.id, d.name, (d.price_cents / 100.0)::numeric(10,2), d.review_status
  from dishes_draft d
  where d.source_photo_id = p_submission
  order by 1;
$$;

-- Course for the app's food-first rows, from the dish name and price.
create or replace function app_private.menu_photo_course(p_name text, p_price numeric)
returns text language sql immutable as $$
  select case
    when p_name ~* '\m(kopi|teh|milo|coffee|latte|tea|juice|soda|coke|sprite|water|drink|bandung|barley|lime|smoothie|milkshake)\M' then 'Drink'
    when p_name ~* '\m(cake|ice cream|pudding|chendol|waffle|tart|brownie|cookie|dessert|bingsu|kueh)\M' then 'Dessert & bakery'
    when p_name ~* '\m(sauce|fries|coleslaw|extra|add|side|topping)\M' and coalesce(p_price, 0) < 7 then 'Side'
    when p_name ~* '\m(soup|bread|salad|nuggets?|sausage|meatball|wings?)\M' and coalesce(p_price, 0) < 5 then 'Side'
    else 'Main'
  end;
$$;

-- Move the lines of one upload into the stall's menu.
--   p_skip:    line numbers to leave out (they are marked rejected)
--   p_renames: {"<line number>" or "<name>|<price>" or "<name>": "New name"} to fix a name first
-- Lines with no price, charges (takeaway, packaging, service) and dishes the stall already has at
-- the same price are not added. Returns what happened to every line.
create or replace function app_private.approve_menu_photo(
  p_submission uuid, p_skip int[] default '{}', p_renames jsonb default '{}'::jsonb)
returns table (line int, name text, price numeric(10,2), outcome text)
language plpgsql set search_path = public, pg_catalog as $$
#variable_conflict use_column
declare
  v_sub record;
  r record;
  v_name text;
  v_id text;
begin
  select s.id, s.venue_id, s.building_id into v_sub from menu_photo_submissions s where s.id = p_submission;
  if not found then raise exception 'No menu photo upload with id %', p_submission; end if;

  for r in select * from app_private.menu_photo_lines(p_submission) loop
    line := r.line; price := r.price;
    v_name := btrim(coalesce(p_renames ->> r.line::text,
                             p_renames ->> (r.name || '|' || to_char(r.price, 'FM999990.00')),
                             p_renames ->> r.name,
                             r.name));
    name := v_name;
    if r.review_status not in ('pending', 'accepted', 'edited') then
      outcome := 'already ' || r.review_status;
    elsif r.line = any (p_skip) then
      update dishes_draft set review_status = 'rejected', reviewed_at = now(), updated_at = now() where id = r.draft_id;
      outcome := 'left out';
    elsif r.price is null or r.price <= 0 then
      update dishes_draft set review_status = 'rejected', reviewed_at = now(), updated_at = now() where id = r.draft_id;
      outcome := 'left out: no price';
    elsif v_name ~* '\m(takeaway|take away|packaging|container|service charge|gst|charge)\M' then
      update dishes_draft set review_status = 'rejected', reviewed_at = now(), updated_at = now() where id = r.draft_id;
      outcome := 'left out: a charge, not a dish';
    elsif exists (select 1 from dishes d where d.venue_id = v_sub.venue_id and d.archived_at is null
                  and lower(regexp_replace(d.name, '\s+', ' ', 'g')) = lower(v_name) and d.price = r.price) then
      update dishes_draft set review_status = 'duplicate', reviewed_at = now(), updated_at = now() where id = r.draft_id;
      outcome := 'already on the menu';
    else
      v_id := 'dsh-photo-' || md5(v_sub.venue_id || '|' || lower(v_name) || '|' || r.price::text);
      insert into dishes (id, venue_id, building_id, name, price, source_type, source_confidence,
                          menu_approved_for_display, menu_rights_status, menu_verified_at,
                          price_confidence, price_checked_at, course)
      select v_id, v_sub.venue_id, v.building_id, v_name, r.price, 'menu_photo', 0.9,
             true, 'user_submitted', now(), 'counter_price', now(), app_private.menu_photo_course(v_name, r.price)
      from venues v where v.id = v_sub.venue_id
      on conflict (id) do nothing;
      update dishes_draft set review_status = 'promoted', promoted_dish_id = v_id,
             name = v_name, reviewed_at = now(), updated_at = now() where id = r.draft_id;
      outcome := 'added';
    end if;
    return next;
  end loop;
end;
$$;

revoke all on function app_private.menu_photo_lines(uuid) from public;
revoke all on function app_private.approve_menu_photo(uuid, int[], jsonb) from public;
