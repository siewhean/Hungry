#!/usr/bin/env python3
"""Logo pass over stall websites (third pass).

1. Reads from the live database every stall that has its own website on record but no logo that
   loads (empty, or a stored file this server does not have).
2. Leaves out food blogs, review and booking sites, hotel groups, delivery apps, link pages and
   shared site builders, and any stall whose name has nothing in common with its website's name
   (so a coffee shop operator's logo never lands on a stall inside it).
3. For each remaining website, reads its home page once and takes a logo the same way as the
   second pass: phone icon, app icons, the page's own logo record, or an image marked as the logo;
   PNG, JPEG or WebP, at least 96 px, roughly square, served from that site itself (or a common
   website host), and not a file whose name says badge, banner, photo and the like.
4. Stores each logo on this server as brand-logos/site-<host>.<ext> (nothing links to it yet) and
   writes review.tsv and set_site_logos_v3.sql. No stall changes until that SQL is run.
Polite: 4 sites at a time, one page each, a pause after every site; stops on any site that refuses.
Resumable: run it again and it skips sites already in results.tsv.
Run on the VM: python3 site_logos_v3.py
"""
import csv, hashlib, os, re, subprocess, sys, threading, time, urllib.parse
from concurrent.futures import ThreadPoolExecutor
import v2lib as L

SKIP = re.compile(r"(misstamchiak|fat\.guide|ieatishootipost|sethlui|danielfooddiary|burpple|hungrygowhere|eatbook|"
    r"ladyironchef|happycow|michelin|tripadvisor|yelp|facebook|instagram|tiktok|youtube|grab\.com|foodpanda|deliveroo|"
    r"tinyurl|bit\.ly|linktr|beacons\.ai|nea\.gov|\.gov\.sg|google\.|g\.page|goo\.gl|hyatt|marriott|hilton|fourseasons|accor|"
    r"shangri-la|panpacific|ihg\.com|parkhotelgroup|quandoo|opentable|chope|wa\.link|wa\.me|whatsapp|canva|blogspot|"
    r"wordpress\.com|tabsquare|qrco|order\.|menu|sitelift|meuu\.online|web\.app|carrd\.co|myshopify|dinlr|epos|getz\.co|"
    r"cho\.pe|qashier|hyperlocal|companies\.sg|21food|oymaps|nightlifestreet|singaporekaraoke|yumzyumz|johorkaki|"
    r"thedeadcockroach|foodiechew|zoeraymond|hawkerfood|roots\.gov|nus\.edu|nie\.edu|ttsh|sandypos|autopos|idefood|"
    r"cates\.sg|foodbooking|bistrochat|tabaous|openlink|readymag|forms\.gle|store\.link|keralaeats|mycatering|"
    r"rwsentosa|comohotels|goodwoodparkhotel|onefarrer|hotelgrandpacific|fullerton|ritzcarlton|mandarinoriental|"
    r"capitaland|ngeeanncity|vivo\.sg|lego\.com|shopee|lazada|singaporehut|nightlife)", re.I)
BAD_FILE = re.compile(r"(halal|muis|award|badge|certif|record|banner|hero|cover|og[-_]?image|og[-_]default|share|"
    r"screenshot|whatsapp|facebook|instagram|tiktok|google|apple[-_]?store|play[-_]?store|ssl|payment|visa|"
    r"mastercard|background|slider|slide|photo|gallery|food|dish|menu|pfavico|default|placeholder|blank)", re.I)
STOP = {"the", "and", "restaurant", "cafe", "café", "bar", "kitchen", "food", "foods", "house", "shop", "store", "pte",
        "ltd", "singapore", "sg", "coffee", "bistro", "eating", "stall", "trading", "group", "express", "court"}

def psql(sql):
    out = subprocess.run(["sudo", "docker", "exec", "hungry-prod-db", "psql", "-U", "postgres", "-At", "-F", "\t", "-c", sql],
                         capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit("database read failed: " + out.stderr[:300])
    return [l.split("\t") for l in out.stdout.splitlines() if l.strip()]

def host_of(url):
    h = (urllib.parse.urlparse(url if "://" in url else "http://" + url).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h

def squash(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())

def name_fits(name, host):
    """True when the stall's name and its website's name share something."""
    stem = squash(host.split(".")[0])
    words = [squash(w) for w in re.split(r"[\s&/()@,.\-]+", name.lower())]
    words = [w for w in words if len(w) >= 3 and w not in STOP]
    if not words or len(stem) < 3:
        return False
    full = squash(name)
    if len(stem) >= 4 and stem in full:
        return True
    if full.startswith(stem):
        return True
    raw = [squash(w) for w in re.split(r"[\s&/()@,.\-]+", name.lower()) if squash(w)]
    if len(raw) >= 2 and len(raw[0] + raw[1]) >= 5 and (raw[0] + raw[1]) in stem:
        return True
    return any(w in stem for w in words if len(w) >= 4)

def main():
    rows = psql("""select v.id, v.name, v.website_url from public.venues v
      where nullif(trim(v.website_url), '') is not null
        and (nullif(trim(v.logo_url), '') is null
          or v.logo_url like 'https://frluxwpqqyomiqmjzavd.supabase.co/%'
          or (v.logo_url like 'https://api.usehungry.com/storage/v1/object/public/brand-logos/%'
              and not exists (select 1 from storage.objects o where o.bucket_id = 'brand-logos'
                              and o.name = substring(v.logo_url from '/brand-logos/(.*)$'))))""")
    by_host = {}
    skipped_site = skipped_name = 0
    for vid, name, url in rows:
        if SKIP.search(url):
            skipped_site += 1; continue
        h = host_of(url)
        if not h or "." not in h:
            skipped_site += 1; continue
        if not name_fits(name, h):
            skipped_name += 1; continue
        by_host.setdefault(h, []).append((vid, name))
    print(f"stalls without a logo that have a website: {len(rows)}")
    print(f"left out: {skipped_site} on blogs, booking, hotel or shared sites; {skipped_name} whose name does not match the site")
    print(f"websites to read: {len(by_host)} for {sum(len(v) for v in by_host.values())} stalls")

    key = L.service_key()
    done = {}
    if os.path.exists("results.tsv"):
        for r in csv.reader(open("results.tsv"), delimiter="\t"):
            if r: done[r[0]] = r
    lock = threading.Lock()
    out = open("results.tsv", "a", newline="")
    w = csv.writer(out, delimiter="\t")
    todo = [h for h in sorted(by_host) if h not in done]
    print(f"already read: {len(done)}  still to read: {len(todo)}")

    def work(h):
        row = [h, "no_logo", "", "", "", "", ""]
        try:
            for url in L.candidates(h)[:14]:
                if not L.own_host(url, h):
                    continue
                if BAD_FILE.search(urllib.parse.unquote(urllib.parse.urlparse(url).path)):
                    continue
                try:
                    final, _, data = L.get(url)
                except Exception:
                    continue
                if not L.own_host(final, h):
                    continue
                ext, mime, wd, ht = L.kind(data)
                if not ext or len(data) > L.MAX or not wd or not ht:
                    continue
                if min(wd, ht) < 96 or max(wd, ht) / min(wd, ht) > 1.5:
                    continue
                name = f"site-{re.sub(r'[^a-z0-9]+', '-', h)}.{ext}"
                L.upload(key, name, mime, data)
                row = [h, "ok", url, name, str(wd), str(ht), hashlib.sha256(data).hexdigest()]
                break
        except Exception as e:
            row = [h, "error", type(e).__name__, "", "", "", ""]
        time.sleep(1)
        with lock:
            w.writerow(row); out.flush()
            done[h] = row
            n = len(done)
            if n % 100 == 0:
                print(f"  {n} sites read", flush=True)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(work, todo))
    out.close()

    shared = {}
    for r in done.values():
        if r[1] == "ok":
            shared[r[6]] = shared.get(r[6], 0) + 1
    ok_rows, review = [], []
    for h, r in sorted(done.items()):
        if h not in by_host or r[1] != "ok":
            continue
        flag = "same_image_on_many_sites" if shared.get(r[6], 0) >= 3 else ""
        stalls = by_host[h]
        review.append([h, str(len(stalls)), stalls[0][1], r[2], f"{r[4]}x{r[5]}", flag])
        if not flag:
            for vid, _ in stalls:
                ok_rows.append((vid, f"{L.PUBLIC}/{r[3]}", h))
    with open("review.tsv", "w", newline="") as f:
        csv.writer(f, delimiter="\t").writerows([["site", "stalls", "sample_stall", "logo_source", "size", "flag"]] + review)
    with open("set_site_logos_v3.sql", "w") as f:
        f.write(SQL_HEAD)
        f.write(",\n".join(f"('{v}', '{u}', '{h}')" for v, u, h in ok_rows) + ";\n" if ok_rows else "('none', '', 'none');\n")
        f.write(SQL_TAIL)
    found = sum(1 for r in done.values() if r[1] == "ok")
    usable = sum(1 for r in review if not r[5])
    print(f"logos found: {found} of {len(done)} sites; usable: {usable} sites for {len(ok_rows)} stalls; "
          f"flagged: {len(review) - usable}; review.tsv and set_site_logos_v3.sql written")

SQL_HEAD = """-- Third logo pass: points each listed stall's logo at the logo stored on this server from that
-- stall's own website. Only stalls whose logo field is still empty or points at a missing file change.
-- Backup: app_private.site_logo_backup_v3_20261216. Undo: undo_site_logos_v3.sql
create table if not exists app_private.site_logo_backup_v3_20261216 (
  row_id text primary key, old_logo_url text, new_logo_url text not null, changed_at timestamptz not null default now());
create temp table site_logos (venue_id text, logo_url text, site text) on commit drop;
insert into site_logos values
"""
SQL_TAIL = """create temp table rows_to_set on commit drop as
select v.id row_id, v.logo_url old_logo_url, s.logo_url new_logo_url
from public.venues v join site_logos s on s.venue_id = v.id
where nullif(trim(v.logo_url), '') is null
   or v.logo_url like 'https://frluxwpqqyomiqmjzavd.supabase.co/%'
   or (v.logo_url like 'https://api.usehungry.com/storage/v1/object/public/brand-logos/%'
       and not exists (select 1 from storage.objects o where o.bucket_id = 'brand-logos'
                       and o.name = substring(v.logo_url from '/brand-logos/(.*)$')));
insert into app_private.site_logo_backup_v3_20261216 (row_id, old_logo_url, new_logo_url)
select row_id, old_logo_url, new_logo_url from rows_to_set on conflict (row_id) do nothing;
update public.venues v set logo_url = r.new_logo_url, updated_at = now() from rows_to_set r where r.row_id = v.id;
select count(*) as stalls_given_logo, count(distinct new_logo_url) as logos from rows_to_set;
"""

if __name__ == "__main__":
    main()
