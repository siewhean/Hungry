#!/usr/bin/env python3
"""Looks up each brand's own website with the local SearXNG search (http://localhost:8899).
Keeps a result only when the website's name matches the brand, and never a delivery app, social
network, review or food blog site. Polite: one search every 8 seconds; when the search engines stop
answering it waits 15 minutes instead of pushing. Safe to stop and start again: it skips brands it
already looked up. Writes found_sites.tsv (brand, host, url, stall ids) and searched.txt."""
import hashlib, json, os, re, sys, time, urllib.parse, urllib.request
SX = os.environ.get("SEARXNG_URL", "http://localhost:8899")
WAIT = float(os.environ.get("WAIT", "8"))
ENGINES = os.environ.get("ENGINES", "")
BLOCK = re.compile(r"(grab\.com|foodpanda|deliveroo|facebook\.|fb\.com|instagram\.|tiktok\.|twitter\.|x\.com|threads\.net|linkedin\.|youtube\.|linktr\.ee|"
                   r"burpple|tripadvisor|google\.|yelp\.|hungrygowhere|sethlui|eatbook|danielfooddiary|misstamchiak|ladyironchef|wanderlog|"
                   r"restaurantguru|zomato|foursquare|quandoo|chope|eatigo|opentable|lemon8|reddit|wikipedia|carousell|shopee|lazada|"
                   r"menuprice|sgmenu|menu\.sg|sgfoodonfoot|thesmartlocal|timeout\.|michelin|gov\.sg|sgpbusiness|recordowl|opengovsg|"
                   r"companies|bizfile|yellowpages|streetdirectory|mapcarta|waze|apple\.com|ubereats|oddle\.me|wix\.com|blogspot|wordpress\.com)", re.I)
SUFFIX = re.compile(r"\.(com\.sg|com|sg|net|co|biz|org|com\.my|com\.cn|restaurant|website|app|coffee|cafe|kitchen|online|shop|store|asia|me|io)$")

def token(host):
    return SUFFIX.sub("", host).split(".")[-1].replace("-", "")

def fits(ckey, host):
    t = token(host)
    return len(t) >= 4 and (t[:5] in ckey or t.replace("and", "")[:5] in ckey)

def search(q):
    args = {"q": q, "format": "json", "language": "en", "safesearch": 0}
    if ENGINES: args["engines"] = ENGINES
    url = SX + "/search?" + urllib.parse.urlencode(args)
    with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=60) as r:
        return json.loads(r.read().decode())

def main():
    brands = sys.argv[1] if len(sys.argv) > 1 else "brands.tsv"
    me, n = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (1, 1)
    done = set(l.strip() for l in open("searched.txt", encoding="utf-8")) if os.path.exists("searched.txt") else set()
    found = open("found_sites.tsv", "a", encoding="utf-8"); log = open("searched.txt", "a", encoding="utf-8")
    seen_hosts = set(l.split("\t")[1] for l in open("found_sites.tsv", encoding="utf-8") if "\t" in l)
    quiet = 0
    for line in open(brands, encoding="utf-8"):
        p = line.rstrip("\n").split("\t")
        if len(p) < 5 or p[0] in done: continue
        ckey, name, ids = p[0], p[1], p[4]
        if n > 1 and int(hashlib.md5(ckey.encode()).hexdigest(), 16) % n != me - 1: continue
        try:
            res = search(f'"{name}" Singapore')
        except Exception as e:
            print("search not answering, waiting 2 minutes:", str(e)[:80], flush=True); time.sleep(120); continue
        hits = res.get("results") or []
        if not hits and res.get("unresponsive_engines"):
            quiet += 1
            if quiet >= 5:
                print("search engines are not answering; waiting 15 minutes", flush=True); time.sleep(900); quiet = 0
            time.sleep(WAIT); continue
        quiet = 0
        pick = None
        for h in hits[:10]:
            u = h.get("url") or ""
            host = re.sub(r"^www\.", "", urllib.parse.urlparse(u).netloc.lower())
            if not host or BLOCK.search(host) or not fits(ckey, host): continue
            pick = (host, u); break
        if pick:
            found.write(f"{ckey}\t{pick[0]}\t{pick[1]}\t{ids}\n"); found.flush()
            if pick[0] not in seen_hosts:
                seen_hosts.add(pick[0]); print(f"{name}: {pick[0]}", flush=True)
        log.write(ckey + "\n"); log.flush(); done.add(ckey)
        time.sleep(WAIT)
    open(f"search_done_{me}_of_{n}", "w").write("done\n")
    if n == 1 or all(os.path.exists(f"search_done_{i}_of_{n}") for i in range(1, n + 1)):
        open("search_done", "w").write("done\n")
    print("Finished looking up every brand.", flush=True)

if __name__ == "__main__":
    main()
