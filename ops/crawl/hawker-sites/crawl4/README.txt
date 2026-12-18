crawl4: finds and reads official stall and chain websites for menus, prices, descriptions, dish photos
and logos. Runs on your Mac with your own Firecrawl (localhost:3002) and a local SearXNG search in
Docker (localhost:8899). Never uses delivery apps, social networks, review or blog sites.
  sh start.sh    start or carry on (WORKERS=8 sh start.sh for more workers)
  sh status.sh   progress
  sh finish.sh   bundle what is collected so far into crawl4_result.zip (any time)
  sh stop.sh     stop everything; start.sh carries on later
