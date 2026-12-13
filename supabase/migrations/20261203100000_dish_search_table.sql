-- smoke: supabase/smoke/dish_search_table.sql
-- Plain-text search is slow because every query reads thousands of full rows from public.dishes
-- (308k rows, 745 MB with indexes) on a database with 224 MB of cache. Step 1 of 3: add a
-- narrow copy holding only what search needs, one short row per dish the public can see
-- (approved for display and not archived), kept in sync by triggers. Nothing reads it yet, so
-- search results do not change. Step 2 adds a search that reads it, step 3 switches over.
--
-- tag_text joins food type, dish taste tags, dish cuisine tags and stall cuisine tags with a
-- unit separator (chr(31)). A search query never contains that character, so one ILIKE on
-- tag_text matches exactly what the four separate ILIKEs match today.
-- location is the stall's, else the dish's building's, as search_dishes computes it.
set local lock_timeout = '5s';

create table app_private.dish_search (
  dish_id text primary key references public.dishes (id) on delete cascade,
  venue_id text not null,
  building_id text not null,
  name text not null,
  venue_name text not null,
  tag_text text not null,
  rating_avg numeric not null,
  review_count integer not null,
  price numeric not null,
  merchant_draft boolean not null,
  location public.geography
);

comment on table app_private.dish_search is
  'Narrow copy of public dishes for search. Maintained by triggers on dishes, venues and buildings; rebuild with app_private.dish_search_rebuild().';

alter table app_private.dish_search enable row level security;
revoke all on table app_private.dish_search from public, anon, authenticated;

-- One query builds a row; the refresh, rebuild and drift check all read this view so they
-- cannot disagree. Only the definer functions below read it.
create view app_private.dish_search_rows as
  select
    d.id as dish_id,
    d.venue_id,
    d.building_id,
    d.name,
    v.name as venue_name,
    concat_ws(
      chr(31),
      coalesce(d.food_type, ''),
      app_private.catalog_tag_text(d.taste_tags),
      app_private.catalog_tag_text(d.cuisine_tags),
      app_private.catalog_tag_text(v.cuisine_tags)
    ) as tag_text,
    d.rating_avg,
    d.review_count,
    d.price,
    d.merchant_draft,
    coalesce(v.location, b.location) as location
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  join public.buildings b on b.id = d.building_id
  where public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
    and d.archived_at is null;

revoke all on table app_private.dish_search_rows from public, anon, authenticated;

-- Brings the given dishes up to date: removes the ones the public can no longer see, upserts the
-- rest. The ids are joined as a set (not "= any(array)", which is quadratic on a 300k-row import).
-- Each statement is atomic (delete, then insert .. on conflict), so two writers touching the same
-- dish cannot leave a stale row: the dishes row lock orders them and the later one wins.
create function app_private.dish_search_refresh(p_ids text[])
returns void
language sql
volatile
security definer
set search_path = pg_catalog, public, extensions
as $$
  delete from app_private.dish_search s
  using (select distinct unnest(p_ids) as id) k
  where s.dish_id = k.id
    and not exists (select 1 from app_private.dish_search_rows r where r.dish_id = s.dish_id);

  insert into app_private.dish_search
  select r.*
  from (select distinct unnest(p_ids) as id) k
  join app_private.dish_search_rows r on r.dish_id = k.id
  on conflict (dish_id) do update set
    venue_id = excluded.venue_id,
    building_id = excluded.building_id,
    name = excluded.name,
    venue_name = excluded.venue_name,
    tag_text = excluded.tag_text,
    rating_avg = excluded.rating_avg,
    review_count = excluded.review_count,
    price = excluded.price,
    merchant_draft = excluded.merchant_draft,
    location = excluded.location
  -- Compared as text: geography's = compares bounding boxes, the text form is exact.
  where (dish_search.*)::text is distinct from (excluded.*)::text;
$$;

-- Full rebuild, for after a bulk import that bypassed triggers or when the drift check finds a gap.
create function app_private.dish_search_rebuild()
returns bigint
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_count bigint;
begin
  -- race-ok: the lock below serialises rebuilds; trigger refreshes wait on it.
  lock table app_private.dish_search in share row exclusive mode;
  delete from app_private.dish_search;
  insert into app_private.dish_search select * from app_private.dish_search_rows;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Read-only consistency check: rows missing from the copy, rows that should not be there, and
-- rows whose values differ from the source. All three are 0 when the copy is right.
create function app_private.dish_search_drift()
returns table (missing bigint, extra bigint, stale bigint)
language sql
stable
security definer
set search_path = pg_catalog, public, extensions
as $$
  with src as (select * from app_private.dish_search_rows)
  select
    (select count(*) from src where not exists (select 1 from app_private.dish_search s where s.dish_id = src.dish_id)),
    (select count(*) from app_private.dish_search s where not exists (select 1 from src where src.dish_id = s.dish_id)),
    (select count(*) from src join app_private.dish_search s using (dish_id) where (s.*)::text is distinct from (src.*)::text)
$$;

-- Statement-level triggers with transition tables: a catalog import that writes 300k dishes in
-- one statement makes one refresh call, not 300k.
create function app_private.dish_search_after_dish_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
begin
  if tg_op = 'INSERT' then
    perform app_private.dish_search_refresh(array(select n.id from new_rows n));
  else
    -- EXCEPT, not a join: transition tables have no statistics, and a join planned as a nested
    -- loop is quadratic on a 300k-row import.
    perform app_private.dish_search_refresh(array(
      select c.id from (
        select n.id, n.venue_id, n.building_id, n.name, n.food_type, n.taste_tags, n.cuisine_tags,
          n.rating_avg, n.review_count, n.price, n.merchant_draft, n.archived_at,
          n.menu_approved_for_display, n.menu_rights_status, n.menu_source_url
        from new_rows n
        except
        select o.id, o.venue_id, o.building_id, o.name, o.food_type, o.taste_tags, o.cuisine_tags,
          o.rating_avg, o.review_count, o.price, o.merchant_draft, o.archived_at,
          o.menu_approved_for_display, o.menu_rights_status, o.menu_source_url
        from old_rows o
      ) c
      union
      -- An id change (never expected) also refreshes the old id.
      (select o.id from old_rows o except select n.id from new_rows n)
    ));
  end if;
  return null;
end;
$$;

create function app_private.dish_search_after_venue_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_ids text[];
begin
  select array_agg(d.id) into v_ids
  from public.dishes d
  where d.venue_id in (
    select c.id from (
      select n.id, n.name, n.cuisine_tags, n.location::text from new_rows n
      except
      select o.id, o.name, o.cuisine_tags, o.location::text from old_rows o
    ) c
  );
  if v_ids is not null then
    perform app_private.dish_search_refresh(v_ids);
  end if;
  return null;
end;
$$;

create function app_private.dish_search_after_building_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_ids text[];
begin
  select array_agg(d.id) into v_ids
  from public.dishes d
  where d.building_id in (
    select c.id from (
      select n.id, n.location::text from new_rows n
      except
      select o.id, o.location::text from old_rows o
    ) c
  );
  if v_ids is not null then
    perform app_private.dish_search_refresh(v_ids);
  end if;
  return null;
end;
$$;

revoke all on function app_private.dish_search_refresh(text[]) from public, anon, authenticated;
revoke all on function app_private.dish_search_rebuild() from public, anon, authenticated;
revoke all on function app_private.dish_search_drift() from public, anon, authenticated;
revoke all on function app_private.dish_search_after_dish_write() from public, anon, authenticated;
revoke all on function app_private.dish_search_after_venue_update() from public, anon, authenticated;
revoke all on function app_private.dish_search_after_building_update() from public, anon, authenticated;

create trigger trg_dish_search_after_dish_insert
  after insert on public.dishes
  referencing new table as new_rows
  for each statement execute function app_private.dish_search_after_dish_write();

create trigger trg_dish_search_after_dish_update
  after update on public.dishes
  referencing old table as old_rows new table as new_rows
  for each statement execute function app_private.dish_search_after_dish_write();

create trigger trg_dish_search_after_venue_update
  after update on public.venues
  referencing old table as old_rows new table as new_rows
  for each statement execute function app_private.dish_search_after_venue_update();

create trigger trg_dish_search_after_building_update
  after update on public.buildings
  referencing old table as old_rows new table as new_rows
  for each statement execute function app_private.dish_search_after_building_update();

-- Deleted dishes leave through the foreign key's on delete cascade.

insert into app_private.dish_search select * from app_private.dish_search_rows;

create index idx_dish_search_name_trgm on app_private.dish_search using gin (name gin_trgm_ops);
create index idx_dish_search_venue_name_trgm on app_private.dish_search using gin (venue_name gin_trgm_ops);
create index idx_dish_search_tag_text_trgm on app_private.dish_search using gin (tag_text gin_trgm_ops);
create index idx_dish_search_venue_id on app_private.dish_search (venue_id);
create index idx_dish_search_building_id on app_private.dish_search (building_id);

analyze app_private.dish_search;
