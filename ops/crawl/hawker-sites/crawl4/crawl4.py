#!/usr/bin/env python3
"""One crawl worker. Usage: python3 crawl4.py <worker number> <number of workers>
Reads the chain websites in chains.tsv first, then the sites in leftover.txt and the ones find_sites.py adds to found_sites.tsv, takes its share,
and reads each site's home page and up to 7 menu pages with your Firecrawl (http://localhost:3002).
Polite: one page at a time, 5 seconds between pages, and it stops at any site that shows a human check
or refuses. When it runs out of sites it waits for new ones until the website search has finished."""
import hashlib, json, os, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone, timedelta
API = os.environ.get("FIRECRAWL_URL", "http://localhost:3002")
WAIT, MAX_PAGES = 5, 8
MENU = re.compile(r"(menu|food|drink|beverage|product|order|price|our-?dishes|dishes|signature|catalog|shop|collection)", re.I)
SKIP = re.compile(r"\.(pdf|jpg|jpeg|png|gif|webp|svg|zip|mp4)(\?|$)|(career|job|privacy|terms|login|account|cart|checkout|franchis|investor|news|blog|press|faq|contact|sign-?in|register|mailto:|tel:|javascript:)", re.I)
MENUIMG = re.compile(r"!\[([^\]]*)\]\((https?://[^)\s]+)\)")
SGT = timezone(timedelta(hours=8))

def post(path, body, timeout=150):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())

def is_check(text):
    return bool(re.search(r"(verify you are human|are you a robot|captcha|attention required|just a moment)", text[:4000], re.I))

def hosts():
    out = []
    if os.path.exists("chains.tsv"):
        out += [l.split("\t")[2] for l in open("chains.tsv", encoding="utf-8") if l.count("\t") >= 7 and l.split("\t")[2]]
    if os.path.exists("leftover.txt"):
        out += [l.strip() for l in open("leftover.txt", encoding="utf-8") if l.strip()]
    if os.path.exists("found_sites.tsv"):
        out += [l.split("\t")[1] for l in open("found_sites.tsv", encoding="utf-8") if l.count("\t") >= 3]
    return list(dict.fromkeys(out))

def crawl_site(host, pages_path, log, done_urls):
    root = "https://" + host + "/"
    try:
        m = post("/v2/map", {"url": root, "limit": 500, "includeSubdomains": False})
        mapped = [l["url"] if isinstance(l, dict) else l for l in (m.get("links") or m.get("data", {}).get("links") or [])]
    except Exception:
        mapped = []
    menu_pages = [u.split("#")[0] for u in mapped if host in urllib.parse.urlparse(u).netloc and MENU.search(urllib.parse.urlparse(u).path) and not SKIP.search(u)]
    queue = list(dict.fromkeys([root] + sorted(menu_pages, key=lambda u: (0 if "menu" in u.lower() else 1, len(u)))))[:MAX_PAGES]
    kept = 0
    for u in queue:
        if u in done_urls: continue
        try:
            res = post("/v2/scrape", {"url": u, "formats": ["markdown"], "onlyMainContent": False, "waitFor": 3000, "timeout": 90000})
            d = res.get("data", res); meta = d.get("metadata") or {}; md = d.get("markdown") or ""
        except Exception as e:
            log.write(f"{host},{u},error,\"{str(e)[:150]}\"\n"); log.flush(); time.sleep(WAIT); continue
        if is_check(md) or meta.get("statusCode") in (401, 403, 429):
            log.write(f"{host},{u},blocked,human check or refused; skipped rest of site\n"); log.flush(); break
        imgs = [{"alt": a[:100], "url": src} for a, src in MENUIMG.findall(md) if re.search(r"menu", a + src, re.I)][:20]
        rec = {"host": host, "url": u, "final_url": meta.get("url", u), "status": meta.get("statusCode"),
               "title": meta.get("title"), "markdown": md[:40000], "menu_images": imgs,
               "og_image": meta.get("ogImage") or meta.get("og:image"), "favicon": meta.get("favicon"),
               "crawled_at": datetime.now(SGT).isoformat(timespec="seconds")}
        with open(pages_path, "a", encoding="utf-8") as f: f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        done_urls.add(u); kept += 1; log.write(f"{host},{u},ok,{meta.get('statusCode')},{len(md)}\n"); log.flush()
        time.sleep(WAIT)
    return kept

def main():
    me, n = int(sys.argv[1]), int(sys.argv[2])
    out = f"worker{me}"; os.makedirs(out, exist_ok=True)
    pages_path, done_path = os.path.join(out, "pages.jsonl"), os.path.join(out, "done_hosts.txt")
    log = open(os.path.join(out, "log.csv"), "a", encoding="utf-8")
    done_urls = set()
    if os.path.exists(pages_path):
        for line in open(pages_path, encoding="utf-8"):
            try: done_urls.add(json.loads(line)["url"])
            except Exception: pass
    done_hosts = set(l.strip() for l in open(done_path, encoding="utf-8")) if os.path.exists(done_path) else set()
    while True:
        mine = [h for h in hosts() if int(hashlib.md5(h.encode()).hexdigest(), 16) % n == me - 1 and h not in done_hosts]
        if not mine:
            if os.path.exists("search_done"):
                print("No sites left. This worker is finished.", flush=True); return
            time.sleep(120); continue
        for h in mine:
            kept = crawl_site(h, pages_path, log, done_urls)
            with open(done_path, "a", encoding="utf-8") as f: f.write(h + "\n")
            done_hosts.add(h); print(f"{h}: read {kept} pages", flush=True)

if __name__ == "__main__":
    main()
