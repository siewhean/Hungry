#!/bin/sh
# Installs the menu photo approval step on the server, then adds the 24 Kung Fu Western dishes
# from the second upload. Run from the unpacked kit folder.
set -eu
KIT=$(pwd); APP=/opt/hungry-prod
sudo mkdir -p "$APP/menu-review"
sudo cp "$KIT/menu_review.sql" "$KIT/menu-review.sh" "$KIT/undo_approve.sql" "$APP/menu-review/"
sudo docker cp "$KIT/menu_review.sql" hungry-prod-db:/tmp/menu_review.sql
sudo docker exec hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 -f /tmp/menu_review.sql
echo "approval step installed"
sh "$APP/menu-review/menu-review.sh" 1c94a1fe-ee86-45a8-bb74-6055b659a0d7 approve \
  'rename=Grilled White Fish ds:Grilled White Fish' \
  'rename=Flame-Grilled Chicken Chop|6.00:Flame-Grilled Chicken Chop (Value Meal)' \
  'rename=Chicken Cutlet|6.00:Chicken Cutlet (Value Meal)' \
  'rename=Grilled White Fish|6.00:Grilled White Fish (Value Meal)'
