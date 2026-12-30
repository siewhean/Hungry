#!/bin/sh
# Review menu photo uploads and add their lines to the stall's menu.
#   sh menu-review.sh                       uploads with lines waiting
#   sh menu-review.sh <upload id>           the numbered lines of one upload
#   sh menu-review.sh <upload id> approve [skip=3,5] [rename=16:New name]...
#                                           add the lines to the menu, then republish the app's data
#   sh menu-review.sh stalls <postal code>  stall names at a place, to name photos by
#   sh menu-review.sh batch <name>          every waiting line of a folder loaded by menu-batch.sh
#   sh menu-review.sh approve-batch <name>  add all waiting lines of that folder, then republish
set -eu
json_str() { printf '"%s"' "$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"; }
PSQL=${MENU_REVIEW_PSQL:-"sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1"}
if [ $# -eq 0 ]; then
  $PSQL -c "select s.id as upload, v.name as stall, to_char(s.submitted_at at time zone 'Asia/Singapore','DD Mon HH24:MI') as sent, count(d.*) filter (where d.review_status in ('pending','accepted','edited')) as waiting from menu_photo_submissions s join venues v on v.id = s.venue_id left join dishes_draft d on d.source_photo_id = s.id group by 1,2,s.submitted_at having count(d.*) filter (where d.review_status in ('pending','accepted','edited')) > 0 order by s.submitted_at desc limit 20;"
  exit 0
fi
if [ "$1" = "stalls" ]; then
  [ $# -eq 2 ] || { echo "Use: sh menu-review.sh stalls <postal code>"; exit 1; }
  $PSQL -v pc="$2" <<'SQL'
select v.name || ' ' || :'pc' || '.jpg' as photo_name, v.unit_number as unit,
       case when exists (select 1 from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0)
            then 'has a menu' else 'no menu yet' end as menu
from venues v
where coalesce(v.postal_code, substring(v.address from '[0-9]{6}')) = :'pc'
order by 3 desc, v.name;
SQL
  exit 0
fi
if [ "$1" = "batch" ] || [ "$1" = "approve-batch" ]; then
  [ $# -eq 2 ] || { echo "Use: sh menu-review.sh $1 <batch name>"; exit 1; }
  if [ "$1" = "batch" ]; then
    $PSQL -v b="$2" <<'SQL'
select v.name as stall, s.id as upload, l.line, l.name, l.price
from menu_photo_submissions s join venues v on v.id = s.venue_id
cross join lateral app_private.menu_photo_lines(s.id) l
where s.storage_bucket = 'menu-batch' and s.storage_path like :'b' || '/%'
  and l.review_status in ('pending', 'accepted', 'edited')
order by v.name, s.id, l.line;
SQL
    exit 0
  fi
  $PSQL -v b="$2" <<'SQL'
begin;
select v.name as stall, count(*) filter (where a.outcome = 'added') as added,
       count(*) filter (where a.outcome <> 'added') as left_out
from menu_photo_submissions s join venues v on v.id = s.venue_id
cross join lateral app_private.approve_menu_photo(s.id) a
where s.storage_bucket = 'menu-batch' and s.storage_path like :'b' || '/%'
  and exists (select 1 from dishes_draft d where d.source_photo_id = s.id and d.review_status in ('pending','accepted','edited'))
group by v.name order by v.name;
commit;
SQL
  $PSQL -c "select public.catalog_raw_publish_release(null, null) as new_release;"
  exit 0
fi
UPLOAD=$1
if [ $# -eq 1 ]; then
  $PSQL -v up="$UPLOAD" <<'SQL'
select line, name, price, review_status from app_private.menu_photo_lines(:'up'::uuid);
SQL
  exit 0
fi
[ "$2" = "approve" ] || { echo "Use: sh menu-review.sh <upload id> approve [skip=3,5] [rename=16:New name]"; exit 1; }
shift 2
SKIP=""; RENAMES="{}"
for arg in "$@"; do
  case "$arg" in
    skip=*) SKIP=${arg#skip=} ;;
    rename=*) r=${arg#rename=}; n=$(json_str "${r%%:*}"); t=$(json_str "${r#*:}")
      if [ "$RENAMES" = "{}" ]; then RENAMES="{$n:$t}"; else RENAMES="${RENAMES%\}},$n:$t}"; fi ;;
    *) echo "Not understood: $arg"; exit 1 ;;
  esac
done
$PSQL -v up="$UPLOAD" -v skip="{$SKIP}" -v ren="$RENAMES" <<'SQL'
begin;
select line, name, price, outcome from app_private.approve_menu_photo(:'up'::uuid, :'skip'::int[], :'ren'::jsonb);
commit;
SQL
$PSQL -c "select public.catalog_raw_publish_release(null, null) as new_release;"
