-- Hides dishes listed twice at the same stall (same name once symbols, spaces and case are
-- ignored, and the same price), e.g. "Veggie Delite" and "Veggie Delite™" at each Subway.
-- One copy stays: the one with the most reviews, then a photo, then the ™/® name, then a name not in capitals, then the oldest.
-- The others get archived_at and menu_approved_for_display = false, which every Home, stall,
-- dish and catalogue read already treats as removed. Old values are kept for the undo script.
set statement_timeout = 0;
create temp table dedupe_ranked on commit drop as
select d.id, d.venue_id, d.name, d.price,
       regexp_replace(lower(d.name), '[^[:alnum:]]+', '', 'g') as name_key,
       row_number() over (
         partition by d.venue_id, regexp_replace(lower(d.name), '[^[:alnum:]]+', '', 'g'), d.price
         order by coalesce(d.review_count, 0) desc,
                  (d.image_url is not null and d.image_url <> '') desc,
                  (d.name ~ '[™®]') desc,
                  (d.name <> upper(d.name)) desc,
                  d.created_at nulls last, d.id
       ) as rank_in_group,
       count(*) over (
         partition by d.venue_id, regexp_replace(lower(d.name), '[^[:alnum:]]+', '', 'g'), d.price
       ) as group_size
from public.dishes d
where d.archived_at is null
  and regexp_replace(lower(d.name), '[^[:alnum:]]+', '', 'g') <> '';

create table if not exists app_private.dish_dedupe_backup_20261216 (
  dish_id text primary key,
  archived_at timestamptz,
  menu_approved_for_display boolean,
  saved_at timestamptz default now()
);
insert into app_private.dish_dedupe_backup_20261216 (dish_id, archived_at, menu_approved_for_display)
select d.id::text, d.archived_at, d.menu_approved_for_display
from public.dishes d join dedupe_ranked r on r.id = d.id
where r.group_size > 1 and r.rank_in_group > 1
on conflict (dish_id) do nothing;

\echo '== Copies that will be hidden, and stalls affected'
select count(*) as dishes_hidden, count(distinct venue_id) as stalls
from dedupe_ranked where group_size > 1 and rank_in_group > 1;
\echo '== Examples (kept name | hidden name | stall)'
select k.name as kept, h.name as hidden, v.name as stall
from dedupe_ranked h
join dedupe_ranked k on k.venue_id = h.venue_id and k.name_key = h.name_key and k.price is not distinct from h.price and k.rank_in_group = 1
join public.venues v on v.id = h.venue_id
where h.group_size > 1 and h.rank_in_group > 1
order by random() limit 25;

update public.dishes d
set archived_at = now(), menu_approved_for_display = false
from dedupe_ranked r
where r.id = d.id and r.group_size > 1 and r.rank_in_group > 1;
