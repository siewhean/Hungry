#!/bin/sh
cd "$(dirname "$0")"
done=0
for i in 1 2 3 4; do
  n=$(grep -c ': read ' "part$i/run.log" 2>/dev/null || echo 0); t=$(grep -c . "part$i/sites.txt" 2>/dev/null || echo 0)
  echo "group $i: $n of $t sites done"; done=$((done + n))
done
echo "running crawl processes: $(pgrep -f crawl_hawker.py | wc -l | tr -d ' ')"
