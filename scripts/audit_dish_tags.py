#!/usr/bin/env python3
"""Audit dish tags across excelCatalog.generated.json, dish_food_types.csv, and staging RPC.

Checks course classification (food vs dessert vs drink), venue tier (hawker vs restaurant),
and mis-tagged items (e.g. drinks tagged as Local Kueh, burgers tagged as Bread, sushi
tagged as Zi Char, herbal eggs tagged as Tea & Herbal Drinks).
"""

from __future__ import annotations

import csv
import json
import re
import urllib.request
from collections import Counter
from pathlib import Path

from dish_taxonomy import lookup_dish_taxonomy

ROOT = Path(__file__).resolve().parent.parent
EXCEL_CATALOG_PATH = ROOT / "src" / "lib" / "services" / "excel" / "excelCatalog.generated.json"
VETTED_CSV_PATH = ROOT / "data" / "dish_food_types" / "dish_food_types.csv"
STAGING_ENV_PATH = ROOT / ".env.staging"
REPORT_OUT_PATH = ROOT / "outputs" / "dish_tag_audit_report.json"

DRINK_FOOD_TYPES = {
    "bubble tea, milk tea & teh",
    "bubble tea",
    "milk tea & teh",
    "milk tea",
    "refreshing fruit tea",
    "fruit tea",
    "coffee & kopi",
    "coffee",
    "juices, smoothies & shakes",
    "juices",
    "smoothies & shakes",
    "tea & herbal drinks",
    "tea",
    "soft drinks & water",
    "soft drinks",
    "beer, wine & alcohol",
    "beer",
    "cocktails & mocktails",
    "beverages",
    "drinks",
    "juice & soft drinks",
}

DESSERT_FOOD_TYPES = {
    "cakes & tarts",
    "cakes",
    "ice cream, gelato & froyo",
    "ice cream",
    "gelato & froyo",
    "local & asian desserts",
    "puddings, jellies & chilled desserts",
    "waffles & pancakes",
    "desserts & ice cream",
    "desserts",
    "dessert",
    "pastries & bakery",
    "bakery",
    "local kueh",
    "min jiang kueh & snacks",
    "signature puffs",
    "snacks",
    "cookies & brownies",
}

DRINK_BRAND_RE = re.compile(
    r"\b(koi\s*th[eé]|liho|itea|chicha\s*san\s*chen|gong\s*cha|playmade|chagee|boost\s*juice|mixue|starbucks|luckin|zus\s*coffee|flash\s*coffee|kenangan|mr\s*coconut|each\s*a\s*cup|heytea|nayuki|r&b\s*tea|tiger\s*sugar|hollin)\b",
    re.I,
)
DESSERT_BAKERY_BRAND_RE = re.compile(
    r"\b(bengawan\s*solo|polar\s*puffs|munchi\s*pancakes|twelve\s*cupcakes|breadtalk|four\s*leaves|swee\s*heng|llaollao|yole|baskin[- ]?robbins|h[aä]agen[- ]?dazs|krispy\s*kreme|dunkin|mr\s*bean|old\s*chang\s*kee|j\.co|famous\s*amos|chateraise|awfully\s*chocolate|lady\s*m|paris\s*baguette)\b",
    re.I,
)
SAVOURY_MEAL_GUARD_RE = re.compile(
    r"\b(rice|noodle|pasta|spaghetti|burger|big\s*mac|mcchicken|mcspicy|filet[- ]o[- ]fish|pizza|sandwich|wrap|soup|salad|chicken|beef|pork|fish|salmon|kani|sushi|sashimi|curry|laksa|satay|drumlet|wing|nugget|fries|gyoza|siew\s*mai|har\s*gow|herbal\s*egg|tea\s*egg|yong\s*tau\s*foo|beancurd\s*skin|braised\s*beancurd|fried\s*beancurd|tofu|brinjal|fish\s*cake|carrot\s*cake|radish\s*cake|turnip\s*cake|rice\s*cake|prawn\s*pancake|oyster\s*pancake|scallion\s*pancake|kimchi\s*pancake|set|meal|combo|platter|bowl)\b",
    re.I,
)
FOOD_GUARD_RE = re.compile(
    r"\b(rice|noodle|pasta|burger|pizza|sandwich|wrap|soup|salad|chicken|beef|pork|fish|curry|laksa|satay|tofu|brinjal|beancurd\s*skin|braised\s*beancurd|fish\s*cake|carrot\s*cake|radish\s*cake|set|meal|combo|platter|bowl|toast|bun|cake|tart|pie|ice\s*cream|gelato)\b",
    re.I,
)
DRINK_NAME_RE = re.compile(
    r"\b(latte|espresso|americano|cappuccino|mocha|macchiato|affogato|frappuccino|cold\s*brew|kopi|teh|milo|horlicks|ovaltine|juice|smoothie|milkshake|shake|frappe|soda|coke|coca[- ]cola|sprite|pepsi|7[- ]?up|fanta|mineral\s*water|sparkling\s*water|bottled\s*water|bubble\s*tea|milk\s*tea|fruit\s*tea|green\s*tea|oolong|jasmine\s*tea|earl\s*grey\s*tea|hojicha|matcha|chai\s*(?:tea|latte)|hibiscus|chamomile|chrysanthemum|barley|bandung|yakult|beer|lager|stout|red\s*wine|white\s*wine|sparkling\s*wine|sake|soju|cocktail|mocktail|lemonade|iced\s*tea|oat\s*milk|fresh\s*milk|soya\s*milk|soy\s*milk|brown\s*sugar\s*pearl|white\s*pearl|boba|grass\s*jelly|cincau|chin\s*chow|yuzu|lychee|wolf\s*berry|honey\s*lemon|calamansi|ice\s*lemon|taro\s*milk|coconut\s*shake|avocado\s*shake|longan|luo\s*han\s*guo|sugar\s*cane|sugarcane|water\s*chestnut|bird\s*nest|aloe\s*vera)\b",
    re.I,
)
DESSERT_NAME_RE = re.compile(
    r"\b(cake|tart|cheesecake|brownie|tiramisu|pudding|gelato|ice\s*cream|sorbet|mcflurry|sundae|froyo|yogurt|acai|chendol|cendol|bingsu|tang\s*yuan|tau\s*huay|soy[a]?\s*beancurd|almond\s*beancurd|mousse|macaron|panna\s*cotta|churros|kueh|ondeh|mochi|parfait|munchi|pancake|waffle|muffin|croissant|donut|doughnut|cookie|scone|chiffon|pastry|puff|granola|egg\s*tart|polo\s*bun|bolo\s*bun|kaya\s*ball|muah\s*chee|putu\s*piring|ice\s*kachang|ais\s*kacang|sago|pulut\s*hitam|bo\s*bo\s*cha\s*cha|cheng\s*tng|or\s*nee|yam\s*paste|profiterole|eclair|crepe|dorayaki|taiyaki|castella)\b",
    re.I,
)


def classify_expected_course(name: str, venue: str = "", tags: list[str] | None = None) -> str:
    if (
        SAVOURY_MEAL_GUARD_RE.search(name)
        and (
            not DESSERT_NAME_RE.search(name)
            or re.search(
                r"\b(fish\s*cake|carrot\s*cake|radish\s*cake|turnip\s*cake|rice\s*cake|prawn\s*pancake|oyster\s*pancake)\b",
                name,
                re.I,
            )
        )
        and not DRINK_NAME_RE.search(name)
    ):
        return "food"
    if DRINK_BRAND_RE.search(venue) and not SAVOURY_MEAL_GUARD_RE.search(name) and not DESSERT_NAME_RE.search(name):
        return "drink"
    if DESSERT_BAKERY_BRAND_RE.search(venue) and not SAVOURY_MEAL_GUARD_RE.search(name) and not DRINK_NAME_RE.search(name):
        return "dessert"
    if DESSERT_NAME_RE.search(name) and not re.search(r"\b(set|meal|combo)\b", name, re.I):
        return "dessert"
    if DRINK_NAME_RE.search(name) and not FOOD_GUARD_RE.search(name):
        return "drink"
    for t in tags or []:
        tl = t.strip().lower()
        if tl in DRINK_FOOD_TYPES:
            return "food" if FOOD_GUARD_RE.search(name) else "drink"
        if tl in DESSERT_FOOD_TYPES:
            return "food" if (FOOD_GUARD_RE.search(name) and not DESSERT_NAME_RE.search(name)) else "dessert"
    return "food"


def raw_course_from_tags(tags: list[str], explicit_course: str | None = None) -> str:
    if explicit_course:
        c = explicit_course.strip().lower()
        if c == "drink":
            return "drink"
        if "dessert" in c:
            return "dessert"
        if c in {"main", "side"}:
            return "food"
    for t in tags:
        tl = t.strip().lower()
        if tl in DRINK_FOOD_TYPES:
            return "drink"
        if tl in DESSERT_FOOD_TYPES:
            return "dessert"
    return "food"


def audit_excel_catalog() -> dict:
    data = json.loads(EXCEL_CATALOG_PATH.read_text(encoding="utf-8"))
    dcols = {c: i for i, c in enumerate(data["dishColumns"])}
    vcols = {c: i for i, c in enumerate(data["venueColumns"])}
    bcols = {c: i for i, c in enumerate(data["buildingColumns"])}

    btypes = {b[bcols["id"]]: b[bcols.get("buildingType", bcols.get("type", 0))] for b in data["buildings"] if "id" in bcols}
    venues = {v[vcols["id"]]: v for v in data["venues"]}

    course_counts = Counter()
    tier_counts = Counter()
    taxonomy_hits = 0
    mismatches = []

    for row in data["dishes"]:
        name = str(row[dcols["name"]] or "")
        food_type = str(row[dcols["foodTypeTag"]] or "")
        vid = row[dcols["venueId"]]
        vrow = venues.get(vid, [])
        vname = str(vrow[vcols["name"]] or "") if vrow else ""
        bid = row[dcols["buildingId"]]
        btype = str(btypes.get(bid, "") or "")

        expected = classify_expected_course(name, vname, [food_type] if food_type else [])
        raw = raw_course_from_tags([food_type] if food_type else [])
        course_counts[expected] += 1
        tier = "hawker" if btype in {"hawker_centre", "coffeeshop", "food_court"} else "restaurant"
        tier_counts[tier] += 1

        if lookup_dish_taxonomy(name) is not None:
            taxonomy_hits += 1

        if expected != raw and len(mismatches) < 25:
            mismatches.append({
                "name": name,
                "venue": vname,
                "rawTag": food_type,
                "rawCourse": raw,
                "repairedCourse": expected,
            })

    return {
        "totalDishes": len(data["dishes"]),
        "courseBreakdown": dict(course_counts),
        "venueTierBreakdown": dict(tier_counts),
        "taxonomyAliasCoverage": taxonomy_hits,
        "sampleMismatches": mismatches,
    }


def audit_vetted_csv() -> dict:
    course_counts = Counter()
    mismatches = []
    total = 0
    with VETTED_CSV_PATH.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            total += 1
            ft = (row.get("food_type") or "").strip()
            c = (row.get("course") or "").strip()
            course_counts[c] += 1
            raw = raw_course_from_tags([ft], c)
            expected = raw_course_from_tags([ft], None)
            if raw != expected and len(mismatches) < 20:
                mismatches.append({"dish_id": row["dish_id"], "food_type": ft, "course": c})
    return {"totalRows": total, "courseBreakdown": dict(course_counts), "tagVsCourseMismatches": mismatches}


def audit_staging_sample() -> dict:
    env = STAGING_ENV_PATH.read_text(encoding="utf-8")
    url_m = re.search(r"^EXPO_PUBLIC_SUPABASE_URL=(.+)$", env, re.M)
    key_m = re.search(r"^EXPO_PUBLIC_SUPABASE_ANON_KEY=(.+)$", env, re.M)
    if not url_m or not key_m:
        return {"error": "missing staging env"}
    url = url_m.group(1).strip()
    key = key_m.group(1).strip()

    def call(body: dict) -> list[dict]:
        req = urllib.request.Request(
            f"{url}/rest/v1/rpc/catalog_raw_dishes_page",
            data=json.dumps(body).encode("utf-8"),
            headers={
                "apikey": key,
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8")).get("items", [])

    items = (
        call({"p_lat": 1.3404, "p_lng": 103.7090, "p_radius_meters": 3000, "p_sort": "quality", "p_limit": 50})
        + call({"p_lat": 1.3404, "p_lng": 103.7090, "p_radius_meters": 3000, "p_max_price": 7.99, "p_sort": "quality", "p_limit": 50})
        + call({"p_lat": 1.3404, "p_lng": 103.7090, "p_radius_meters": 3000, "p_building_types": ["hawker_centre", "coffeeshop", "food_court"], "p_sort": "quality", "p_limit": 50})
    )
    seen = set()
    unique_items = []
    for it in items:
        if it["id"] not in seen:
            seen.add(it["id"])
            unique_items.append(it)

    mismatches = []
    repaired_courses = Counter()
    raw_courses = Counter()
    for it in unique_items:
        tags = it.get("cuisine_tags") or []
        raw_c = raw_course_from_tags(tags)
        exp_c = classify_expected_course(it["name"], it.get("venue_name", ""), tags)
        raw_courses[raw_c] += 1
        repaired_courses[exp_c] += 1
        if raw_c != exp_c:
            mismatches.append({
                "name": it["name"],
                "venue": it.get("venue_name"),
                "dbTags": tags,
                "rawCourse": raw_c,
                "repairedCourse": exp_c,
            })

    return {
        "totalSampled": len(unique_items),
        "rawCourseCounts": dict(raw_courses),
        "repairedCourseCounts": dict(repaired_courses),
        "mismatchCount": len(mismatches),
        "mismatches": mismatches,
    }


def main() -> None:
    report = {
        "excelCatalog": audit_excel_catalog(),
        "vettedCsv": audit_vetted_csv(),
        "stagingSample": audit_staging_sample(),
    }
    REPORT_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
