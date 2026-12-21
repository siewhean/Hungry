#!/usr/bin/env bash
# Speed round 2 on the live database. Run on your Mac:
#   STEP=trial bash round2.sh   (applies everything in a transaction, then undoes it: a dry run)
#   STEP=apply bash round2.sh   (applies it for real, about 10 to 15 minutes)
#   STEP=finish bash round2.sh  (only step 4, if apply stopped there)
#   STEP=round3 bash round2.sh  (round 3: stall search uses its indexes, a few seconds)
#   STEP=round4 bash round2.sh  (round 4: dish search scores each dish once, under a minute)
#   STEP=round5 bash round2.sh  (round 5: Home feed checks fewer dishes, under a minute)
#   STEP=round6 bash round2.sh  (round 6: slim search list for stall search, a few minutes)
#   STEP=undo6 bash round2.sh   (undo round 6)
#   STEP=round7 bash round2.sh  (round 7: stall search scores each distinct dish name once)
#   STEP=round8 bash round2.sh  (round 8: stall search checks each distinct dish name once, about a minute)
#   STEP=undo8 bash round2.sh   (undo round 8)
#   STEP=round9 bash round2.sh  (round 9: old releases removed every 10 minutes, dish search checks each distinct dish name once, about a minute)
#   STEP=undo9 bash round2.sh   (undo round 9)
#   STEP=round12 bash round2.sh (round 12: search results from the first letter, a few minutes)
#   STEP=round13 bash round2.sh (round 13: dish search lists a chain's dish once, from the closest outlet, under a minute)
#   STEP=undo13 bash round2.sh  (undo round 13)
#   STEP=round14 bash round2.sh (round 14: outlets that add a place to the stall name count as one chain, under a minute)
#   STEP=undo14 bash round2.sh  (undo round 14, back to round 13)
#   STEP=dish_numbers_apply bash round2.sh (take menu numbers like "43." off dish names, then publish, a few minutes)
#   STEP=dish_numbers_undo bash round2.sh  (put the numbers back, then publish)
#   STEP=round15 bash round2.sh (round 15: dish and stall search skip the old catalog copy, a few minutes)
#   STEP=undo15 bash round2.sh  (undo round 15)
#   STEP=round11 bash round2.sh (round 11: the request counter no longer makes one caller's requests wait for each other, seconds)
#   STEP=round10 bash round2.sh (round 10: faster search suggestions and stall menu pages, round 6 slim search table retired, a few minutes)
#   STEP=undo10 bash round2.sh  (undo round 10; refills the slim search table, a few minutes)
# Optional: VM=opc@<ip> VM_KEY=<path> BRANCH=<branch>
set -euo pipefail
STEP="${STEP:-trial}"
VM="${VM:-opc@129.146.6.204}"
VM_KEY="${VM_KEY:-$HOME/.ssh/matchday-c5-staging-oracle.key}"
BRANCH="${BRANCH:-claude/speed-audit}"
RAW="https://raw.githubusercontent.com/siewhean/hungry/$BRANCH"
TMP="$(mktemp -d)"
FILES=(
  "supabase/migrations/20261216232000_speed_round2_catalog.sql"
  "supabase/migrations/20261216231000_catalog_release_retention.sql"
  "supabase/smoke/speed_round2_catalog.sql"
  "supabase/smoke/catalog_release_retention.sql"
  "ops/oci/hungry-prod/speed-20261216/trial.sql"
  "ops/oci/hungry-prod/speed-20261216/apply.sql"
  "ops/oci/hungry-prod/speed-20261216/finish.sql"
  "ops/oci/hungry-prod/speed-20261216/round3.sql"
  "supabase/migrations/20261217090000_speed_round3_stall_search.sql"
  "supabase/smoke/speed_round3_stall_search.sql"
  "ops/oci/hungry-prod/speed-20261216/round4.sql"
  "supabase/migrations/20261217091000_speed_round4_dish_search.sql"
  "supabase/smoke/speed_round4_dish_search.sql"
  "ops/oci/hungry-prod/speed-20261216/round5.sql"
  "supabase/migrations/20261217092000_speed_round5_home_feed.sql"
  "supabase/smoke/speed_round5_home_feed.sql"
  "ops/oci/hungry-prod/speed-20261216/round6.sql"
  "supabase/migrations/20261217093000_speed_round6_stall_search_terms.sql"
  "supabase/smoke/speed_round6_stall_search_terms.sql"
  "ops/oci/hungry-prod/speed-20261216/undo6.sql"
  "supabase/rollbacks/20261217093000_speed_round6_stall_search_terms.down.sql"
  "ops/oci/hungry-prod/speed-20261216/round7.sql"
  "supabase/migrations/20261217094000_speed_round7_stall_search_score_pairs.sql"
  "supabase/smoke/speed_round7_stall_search_score_pairs.sql"
  "ops/oci/hungry-prod/speed-20261216/round8.sql"
  "supabase/migrations/20261217095000_speed_round8_stall_search_names.sql"
  "supabase/smoke/speed_round8_stall_search_names.sql"
  "ops/oci/hungry-prod/speed-20261216/undo8.sql"
  "supabase/rollbacks/20261217095000_speed_round8_stall_search_names.down.sql"
  "ops/oci/hungry-prod/speed-20261216/round9.sql"
  "supabase/migrations/20261217096000_speed_round9_dish_search_names.sql"
  "supabase/smoke/speed_round9_dish_search_names.sql"
  "ops/oci/hungry-prod/speed-20261216/undo9.sql"
  "supabase/rollbacks/20261217096000_speed_round9_dish_search_names.down.sql"
  "ops/oci/hungry-prod/speed-20261216/round10.sql"
  "supabase/migrations/20261217097000_speed_round10_suggest_menu.sql"
  "supabase/smoke/speed_round10_suggest_menu.sql"
  "ops/oci/hungry-prod/speed-20261216/undo10.sql"
  "supabase/rollbacks/20261217097000_speed_round10_suggest_menu.down.sql"
  "ops/oci/hungry-prod/speed-20261216/round11.sql"
  "supabase/migrations/20261218090000_speed_round11_rate_counter_no_wait.sql"
  "supabase/smoke/speed_round11_rate_counter_no_wait.sql"
  "ops/oci/hungry-prod/speed-20261216/undo11.sql"
  "ops/oci/hungry-prod/speed-20261216/smoke11.sql"
  "ops/oci/hungry-prod/speed-20261216/round12.sql"
  "supabase/migrations/20261218100000_first_letter_search.sql"
  "supabase/smoke/first_letter_search.sql"
  "ops/oci/hungry-prod/speed-20261216/undo12.sql"
  "ops/oci/hungry-prod/speed-20261216/smoke12.sql"
  "supabase/rollbacks/20261218100000_first_letter_search.down.sql"
  "supabase/rollbacks/20261218090000_speed_round11_rate_counter_no_wait.down.sql"
  "ops/oci/hungry-prod/speed-20261216/round13.sql"
  "supabase/migrations/20261218120000_dish_search_one_per_brand.sql"
  "supabase/smoke/dish_search_one_per_brand.sql"
  "ops/oci/hungry-prod/speed-20261216/undo13.sql"
  "supabase/rollbacks/20261218120000_dish_search_one_per_brand.down.sql"
  "ops/oci/hungry-prod/speed-20261216/round14.sql"
  "supabase/migrations/20261218130000_dish_search_brand_prefix.sql"
  "supabase/smoke/dish_search_brand_prefix.sql"
  "ops/oci/hungry-prod/speed-20261216/undo14.sql"
  "supabase/rollbacks/20261218130000_dish_search_brand_prefix.down.sql"
  "ops/oci/hungry-prod/dish-numbers-20261218/dish_numbers_body.sql"
  "ops/oci/hungry-prod/dish-numbers-20261218/dish_numbers_apply.sql"
  "ops/oci/hungry-prod/dish-numbers-20261218/dish_numbers_undo.sql"
  "ops/oci/hungry-prod/speed-20261216/round15.sql"
  "ops/oci/hungry-prod/speed-20261216/undo15.sql"
  "supabase/migrations/20261218140000_dish_search_round15.sql"
  "supabase/rollbacks/20261218140000_dish_search_round15.down.sql"
  "supabase/smoke/dish_search_round15.sql"
)
for f in "${FILES[@]}"; do curl -fsSL "$RAW/$f" -o "$TMP/$(basename "$f")"; done
case "$STEP" in trial|apply|finish|round3|round4|round5|round6|undo6|round7|round8|undo8|round9|undo9|round10|undo10|round11|undo11|smoke11|round12|undo12|smoke12|round13|undo13|round14|undo14|dish_numbers_apply|dish_numbers_undo|round15|undo15) ;; *) echo "STEP must be trial, apply, finish, round3 to round12, undo6, undo8, undo9, undo10, undo11, undo12, undo13, undo14, round13, round14, dish_numbers_apply, dish_numbers_undo, round15, undo15, smoke11 or smoke12" >&2; exit 1 ;; esac
ssh -i "$VM_KEY" -o BatchMode=yes "$VM" "rm -rf /tmp/speed-round2 && mkdir -p /tmp/speed-round2"
scp -q -i "$VM_KEY" "$TMP"/*.sql "$VM:/tmp/speed-round2/"
ssh -i "$VM_KEY" -o BatchMode=yes "$VM" "
  set -e
  busy=\$(docker exec hungry-prod-db psql -U postgres -d postgres -XAtc \"select count(*) from public.catalog_releases where status = 'building'\")
  if [ \"\$busy\" != 0 ]; then echo 'A publish is running right now. Wait for it to finish, then run this again.'; exit 1; fi
  docker exec hungry-prod-db rm -rf /tmp/speed-round2
  docker cp /tmp/speed-round2 hungry-prod-db:/tmp/speed-round2
  docker exec -w /tmp/speed-round2 hungry-prod-db psql -U postgres -d postgres -X -f $STEP.sql
"
rm -rf "$TMP"
