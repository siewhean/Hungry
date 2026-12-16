#!/usr/bin/env python3
"""Second pass: stall logos from each brand's own website, for brands the first pass missed.

Besides the phone icon, it now also reads the site's app manifest icons, the logo named in the page's
structured data, and images in the page marked as the logo. It keeps an image only if it is a PNG,
JPEG or WebP of at least 96 px that is roughly square (the app crops logos into a circle), and only if
it is served from the brand's own site or a common website host (so a logo linked from someone else's
site is never used). It stores the logo on this server as site-<domain>.<ext> and writes
set_site_logos_v2.sql. It does nothing if the site refuses or shows a check. Run on the VM: python3 site_logos_v2.py
"""
import csv, html.parser, json, re, struct, subprocess, sys, time, urllib.parse, urllib.request

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/605.1.15"
BASE = "http://127.0.0.1:54322"
PUBLIC = "https://api.usehungry.com/storage/v1/object/public/brand-logos"
MAX = 2 * 1024 * 1024

def service_key():
    out = subprocess.run(["sudo", "grep", "-h", "^SERVICE_ROLE_KEY=", "/opt/hungry-prod/.env"], capture_output=True, text=True).stdout
    key = out.strip().split("=", 1)[-1].strip("'\"") if out.strip() else ""
    if not key:
        sys.exit("no SERVICE_ROLE_KEY in /opt/hungry-prod/.env")
    return key

def get(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.geturl(), r.headers.get("Content-Type", ""), r.read(MAX + 1)

class Icons(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(); self.found = []; self.manifest = None; self.tile = None
        self.logos = []; self.ld = []; self._in_ld = False
    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "script" and "ld+json" in a.get("type", "").lower(): self._in_ld = True
        if tag == "meta" and a.get("name", "").lower() == "msapplication-tileimage": self.tile = a.get("content")
        if tag == "img":
            src = a.get("src") or a.get("data-src") or a.get("data-lazy-src") or ""
            tags = " ".join([a.get("class", ""), a.get("id", ""), a.get("alt", ""), src]).lower()
            if "logo" in tags and src and not src.startswith("data:") and len(self.logos) < 4: self.logos.append(src)
        if tag != "link": return
        rel, href = a.get("rel", "").lower(), a.get("href", "")
        if rel == "manifest" and href: self.manifest = href
        if "icon" not in rel or not href or href.startswith("data:"): return
        m = re.search(r"(\d+)x\d+", a.get("sizes", ""))
        size = int(m.group(1)) if m else (180 if "apple-touch" in rel else 0)
        self.found.append((("apple-touch" in rel), size, href))
    def handle_endtag(self, tag):
        if tag == "script": self._in_ld = False
    def handle_data(self, data):
        if self._in_ld: self.ld.append(data)

def ld_logos(chunks):
    out = []
    for c in chunks:
        for m in re.finditer(r'"logo"\s*:\s*(?:"([^"]+)"|\{[^}]*?"url"\s*:\s*"([^"]+)")', c):
            out.append((m.group(1) or m.group(2)).replace("\\/", "/"))
    return out

def jpeg_size(d):
    i = 2
    while i + 9 < len(d):
        if d[i] != 0xFF: i += 1; continue
        m = d[i + 1]
        if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            h, w = struct.unpack(">HH", d[i + 5:i + 9]); return w, h
        if m in (0xD8, 0x01) or 0xD0 <= m <= 0xD7: i += 2; continue
        i += 2 + struct.unpack(">H", d[i + 2:i + 4])[0]
    return None, None

def kind(data):
    """(ext, mime, width, height) for PNG, JPEG and WebP; None for anything else."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        w, h = struct.unpack(">II", data[16:24]); return "png", "image/png", w, h
    if data.startswith(b"\xff\xd8\xff"):
        w, h = jpeg_size(data); return "jpg", "image/jpeg", w, h
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        t = data[12:16]
        if t == b"VP8X": w, h = 1 + int.from_bytes(data[24:27], "little"), 1 + int.from_bytes(data[27:30], "little")
        elif t == b"VP8 ": w, h = struct.unpack("<HH", data[26:30]); w &= 0x3FFF; h &= 0x3FFF
        elif t == b"VP8L":
            b = int.from_bytes(data[21:25], "little"); w, h = (b & 0x3FFF) + 1, ((b >> 14) & 0x3FFF) + 1
        else: w = h = None
        return "webp", "image/webp", w, h
    return None, None, None, None

HOSTS = ("wixstatic.com", "squarespace-cdn.com", "shopify.com", "website-files.com", "nitrocdn.com", "wp.com",
         "cloudfront.net", "cloudinary.com", "ctfassets.net", "imgix.net", "b-cdn.net", "sanity.io",
         "storyblok.com", "limetray.com", "googleusercontent.com", "framerusercontent.com", "webflow.com")

def own_host(url, domain):
    h = (urllib.parse.urlparse(url).hostname or "").lower()
    stem = domain.split(".")[0]
    return h == domain or h.endswith("." + domain) or (len(stem) >= 5 and stem in h) or h.endswith(HOSTS)

def candidates(domain):
    for home in (f"https://www.{domain}/", f"https://{domain}/"):
        try:
            final, _, page = get(home)
        except Exception:
            continue
        p = Icons()
        try: p.feed(page.decode("utf-8", "replace"))
        except Exception: pass
        found = sorted(p.found, key=lambda x: (x[0], x[1]), reverse=True)
        urls = [urllib.parse.urljoin(final, h) for _, _, h in found]
        if p.manifest:
            try:
                murl = urllib.parse.urljoin(final, p.manifest)
                _, _, mdata = get(murl)
                icons = json.loads(mdata.decode("utf-8", "replace")).get("icons", [])
                def sz(i):
                    m = re.search(r"(\d+)x", i.get("sizes", "")); return int(m.group(1)) if m else 0
                urls += [urllib.parse.urljoin(murl, i["src"]) for i in sorted(icons, key=sz, reverse=True) if i.get("src")]
            except Exception:
                pass
        if p.tile: urls.append(urllib.parse.urljoin(final, p.tile))
        urls += [urllib.parse.urljoin(final, u) for u in ld_logos(p.ld)]
        urls += [urllib.parse.urljoin(final, u) for u in p.logos]
        root = "{0.scheme}://{0.netloc}".format(urllib.parse.urlparse(final))
        urls += [root + "/apple-touch-icon.png", root + "/apple-touch-icon-precomposed.png"]
        seen = []
        for u in urls:
            if u not in seen and u.startswith("http"): seen.append(u)
        return seen
    return []

def upload(key, name, mime, data):
    req = urllib.request.Request(f"{BASE}/storage/v1/object/brand-logos/{name}", data=data, method="POST",
        headers={"Authorization": f"Bearer {key}", "apikey": key, "Content-Type": mime, "x-upsert": "true",
                 "Cache-Control": "max-age=86400"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status

def main():
    key = service_key()
    body = json.dumps({"id": "brand-logos", "name": "brand-logos", "public": True, "file_size_limit": MAX,
                       "allowed_mime_types": ["image/png", "image/jpeg", "image/webp", "image/gif"]}).encode()
    try:
        urllib.request.urlopen(urllib.request.Request(f"{BASE}/storage/v1/bucket", data=body, method="POST",
            headers={"Authorization": f"Bearer {key}", "apikey": key, "Content-Type": "application/json"}), timeout=20)
        print("bucket created")
    except urllib.error.HTTPError as e:
        print("bucket:", e.code, "(already there is fine)")
    rows = list(csv.reader(open("brands.csv")))[1:]
    print("brands to try:", len(rows))
    done, missed, sql = [], [], []
    for regex, domain in rows:
        got = None
        for url in candidates(domain)[:14]:
            if not own_host(url, domain):
                continue
            try:
                final, _, data = get(url)
            except Exception:
                continue
            if not own_host(final, domain):
                continue
            ext, mime, width, height = kind(data)
            if not ext or len(data) > MAX or not width or not height:
                continue
            if min(width, height) < 96 or max(width, height) / min(width, height) > 1.5:
                continue
            got = (ext, mime, data, url); break
        if not got:
            missed.append(domain); print("no logo:", domain); continue
        ext, mime, data, src = got
        name = f"site-{re.sub(r'[^a-z0-9]+', '-', domain)}.{ext}"
        try:
            upload(key, name, mime, data)
        except Exception as e:
            missed.append(domain); print("upload failed:", domain, e); continue
        done.append(domain)
        r = regex.replace("'", "''")
        sql.append(f"('{r}', '{PUBLIC}/{name}')")
        print("ok:", domain, "from", src)
        time.sleep(1)
    with open("set_site_logos_v2.sql", "w") as f:
        f.write(SQL_HEAD + ",\n".join(sql) + ";\n" + SQL_TAIL)
    print(f"logos stored: {len(done)}  no logo found: {len(missed)}")

SQL_HEAD = """-- Points chain stalls' logo field at the brand logo stored on this server (from the brand's own
-- website). Only stalls whose logo field is empty or points at a logo file this server does not
-- have (the brand-logos files that never came across from the old copy) are changed.
-- Backup: app_private.site_logo_backup_v2_20261216. Undo: undo_site_logos_v2.sql
create table if not exists app_private.site_logo_backup_v2_20261216 (
  row_id text primary key, old_logo_url text, new_logo_url text not null, changed_at timestamptz not null default now());
create temp table site_logos (name_regex text, logo_url text) on commit drop;
insert into site_logos values
"""
SQL_TAIL = """create temp table rows_to_set on commit drop as
select distinct on (v.id) v.id row_id, v.logo_url old_logo_url, s.logo_url new_logo_url
from public.venues v join site_logos s on lower(trim(v.name)) ~ s.name_regex
where nullif(trim(v.logo_url), '') is null
   or (v.logo_url like 'https://api.usehungry.com/storage/v1/object/public/brand-logos/%'
       and not exists (select 1 from storage.objects o where o.bucket_id = 'brand-logos'
                       and o.name = substring(v.logo_url from '/brand-logos/(.*)$')))
   or v.logo_url like 'https://frluxwpqqyomiqmjzavd.supabase.co/%'
order by v.id, length(s.name_regex) desc;
insert into app_private.site_logo_backup_v2_20261216 (row_id, old_logo_url, new_logo_url)
select row_id, old_logo_url, new_logo_url from rows_to_set on conflict (row_id) do nothing;
update public.venues v set logo_url = r.new_logo_url, updated_at = now() from rows_to_set r where r.row_id = v.id;
select count(*) as stalls_given_logo, count(distinct new_logo_url) as brands from rows_to_set;
"""

if __name__ == "__main__":
    main()
