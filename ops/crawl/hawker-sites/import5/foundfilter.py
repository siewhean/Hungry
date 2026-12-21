import re, sys, collections
SUF = re.compile(r"\.(com\.sg|com|sg|net|co|biz|org|com\.my|com\.cn|restaurant|restaurants|website|app|coffee|cafe|kitchen|online|shop|store|asia|me|io)$")
DROPW = re.compile(r"(pteltd|singapore|holdings|group|restaurant|sg)$")
PLACES = set("bedok yishun tampines jurong woodlands sengkang punggol hougang serangoon toapayoh bishan angmokio clementi bukitbatok bukitpanjang choachukang pasirris changi geylang kallang queenstown novena orchard bugis chinatown tanjongpagar marine parade katong simei sembawang admiralty boonlay pioneer tuas redhill tiongbahru outram dover buonavista holland newton balestier whampoa".split())
NOTMENU = re.compile(r"(7-?eleven|cheers|shell\.com|caltex|esso|fairprice|shengsiong|giant|coldstorage|guardian|watsons|unity|muslimowned|restaurants-us|restaurants-info|menuz|lover|delivery|wixsite|business\.site|jewel|cloth|beauty|salon|spa\b|connection|guide|village|travel|tuition|realty|property|clinic|dental|florist|flower)", re.I)
GENERIC = set("home block steak foodcity food mala korean koreancuisine tehtarik cutfruits fruits durian vegetarian chickenrice coffee kopi bakery cafe dessert noodle noodles seafood western thai indian chinese japanese italian golden healthyfood hengheng indulgence".split())
def core(s):
    s = s.lower()
    for _ in range(3): s = DROPW.sub("", s)
    return s
items_hosts = set(l.split("\t")[0] for l in open(sys.argv[2], encoding="utf-8"))
keep = []; why = collections.Counter()
for line in open(sys.argv[1], encoding="utf-8"):
    p = line.rstrip("\n").split("\t")
    if len(p) < 4: continue
    ck, host, url, ids = p
    t = core(SUF.sub("", host).split(".")[-1].replace("-", ""))
    c = core(ck)
    if NOTMENU.search(host): why["shop or directory site"] += 1; continue
    if c in PLACES or c in GENERIC or t in PLACES or t in GENERIC or len(c) < 5: why["generic or place name"] += 1; continue
    ok = c == t or (len(c) >= 8 and c in t) or (len(t) >= 6 and t in c and len(t) >= 0.6 * len(c))
    if not ok: why["name does not match the website"] += 1; continue
    if host not in items_hosts: why["website had no menu items"] += 1; continue
    for vid in ids.split(","):
        keep.append((host, vid, ck))
    why["kept"] += 1
with open(sys.argv[3], "w", encoding="utf-8") as f:
    for h, v, ck in dict.fromkeys(keep): f.write(f"{h}\t{v}\t{ck}\n")
print(dict(why)); print("stall links:", len(set(keep)))
