import csv, re, sys
# Usage: python3 final.py pairs.tsv photos.tsv  (drops doubtful matches, asks for bigger pictures)
IN, OUT = (sys.argv[1:3] + ['/tmp/ph_work/pairs.tsv', '/tmp/sitephoto/photos.tsv'][len(sys.argv)-1:])[:2]
rows = list(csv.reader(open(IN), delimiter='\t'))
out = []
def big(u):
    u = re.sub(r'/v1/fill/w_\d+,h_\d+,', '/v1/fill/w_800,h_800,', u)
    u = re.sub(r'([?&])width=\d+', r'\1width=800', u)
    return u
for host, name, price, page, url, kind in rows:
    if host == 'tori-q.com': continue
    if 'quality_auto/' in url and 'wixstatic' not in url: continue
    if host == 'elephantgrounds.sg' and 'swatch-' in url: continue
    if host == 'maxwell79.com' and kind == 'near': continue
    if name.lower().startswith('stand a chance'): continue
    out.append((host, name, price, big(url), page))
TQ = 'https://static.wixstatic.com/media/{0}/v1/fill/w_800,h_800,q_85/{0}'
tq = [('Chicken','1.60','b9ca30_48a106d300b2474b83c689c758629d99~mv2.jpg'),('Pork','1.70','b9ca30_eeaec1cc4edb4bb79c562f06a5f6c3a1~mv2.jpg'),
 ('Chicken Ball','1.80','b9ca30_a76d376a015f4a9bad5db7f4faaa437e~mv2.jpg'),('Chicken Fillet','1.70','b9ca30_246400cbf80a411fac92a0c026b68cfd~mv2.jpg'),
 ('Chicken with Onion','1.70','05400c_67d80d974c8349dea210ba01c69be78e~mv2.jpg'),('Unagi','3.80','05400c_33777238cbb54714bc8695fe91a22557~mv2.jpg'),
 ('Tako Sausage','1.60','05400c_74f42cf0b022479eada3d2811e4fcf44~mv2.jpg'),('Deep Fried Siew Mai','1.90','05400c_af050a38619748a4b3fc3c00fc2ac25e~mv2.jpg'),
 ('Chicken Gyoza','1.60','b9ca30_26a4f154d25943779d4537e188aed225~mv2.jpg'),('Crunchy Karaage','1.80','b9ca30_b3ad16b3c67641bca4273f24ea51721c~mv2.png'),
 ('Golden Chicken Gyoza','1.80','05400c_54e04af764494be88db9a40059a52df6~mv2.png'),('Bento A','8.90','b9ca30_642bb56623f44cf3abfbc4ffe7ea0655~mv2.jpg'),
 ('Bento B','8.90','b9ca30_0c739fe462af4532a78d7779ab9385ea~mv2.jpg'),('Curry Rice','6.90','05400c_1d87ea2431c3436f912d69f2ca2f3940~mv2.jpg'),
 ('Ebi Curry Rice','10.50','05400c_68e86e8cdae94f5f8b08af0f4d92e923~mv2.jpg'),('Karaage Curry Rice','10.50','05400c_907ab6de829f424386d7dca37ff54890~mv2.jpg'),
 ('Miso Soup','1.60','b9ca30_e01ed77639b44dd0af0fa4f33476163d~mv2.jpg')]
for n, p, m in tq: out.append(('tori-q.com', n, p, TQ.format(m), 'https://www.tori-q.com/menu'))
w = csv.writer(open(OUT, 'w'), delimiter='\t', lineterminator='\n')
for r in out: w.writerow(r)
print(len(out), len({r[3] for r in out}))
