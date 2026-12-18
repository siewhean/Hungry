#!/bin/sh
# Run on the server. Read only: writes /tmp/crawl4_brands.tsv and /tmp/crawl4_chains.tsv and changes
# nothing the app reads.
set -eu
cd "$(dirname "$0")"
DB="sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1"
$DB < nosite.sql > /tmp/crawl4_brands.tsv
$DB < chains.sql > /tmp/crawl4_chains.tsv
echo "brands with no website to look up: $(grep -c . /tmp/crawl4_brands.tsv), covering $(awk -F'\t' '{s+=$4} END {print s+0}' /tmp/crawl4_brands.tsv) stalls"
echo "chains missing logos or dish photos: $(grep -c . /tmp/crawl4_chains.tsv), of which with a website: $(awk -F'\t' '$3 != ""' /tmp/crawl4_chains.tsv | grep -c .)"
echo "== biggest of those chains (name, website, outlets, without logo, dishes, without photo)"
head -25 /tmp/crawl4_chains.tsv | cut -f2-7
