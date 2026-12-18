#!/bin/sh
# Run on your Mac, inside the folder this kit was unpacked into. Needs your Firecrawl running on
# http://localhost:3002 and crawl_sites.txt in this folder. Reads the sites in 4 groups side by side;
# each group still reads one page at a time with 5 seconds between pages. Safe to run again: it
# carries on where it stopped.
set -e
cd "$(dirname "$0")"
[ -f crawl_sites.txt ] || { echo "crawl_sites.txt is missing"; exit 1; }
curl -s -o /dev/null http://localhost:3002/ || { echo "Firecrawl is not running on localhost:3002"; exit 1; }
total=$(grep -c . crawl_sites.txt)
per=$(( (total + 3) / 4 ))
for i in 1 2 3 4; do
  mkdir -p "part$i"
  start=$(( (i - 1) * per + 1 )); end=$(( i * per ))
  sed -n "${start},${end}p" crawl_sites.txt > "part$i/sites.txt"
  ( cd "part$i" && OUT_DIR=out nohup python3 ../crawl_hawker.py sites.txt > run.log 2>&1 & )
done
echo "Started 4 groups for $total sites. Check progress any time with: sh status.sh"
