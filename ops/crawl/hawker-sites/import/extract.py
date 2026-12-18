import json, re, sys, collections
PRICE = re.compile(r'(?:S\$|SGD\s?|\$)\s?(\d{1,3}(?:\.\d{1,2})?)(?!\d)')
BARE = re.compile(r'^\s*(\d{1,3}\.\d{2})\s*$')
NOISE = re.compile(r'(deliver|shipping|subtotal|sub-total|total|cart|checkout|voucher|gift ?card|coupon|discount|% ?off|\boff\b|member|minimum|min\.|order|free|gst|service charge|per pax|per person|\bpp\b|from\b|starting|save|was\b|now\b|regular price|sale price|unit price|price|tax|fee|deposit|sold out|quantity|qty|login|sign|account|copyright|reserved|cookie|privacy|terms|subscribe|newsletter|whatsapp|call|tel|email|address|opening|hours|mon|tue|wed|thu|fri|sat|sun|daily|am\b|pm\b|\d{6}|blk|#\d|level|outlet|location|branch|career|job|franchise|promo|promotion|offer|deal|bundle|combo for|party|catering|reward|points|cashback|paylah|paynow|nets|visa|mastercard)', re.I)
CLEAN = [(re.compile(r'!\[[^\]]*\]\([^)]*\)'), ' '), (re.compile(r'\[([^\]]*)\]\([^)]*\)'), r'\1'), (re.compile(r'[*_`#>|]+'), ' '), (re.compile(r'\\'), ''), (re.compile(r'\s+'), ' ')]
def clean(s):
    for p, r in CLEAN: s = p.sub(r, s)
    return s.strip(' -–:·•.,')
def good_name(n):
    if not (3 <= len(n) <= 70): return False
    if not re.search(r'[A-Za-z\u4e00-\u9fff]{3}', n): return False
    if NOISE.search(n): return False
    if re.search(r'https?:|www\.|\.com', n, re.I): return False
    return True
def extract(md):
    lines = [clean(l) for l in md.splitlines()]
    out, last_text = [], None
    for l in lines:
        if not l: continue
        m = PRICE.search(l)
        bare = BARE.match(l)
        if m or bare:
            price = float(m.group(1) if m else bare.group(1))
            before = clean(l[:m.start()]) if m else ''
            name = before if good_name(before) else (last_text if (not before or len(before) < 3) else None)
            if name and good_name(name) and 0.5 <= price <= 200 and len(PRICE.findall(l)) <= 2:
                out.append((name, price))
            last_text = None
        else:
            last_text = l if good_name(l) else (None if len(l) > 3 else last_text)
    return out
pages = [json.loads(l) for l in open(sys.argv[1], encoding='utf-8')]
by = collections.defaultdict(dict)
shop = collections.Counter()
for p in pages:
    md = p.get('markdown') or ''
    if re.search(r'(add to cart|add to bag|shopify|woocommerce|checkout)', md, re.I): shop[p['host']] += 1
    for name, price in extract(md):
        k = re.sub(r'[^a-z0-9\u4e00-\u9fff]+', '', name.lower())
        by[p['host']].setdefault(k, (name, price, p['url']))
rows = []
for h, items in by.items():
    for k, (n, pr, u) in items.items(): rows.append((h, n, pr, u))
json.dump({'rows': rows, 'shop': shop}, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
c = collections.Counter(r[0] for r in rows)
print(len(rows), 'items from', len(c), 'sites')
for h, n in c.most_common(45): print(f'{n:5d} {h} {"shop" if shop[h] else ""}')
