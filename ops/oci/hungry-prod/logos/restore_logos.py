#!/usr/bin/env python3
"""Put back the stall logo files that never came across to this server.

The database already links to https://api.usehungry.com/storage/v1/object/public/brand-logos/<file>, but
the bucket on this server is missing those files. logo_list.txt gives, for each file, where the logo was
first taken from (bf:<domain> means Brandfetch). This downloads each one again from that source and
stores it under the same file name, so the existing links start working. Delivery-app, Facebook and
Instagram sources are not in the list. Nothing in the database changes. Run on the VM: python3 restore_logos.py
"""
import collections, concurrent.futures, subprocess, sys, urllib.parse, urllib.request

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
BASE = "http://127.0.0.1:54322"
MAX = 2 * 1024 * 1024
BF = "https://cdn.brandfetch.io/domain/{}/w/2048/h/2048/theme/light/fallback/404/type/icon?c=1idgLfQ4_gjZ38xtbpo"

def key():
    out = subprocess.run(["sudo", "grep", "-h", "^SERVICE_ROLE_KEY=", "/opt/hungry-prod/.env"], capture_output=True, text=True).stdout.strip()
    k = out.split("=", 1)[-1].strip("'\"") if out else ""
    if not k:
        sys.exit("no SERVICE_ROLE_KEY in /opt/hungry-prod/.env")
    return k

def sniff(d):
    if d.startswith(b"\x89PNG\r\n\x1a\n"): return "image/png"
    if d.startswith(b"\xff\xd8\xff"): return "image/jpeg"
    if d[:4] == b"RIFF" and d[8:12] == b"WEBP": return "image/webp"
    if d[:6] in (b"GIF87a", b"GIF89a"): return "image/gif"
    return None

def fetch(url):
    headers = {"User-Agent": UA, "Accept": "image/avif,image/webp,image/png,image/*;q=0.8"}
    if "brandfetch" in url:
        headers["Referer"] = "https://usehungry.com/"
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=25) as r:
        return r.read(MAX + 1)

def one(item, k):
    name, src = item
    url = BF.format(src[3:]) if src.startswith("bf:") else src
    host = "brandfetch" if src.startswith("bf:") else urllib.parse.urlparse(url).netloc
    try:
        data = fetch(url)
    except Exception as e:
        return host, "download failed", name
    mime = sniff(data)
    if not mime or len(data) > MAX:
        return host, "not an image", name
    req = urllib.request.Request(f"{BASE}/storage/v1/object/brand-logos/{name}", data=data, method="POST",
        headers={"Authorization": f"Bearer {k}", "apikey": k, "Content-Type": mime, "x-upsert": "true",
                 "Cache-Control": "max-age=86400"})
    try:
        urllib.request.urlopen(req, timeout=30).read()
    except Exception as e:
        return host, "upload failed", name
    return host, "ok", name

def main():
    k = key()
    items = [l.split(" ", 1) for l in open("logo_list.txt").read().splitlines() if " " in l]
    tally = collections.Counter(); byhost = collections.Counter(); failed = []
    with concurrent.futures.ThreadPoolExecutor(6) as ex:
        for i, (host, status, name) in enumerate(ex.map(lambda it: one(it, k), items), 1):
            tally[status] += 1
            if status != "ok":
                byhost[(host, status)] += 1; failed.append(name)
            if i % 100 == 0:
                print(f"{i} of {len(items)} done", flush=True)
    open("failed.txt", "w").write("\n".join(failed) + "\n")
    print("result:", dict(tally))
    for (h, s), n in byhost.most_common(8):
        print(f"  {s}: {n} from {h}")

if __name__ == "__main__":
    main()
