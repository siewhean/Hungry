import json, re, sys, collections
PRICE = re.compile(r'(?:S\$|SGD\s?|\$)\s?(\d{1,3}(?:\.\d{1,2})?)(?!\d)')
BARE = re.compile(r'^\s*(\d{1,3}\.\d{2})\s*$')
NOISE = re.compile(r'(\b(?:deliver|shipping|subtotal|sub-total|total|cart\b|checkout|voucher|gift ?card|coupon|discount|member|minimum|order|service charge|per pax|per person|starting|regular price|sale price|unit price|price|deposit|sold out|quantity|login|sign ?in|sign ?up|account|copyright|reserved|cookie|privacy|terms|subscribe|newsletter|whatsapp|email|address|opening|hours|daily|outlet|location|branch|career|franchise|promo|offer|deal|catering|reward|points|cashback|paylah|paynow|mastercard)|\b(?:free|off|now|was|from|save|min|qty|tax|fee|gst|pp|tel|call|bag|nets|visa|blk|level|job|mon|tue|wed|thu|fri|sat|sun|am|pm|bundle)\b|% ?off|#\d|\d{6})', re.I)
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
UI = re.compile(r'(add to cart|add to bag|cookie|privacy|copyright|login|sign ?in|whatsapp|deliver|checkout|https?:|www\.|please (enter|select|choose)|join our|subscribe|max:|characters|instagram|facebook|!\[|related products|we.re opening|follow us)', re.I)
def is_desc(l):
    # a sentence-like line: several lower-case words, not a price, not page chrome
    if not (20 <= len(l) <= 300) or PRICE.search(l) or UI.search(l): return False
    words = re.findall(r"[A-Za-z']+", l)
    return len(words) >= 4 and sum(w.islower() for w in words) >= 2
def extract(md):
    lines = [clean(l) for l in md.splitlines()]
    out, last_text = [], None
    buf, open_item = [], None
    SKIPLINE = re.compile(r'^(calories|protein|fat|carbohydrates?|sodium|sugar|kcal|energy|allergens?|contains\b.*|\(?only at\b.*|\(?available\b.*|\(?\d+(\.\d+)?\s?(k?cal|g|mg)\)?|<\s?1\s?g|nutrition.*|per serving.*)$', re.I)
    for l in lines:
        if not l: continue
        if SKIPLINE.match(l) or re.fullmatch(r'[\d.\s<>gkcalmGKCAL]+', l): continue
        m = PRICE.search(l)
        bare = BARE.match(l)
        if m or bare:
            price = float(m.group(1) if m else bare.group(1))
            before = clean(l[:m.start()]) if m else ''
            desc = ''
            if good_name(before):
                name = before
            elif not before or len(before) < 3:
                name = last_text
                # layout "name / description / price": the line above the price is the description
                if len(buf) >= 2 and is_desc(buf[-1]) and good_name(buf[-2]):
                    name, desc = buf[-2], buf[-1]
            else:
                name = None
            open_item = None
            if name and good_name(name) and 0.5 <= price <= 200 and len(PRICE.findall(l)) <= 2:
                out.append([name, price, desc])
                # layout "name price / description": the next sentence line belongs to this dish
                if good_name(before) and not desc: open_item = out[-1]
            last_text = None; buf = []
        else:
            if open_item is not None:
                if is_desc(l) and not open_item[2]: open_item[2] = l
                open_item = None
            buf.append(l)
            if l.startswith('(') and last_text and len(last_text + ' ' + l) <= 70:
                last_text = last_text + ' ' + l
            else:
                last_text = l if good_name(l) else (None if len(l) > 3 else last_text)
    return out
pages = [json.loads(l) for l in open(sys.argv[1], encoding='utf-8')]
by = collections.defaultdict(dict)
shop = collections.Counter()
for p in pages:
    md = p.get('markdown') or ''
    if re.search(r'(add to cart|add to bag|shopify|woocommerce|checkout)', md, re.I): shop[p['host']] += 1
    for name, price, desc in extract(md):
        k = re.sub(r'[^a-z0-9\u4e00-\u9fff]+', '', name.lower())
        by[p['host']].setdefault(k, (name, price, p['url'], desc))
rows = []
for h, items in by.items():
    for k, (n, pr, u, ds) in items.items(): rows.append((h, n, pr, u, ds))
json.dump({'rows': rows, 'shop': shop}, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
c = collections.Counter(r[0] for r in rows)
print(len(rows), 'items from', len(c), 'sites')
for h, n in c.most_common(45): print(f'{n:5d} {h} {"shop" if shop[h] else ""}')
