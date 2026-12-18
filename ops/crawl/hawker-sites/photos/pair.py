import json, re, sys, csv, collections
# Usage: python3 pair.py pages.jsonl site_items.tsv pairs.tsv
PAGES, ITEMS, OUT = (sys.argv[1:4] + ['/tmp/hc_in/pages.jsonl', '/tmp/sitemenu2/site_items.tsv', '/tmp/ph_work/pairs.tsv'][len(sys.argv)-1:])[:3]
pages = {}
for l in open(PAGES):
    r = json.loads(l); pages[r['url']] = r
items = [row for row in csv.reader(open(ITEMS), delimiter='\t')]
norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower())
IMG = re.compile(r'!\[([^\]]*)\]\((https?://[^)\s]+)\)')
BAD = re.compile(r'logo|icon|favicon|banner|header|footer|sprite|placeholder|payment|badge|halal|social|facebook|instagram|whatsapp|map|\.svg|\.gif|loading', re.I)
byurl = collections.defaultdict(list)
for host, name, price, url in items: byurl[url].append((host, name, price))
out = []
for url, its in byurl.items():
    p = pages.get(url)
    if not p: continue
    lines = p['markdown'].split('\n')
    names = {norm(n) for _, n, _ in its if len(norm(n)) >= 3}
    for host, name, price in its:
        nn = norm(name)
        if len(nn) < 3: continue
        best = None
        # strong: alt text or file name holds the dish name
        for li, line in enumerate(lines):
            for alt, src in IMG.findall(line):
                if BAD.search(src) or BAD.search(alt): continue
                key = norm(alt) + '|' + norm(src.split('/')[-1].split('?')[0])
                if len(nn) >= 5 and nn in key:
                    best = (src, 'alt'); break
            if best: break
        if not best:
            for li, line in enumerate(lines):
                if norm(line.lstrip('#*- ')) and nn == norm(re.sub(r'\$\s?\d.*', '', line).lstrip('#*- ')):
                    for k in range(li - 1, max(-1, li - 6), -1):
                        t = lines[k]
                        m = IMG.findall(t)
                        if m:
                            alt, src = m[-1]
                            if not BAD.search(src) and not BAD.search(alt): best = (src, 'near')
                            break
                        if norm(t) in names or re.search(r'\$\s?\d', t): break
                    if best: break
        if best: out.append((host, name, price, url, best[0], best[1]))
# drop images given to more than one dish name on the same site
cnt = collections.Counter((o[0], o[4]) for o in out)
names_per_img = collections.defaultdict(set)
for o in out: names_per_img[(o[0], o[4])].add(norm(o[1]))
keep = [o for o in out if len(names_per_img[(o[0], o[4])]) == 1]
w = csv.writer(open(OUT, 'w'), delimiter='\t')
for o in keep: w.writerow(o)
c = collections.Counter(o[0] for o in keep); t = collections.Counter(i[0] for i in items)
print('items', len(items), 'paired', len(keep), 'dropped shared', len(out) - len(keep))
print('alt', sum(o[5]=='alt' for o in keep), 'near', sum(o[5]=='near' for o in keep))
for h, n in c.most_common(70): print(f'{h:32} {n:4}/{t[h]}')
