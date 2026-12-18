#!/bin/sh
# Stops the crawl workers, the website search and the local search engine. start.sh carries on later.
pkill -f crawl4.py; pkill -f find_sites.py; docker stop hungry-searxng > /dev/null 2>&1; echo "stopped"
