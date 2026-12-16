-- smoke: supabase/smoke/speed_round6_stall_search_terms.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed audit 2026-12-16, round 6 (thread "Speed up data loading across the Hungry app").
-- Stall search scores every dish whose name or food type matches a query word ("chicken rice": about
-- 41,000 dishes). It read them from catalog_raw_dish_cards, whose rows are wide (photos, prices, tags,
-- text), so finding 41,000 dishes meant reading about 44,000 table pages (340 MB), plus the rows of
-- older releases the trigram indexes also point at: 1.1 s warm, 2.6 s cold on the live database.
-- catalog_dish_search_terms keeps only what that step reads (release, dish, stall, name, food type),
-- about 60 bytes a row, so the same lookup reads a few hundred pages. Triggers on the card table keep
-- it in step with every insert, update and delete (publishing, holds, one-off fixes), and removing a
-- release removes its rows. Only the stall search's dish word step reads it; answers are unchanged.
-- Rollback: supabase/rollbacks/20261217093000_speed_round6_stall_search_terms.down.sql.

create table if not exists public.catalog_dish_search_terms (
  release_id uuid not null references public.catalog_releases(id) on delete cascade,
  id text not null,
  venue_id text not null,
  name text not null,
  food_type text,
  primary key (release_id, id)
);
alter table public.catalog_dish_search_terms enable row level security;
revoke all on table public.catalog_dish_search_terms from public, anon, authenticated;
comment on table public.catalog_dish_search_terms is
  'Slim copy of catalog_raw_dish_cards (release, id, venue, name, food type) for stall search word matching. Kept in step by triggers on catalog_raw_dish_cards.';

create or replace function app_private.catalog_dish_search_terms_sync()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if tg_op in ('DELETE', 'UPDATE') then
    delete from public.catalog_dish_search_terms t
    using old_rows o
    where t.release_id = o.release_id and t.id = o.id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    insert into public.catalog_dish_search_terms (release_id, id, venue_id, name, food_type)
    select n.release_id, n.id, n.venue_id, n.name, n.food_type from new_rows n
    on conflict (release_id, id) do update
      set venue_id = excluded.venue_id, name = excluded.name, food_type = excluded.food_type;
  end if;
  return null;
end;
$$;
revoke all on function app_private.catalog_dish_search_terms_sync() from public, anon, authenticated;

drop trigger if exists catalog_dish_search_terms_ins on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_terms_upd on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_terms_del on public.catalog_raw_dish_cards;
create trigger catalog_dish_search_terms_ins after insert on public.catalog_raw_dish_cards
  referencing new table as new_rows for each statement execute function app_private.catalog_dish_search_terms_sync();
create trigger catalog_dish_search_terms_upd after update on public.catalog_raw_dish_cards
  referencing old table as old_rows new table as new_rows for each statement execute function app_private.catalog_dish_search_terms_sync();
create trigger catalog_dish_search_terms_del after delete on public.catalog_raw_dish_cards
  referencing old table as old_rows for each statement execute function app_private.catalog_dish_search_terms_sync();

-- Fill it from every stored release (the triggers keep it current from here on).
insert into public.catalog_dish_search_terms (release_id, id, venue_id, name, food_type)
select c.release_id, c.id, c.venue_id, c.name, c.food_type
from public.catalog_raw_dish_cards c
on conflict (release_id, id) do update
  set venue_id = excluded.venue_id, name = excluded.name, food_type = excluded.food_type;

create index if not exists catalog_dish_search_terms_name_trgm_idx
  on public.catalog_dish_search_terms using gin (name gin_trgm_ops);
create index if not exists catalog_dish_search_terms_food_type_trgm_idx
  on public.catalog_dish_search_terms using gin (food_type gin_trgm_ops);
analyze public.catalog_dish_search_terms;

-- Stall search reads the slim table in its dish word step.
do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_venues_page'::regproc);
  v_old text := E'    select dc.venue_id, array[max(t.s[1]), max(t.s[2]), max(t.s[3]), max(t.s[4])] as scores\n    from public.catalog_raw_dish_cards dc\n    cross join lateral (\n      select app_private.catalog_dish_term_scores(';
  v_new text := E'    select dc.venue_id, array[max(t.s[1]), max(t.s[2]), max(t.s[3]), max(t.s[4])] as scores\n    from public.catalog_dish_search_terms dc -- slim copy of the dish cards (round 6)\n    cross join lateral (\n      select app_private.catalog_dish_term_scores(';
begin
  if strpos(v_def, 'from public.catalog_dish_search_terms dc') > 0 then
    raise notice 'stall search already reads catalog_dish_search_terms';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'catalog_raw_venues_page is not the expected version; round 6 not applied';
  end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;
notify pgrst, 'reload schema';
