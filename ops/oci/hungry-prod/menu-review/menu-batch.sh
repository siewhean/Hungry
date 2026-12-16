#!/bin/sh
# Read a folder of menu photos and load their lines for approval.
#   sh menu-batch.sh <folder> [batch name]
# Name each photo "<stall name> <postal code>.jpg" (for example "Kung Fu Western 640815.jpg"),
# or use the stall's id ("ven-....jpg"). Then review with menu-review.sh.
set -eu
DIR=${1:?Use: sh menu-batch.sh <folder> [batch name]}
BATCH=${2:-$(basename "$DIR")}
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$(mktemp -d)
: > "$OUT/batch_lines.tsv"; : > "$OUT/batch_files.tsv"
sudo docker cp "$HERE/batch_read.py" hungry-prod-ocr:/tmp/batch_read.py
n=0; total=$(find "$DIR" -maxdepth 1 -type f | wc -l)
find "$DIR" -maxdepth 1 -type f | sort | while IFS= read -r f; do
  base=$(basename "$f"); n=$((n + 1))
  case "$(printf '%s' "$base" | tr 'A-Z' 'a-z')" in
    *.jpg|*.jpeg) t=image/jpeg ;; *.png) t=image/png ;; *.webp) t=image/webp ;; *.heic) t=image/heic ;;
    *) echo "skipped (not a photo): $base"; continue ;;
  esac
  printf '%s\t%s\t%s\n' "$(printf '%s' "$base" | tr '\t' ' ')" "$(wc -c < "$f" | tr -d ' ')" "$t" >> "$OUT/batch_files.tsv"
  if sudo docker exec -i hungry-prod-ocr python3 /tmp/batch_read.py "$base" < "$f" >> "$OUT/batch_lines.tsv" 2>/dev/null; then
    echo "read $n of $total: $base"
  else
    echo "could not read $n of $total: $base"
  fi
done
sudo docker exec hungry-prod-db mkdir -p /tmp/menubatch
sudo docker cp "$OUT/batch_lines.tsv" hungry-prod-db:/tmp/menubatch/batch_lines.tsv
sudo docker cp "$OUT/batch_files.tsv" hungry-prod-db:/tmp/menubatch/batch_files.tsv
sudo docker cp "$HERE/batch_import.sql" hungry-prod-db:/tmp/menubatch/batch_import.sql
sudo docker exec hungry-prod-db psql -U postgres -X -q -v batch="$BATCH" -f /tmp/menubatch/batch_import.sql
rm -rf "$OUT"
echo "Loaded batch \"$BATCH\". See it with: sh $HERE/menu-review.sh batch \"$BATCH\""
