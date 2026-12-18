import json, re, collections, csv, sys
d = json.load(open(sys.argv[1], encoding='utf-8')); rows = d['rows']
RETAIL = re.compile(r'(\b\d+(\.\d+)?\s?(g|gm|kg|ml|l|ltr|cl)\b|\bbtl\b|bottle|\bpax\b|wine|sake|whisky|vodka|\bgin\b|cabernet|merlot|chardonnay|sauvignon|pinot|champagne|frozen|uncooked|spice|blend|rub\b|seasoning|\bper kg\b|\bpack\b|\bpcs? pack|box of|gift|hamper|tin\b|jar\b|bag\b|voucher|t-?shirt|mug\b|tote|merch)', re.I)
BADITEM = re.compile(r'(。|·|^(dry|soup|small|large|regular|hot|cold|iced?)( or | only|$)|\b(class|workshop|course|lesson)\b|^仅|^干或|^like |\+$|alc\.|\d%|\(\s?\+\s?$|\(\+|^[A-Z]\d{3,}|start at|starts at|additional|happy hour|外送|订购|运费|下单|自取|^a |^an |^our |^the best|^we |^your |candle|card$|^or |every dollar|^\W|["“”]$|^[^(]*\)$|^\d|\bset for \d+|catering|buffet|delivery|self-collection|refer to|may vary|vintage|^add |^extra$|^related products$|^add$|^enjoy$|^win a\b|inscription|^size|^small$|^large$|^regular$|^hot$|^cold$|^iced?$)', re.I)
SENT = re.compile(r'\b(you|your|share|recommended|stay tuned|coming|invite|serve|available|choose|choice of|served with|includes?|comes with|limited|only at|while stocks)\b', re.I)
def sentence(n):
    w = n.split()
    low = sum(1 for x in w if x[:1].islower())
    return bool(SENT.search(n)) or (len(w) >= 6 and low / len(w) > 0.5)
by = collections.defaultdict(list)
CODE = re.compile(r'^\s*(?:[A-Z]{1,3}[0-9]{1,3}[a-z]?|[0-9]{1,3}[a-z]?(?=[.)]))\s*[.):-]?\s+(?=\S)')
def nocode(n):
    m = CODE.sub('', n, count=1).strip()
    return m if len(m) >= 3 and not re.match(r'(?i)(pcs?|pieces?|for|x|ml|g|kg|oz|cups?|sticks?)\b', m) else n
for h, n, p, u, ds in rows: by[h].append((nocode(re.sub(r'^(NEW|New|Best Seller)\s+', '', re.sub(r'(?<=[A-Za-z)])\s?(Vegetarian|Spicy|New)(\s?(Vegetarian|Spicy|New))*$', '', n).strip())), p, u, ds))
keep, report = [], []
for h, items in by.items():
    retail = sum(1 for n, p, u, ds in items if RETAIL.search(n)) / len(items)
    good = [(n, p, u, ds) for n, p, u, ds in items if not RETAIL.search(n) and not BADITEM.search(n) and not sentence(n)]
    if retail >= 0.3 or len(good) < 3:
        report.append((h, len(items), 'left out', 'shop goods' if retail >= 0.3 else 'too few items')); continue
    report.append((h, len(good), 'kept', ''))
    keep += [(h, n, p, u, ds) for n, p, u, ds in good]
with open(sys.argv[2], 'w', newline='', encoding='utf-8') as f:
    w = csv.writer(f, delimiter='\t', lineterminator='\n')
    for r in keep: w.writerow([r[0], r[1].replace('\t', ' '), f'{r[2]:.2f}', r[3], (r[4] if len(r) > 4 else '').replace('\t', ' ').replace('\\', '')])
kept = [r for r in report if r[2] == 'kept']
print(len(keep), 'items from', len(kept), 'sites kept;', len(report) - len(kept), 'sites left out')
for r in sorted(report, key=lambda r: -r[1]): print(f'{r[1]:5d} {r[2]:9s} {r[3]:13s} {r[0]}')
