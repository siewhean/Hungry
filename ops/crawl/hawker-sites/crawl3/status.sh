#!/bin/sh
cd "$(dirname "$0")"
for i in 1 2 3 4; do
  n=$(cat "part$i/run.log" 2>/dev/null | grep -c ': read ')
  t=$(cat "part$i/sites.txt" 2>/dev/null | grep -c .)
  echo "group $i: $n of $t sites done"
done
echo "running crawl processes: $(pgrep -f crawl_hawker.py | wc -l | tr -d ' ')"
