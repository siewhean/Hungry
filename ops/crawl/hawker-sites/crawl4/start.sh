#!/bin/sh
# Run on your Mac in the folder this kit was unpacked into, with brands.tsv beside it and your Firecrawl
# running on http://localhost:3002. Starts a local SearXNG search in Docker to find brands' own websites,
# and WORKERS crawl workers (6 unless you set WORKERS) that read the sites as they are found, plus the
# sites crawl3 did not reach. Safe to run again: everything carries on where it stopped.
set -e
cd "$(dirname "$0")"
WORKERS=${WORKERS:-6}
[ -f brands.tsv ] || { echo "brands.tsv is missing"; exit 1; }
[ -f chains.tsv ] || touch chains.tsv
# chains with no website of their own are looked up first, then the other brands
awk -F'\t' '$3 == "" {print $1"\t"$2"\t\t"$4"\t"$8}' chains.tsv | cat - brands.tsv > lookup.tsv
curl -s -o /dev/null http://localhost:3002/ || { echo "Firecrawl is not running on localhost:3002"; exit 1; }
# sites from crawl3 that were never reached
C3="$HOME/hungry-crawl3/crawl3"
if [ -f "$C3/crawl_sites.txt" ] && [ ! -f leftover.txt ]; then
  if pgrep -f crawl_hawker.py > /dev/null; then pkill -f crawl_hawker.py; echo "Stopped crawl3; crawl4 carries on with its unread sites."; sleep 2; fi
  cat "$C3"/part*/out/log.csv 2>/dev/null | cut -d, -f1 | sort -u > /tmp/c3_done.txt || true
  grep -vxF -f /tmp/c3_done.txt "$C3/crawl_sites.txt" > leftover.txt || true
fi
[ -f leftover.txt ] || touch leftover.txt
echo "crawl3 sites still to read: $(grep -c . leftover.txt || true)"
# local search engine
if ! docker ps --format '{{.Names}}' | grep -qx hungry-searxng; then
  docker rm -f hungry-searxng > /dev/null 2>&1 || true
  docker run -d --name hungry-searxng --restart unless-stopped -p 127.0.0.1:8899:8080 -v "$PWD/searxng:/etc/searxng" searxng/searxng > /dev/null
  echo "Starting SearXNG..."; sleep 15
fi
curl -s -o /dev/null "http://localhost:8899/search?q=test&format=json" || { echo "SearXNG is not answering on localhost:8899 yet; wait a minute and run start.sh again"; exit 1; }
pgrep -f find_sites.py > /dev/null || { SEARCHERS=${SEARCHERS:-3}; i=1; while [ "$i" -le "$SEARCHERS" ]; do WAIT=${WAIT:-3} ENGINES=${ENGINES:-bing,duckduckgo,brave,mojeek,qwant} nohup python3 find_sites.py lookup.tsv "$i" "$SEARCHERS" > "find_sites$i.log" 2>&1 & i=$((i + 1)); done; }
i=1
while [ "$i" -le "$WORKERS" ]; do
  pgrep -f "crawl4.py $i $WORKERS" > /dev/null || nohup python3 crawl4.py "$i" "$WORKERS" > "worker$i.log" 2>&1 &
  i=$((i + 1))
done
echo "Started the website search and $WORKERS crawl workers. Check progress any time with: sh status.sh"
