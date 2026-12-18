#!/bin/sh
# Bundles what has been collected so far into crawl4_result.zip. You can run it any time, also while
# the crawl is still going, and send me the zip; run it again later for the rest.
set -e
cd "$(dirname "$0")"
rm -rf result && mkdir result
cat worker*/pages.jsonl > result/pages.jsonl 2>/dev/null || true
cat worker*/log.csv > result/log.csv 2>/dev/null || true
cp found_sites.tsv result/ 2>/dev/null || touch result/found_sites.tsv
rm -f crawl4_result.zip && (cd result && zip -q ../crawl4_result.zip pages.jsonl log.csv found_sites.tsv)
echo "pages: $(grep -c . result/pages.jsonl), zip ready: $PWD/crawl4_result.zip"
