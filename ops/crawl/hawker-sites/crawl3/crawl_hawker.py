#!/usr/bin/env python3
"""Read menus from small stalls' own websites with your free self-hosted Firecrawl.
Usage: python3 crawl_hawker.py sites_hawker.txt
For each site it reads the home page and up to 7 pages that look like menus, and keeps each page's
text (as markdown) and any picture whose address or label says menu. Polite: one page at a time,
5 seconds between pages, and it stops at any site that shows a human check or refuses."""
import json, os, re, sys, time, urllib.parse, urllib.request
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

def main():
    sites = sys.argv[1] if len(sys.argv) > 1 else "sites_hawker.txt"
    out_dir = os.environ.get("OUT_DIR") or "hungry_hawker_sites_" + datetime.now(SGT).strftime("%Y%m%d")
    os.makedirs(out_dir, exist_ok=True)
    pages_path, log_path = os.path.join(out_dir, "pages.jsonl"), os.path.join(out_dir, "log.csv")
    done = set()
    if os.path.exists(pages_path):
        for line in open(pages_path, encoding="utf-8"):
            try: done.add(json.loads(line)["url"])
            except Exception: pass
    log = open(log_path, "a", encoding="utf-8")
    for host in [l.strip() for l in open(sites, encoding="utf-8") if l.strip() and not l.startswith("#")]:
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
            if u in done: continue
            try:
                res = post("/v2/scrape", {"url": u, "formats": ["markdown"], "onlyMainContent": False, "waitFor": 3000, "timeout": 90000})
                d = res.get("data", res); meta = d.get("metadata") or {}; md = d.get("markdown") or ""
            except Exception as e:
                log.write(f"{host},{u},error,\"{str(e)[:150]}\"\n"); log.flush(); time.sleep(WAIT); continue
            if is_check(md) or meta.get("statusCode") in (401, 403, 429):
                log.write(f"{host},{u},blocked,human check or refused; skipped rest of site\n"); log.flush()
                print(f"  {host}: site refused or showed a human check, skipping the rest of it", flush=True); break
            imgs = [{"alt": a[:100], "url": src} for a, src in MENUIMG.findall(md) if re.search(r"menu", a + src, re.I)][:20]
            rec = {"host": host, "url": u, "final_url": meta.get("url", u), "status": meta.get("statusCode"),
                   "title": meta.get("title"), "markdown": md[:40000], "menu_images": imgs,
                   "crawled_at": datetime.now(SGT).isoformat(timespec="seconds")}
            with open(pages_path, "a", encoding="utf-8") as f: f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            done.add(u); kept += 1; log.write(f"{host},{u},ok,{meta.get('statusCode')},{len(md)}\n"); log.flush()
            time.sleep(WAIT)
        print(f"{host}: read {kept} pages", flush=True)
    print("Done. Zip this folder and attach it in the task:", os.path.abspath(out_dir))

if __name__ == "__main__":
    main()
