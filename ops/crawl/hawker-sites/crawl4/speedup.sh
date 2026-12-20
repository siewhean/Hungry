#!/bin/sh
# Speeds up the website search, which is what the crawl workers wait on. Restarts the local SearXNG with
# a 3 second limit per search engine and runs SEARCHERS searches side by side (3 unless you set it),
# each with WAIT seconds between its own lookups (3 unless you set it), on the fast engines only.
# It carries on from the brands already looked up. The crawl workers keep running.
set -e
cd "$(dirname "$0")"
SEARCHERS=${SEARCHERS:-3}; WAIT=${WAIT:-3}; ENGINES=${ENGINES:-bing,duckduckgo,brave,mojeek,qwant}
pkill -f find_sites.py || true
rm -f search_done search_done_*
docker restart hungry-searxng > /dev/null && sleep 15
curl -s -o /dev/null "http://localhost:8899/search?q=test&format=json" || { echo "SearXNG is not answering yet; wait a minute and run speedup.sh again"; exit 1; }
i=1
while [ "$i" -le "$SEARCHERS" ]; do
  WAIT=$WAIT ENGINES=$ENGINES nohup python3 find_sites.py lookup.tsv "$i" "$SEARCHERS" > "find_sites$i.log" 2>&1 &
  i=$((i + 1))
done
echo "Started $SEARCHERS searches side by side. Check progress with: sh status.sh"
