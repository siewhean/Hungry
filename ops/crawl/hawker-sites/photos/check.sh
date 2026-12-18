#!/bin/sh
# Checks that each website photo link loads as a picture. Keeps only those in ok.tsv.
D=/tmp/sitephoto
: > "$D/ok.tsv"
while IFS="$(printf '\t')" read -r host name price url page; do
  r=$(curl -s -L -o /dev/null -r 0-2047 --max-time 15 -A 'Mozilla/5.0' -w '%{http_code} %{content_type}' "$url")
  case "$r" in
    200\ image/*|206\ image/*) printf '%s\t%s\t%s\t%s\t%s\n' "$host" "$name" "$price" "$url" "$page" >> "$D/ok.tsv" ;;
  esac
done < "$D/photos.tsv"
echo "photo links checked: $(wc -l < "$D/photos.tsv"), loading fine: $(wc -l < "$D/ok.tsv")"
