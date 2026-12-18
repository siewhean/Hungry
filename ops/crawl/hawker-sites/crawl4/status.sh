#!/bin/sh
cd "$(dirname "$0")"
b=$(grep -c . lookup.tsv 2>/dev/null || echo 0); s=$(cat searched.txt 2>/dev/null | grep -c . ); f=$(cut -f2 found_sites.tsv 2>/dev/null | sort -u | grep -c .)
echo "brands looked up: $s of $b, own websites found: $f"
[ -f search_done ] && echo "website search finished"
l=$( (cut -f3 chains.tsv 2>/dev/null; cat leftover.txt 2>/dev/null) | grep -c .)
d=$(cat worker*/done_hosts.txt 2>/dev/null | sort -u | grep -c .)
p=$(cat worker*/pages.jsonl 2>/dev/null | grep -c .)
echo "sites read: $d of $((l + f)) so far, pages kept: $p"
echo "running: search $(pgrep -f find_sites.py | wc -l | tr -d ' '), crawl workers $(pgrep -f crawl4.py | wc -l | tr -d ' ')"
