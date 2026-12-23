#!/usr/bin/env python3
"""Deterministic Track-A backfill for Hungry dishes:
- 6-axis taste vectors (public.dish_taste_vectors)
- food_type, food_category, course, taste_tags (public.dishes)

Strictly non-random, source-attributed, and read-safe:
- Never modifies image_url, media_rights_status, media_approved_for_display,
  price, or description.
- Never overwrites existing populated food_type/food_category/course/taste_tags
  or existing high-confidence dish_taste_vectors.
- Reuses scripts/dish_taxonomy.py, data/taste-backfill/all-singapore/upsert.sql,
  and an exact port of normalizeDishArchetype / applyDishModifierDeltas /
  validateAndSanitizeTasteTag from supabase/functions/_shared/tasteTagging.ts.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts"))
from dish_taxonomy import lookup_dish_taxonomy  # noqa: E402

TASTE_AXES = ("sweet", "spicy", "sour", "salty", "rich", "aromatic")
GOOD_SOURCES = {"manual_llm_batch_v2", "manual_llm_pack_20261223", "claude_tagging_v1"}

# Exact port of supabase/functions/_shared/tasteTagging.ts
MODIFIER_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("extra_spicy", re.compile(r"\b(extra\s+spicy|super\s+spicy|fiery|da\s*la)\b", re.I)),
    ("mala", re.compile(r"\b(mala|ma\s*la|numbing)\b", re.I)),
    ("spicy", re.compile(r"\b(spicy|chili|chilli|sambal|tom\s*yum|peppery|arrabbiata)\b", re.I)),
    ("salted_egg", re.compile(r"\b(salted\s+egg)\b", re.I)),
    ("cheese", re.compile(r"\b(cheese|cheesy|mozzarella|cheddar|parmesan|nacho)\b", re.I)),
    ("creamy", re.compile(r"\b(creamy|carbonara|alfredo|butter\s+milk)\b", re.I)),
    ("truffle", re.compile(r"\b(truffle)\b", re.I)),
    ("teriyaki", re.compile(r"\b(teriyaki)\b", re.I)),
    ("less_sugar", re.compile(r"\b(kosong|siu\s*dai|less\s+sugar|zero\s+sugar|unsweetened)\b", re.I)),
    ("sweet", re.compile(r"\b(honey|caramel|chocolate|matcha|brown\s+sugar|gula\s+melaka)\b", re.I)),
    ("iced", re.compile(r"\b(iced|ice|peng|cold)\b", re.I)),
    ("dry", re.compile(r"\b(dry|tossed)\b", re.I)),
    ("soup", re.compile(r"\b(soup|broth|clear)\b", re.I)),
    ("fried", re.compile(r"\b(fried|crispy|deep\s*fried|tempura|katsu|karaage)\b", re.I)),
    ("steamed", re.compile(r"\b(steamed|poached)\b", re.I)),
)

MODIFIER_DELTAS: dict[str, dict[str, float]] = {
    "extra_spicy": {"spicy": 2.5, "aromatic": 0.5},
    "mala": {"spicy": 3.0, "salty": 1.0, "rich": 1.0, "aromatic": 1.5},
    "spicy": {"spicy": 1.5, "aromatic": 0.5},
    "salted_egg": {"salty": 1.5, "rich": 2.0, "sweet": 1.0},
    "cheese": {"rich": 2.0, "salty": 1.0},
    "creamy": {"rich": 2.0, "sweet": 0.5},
    "truffle": {"aromatic": 2.5, "rich": 1.0},
    "teriyaki": {"sweet": 2.0, "salty": 1.0},
    "less_sugar": {"sweet": -2.5},
    "sweet": {"sweet": 1.5},
    "iced": {"aromatic": -0.5},
    "dry": {"sour": 1.0, "rich": 1.0, "salty": 0.5},
    "soup": {"rich": -0.5, "spicy": -0.5},
    "fried": {"rich": 1.5, "aromatic": 0.5},
    "steamed": {"rich": -1.5, "salty": -0.5},
}

DESSERT_NAME_RE = re.compile(
    r"\b(ice\s*cream|sundae|gelato|sorbet|cake|tart|brownie|cookie|waffle|pancake|"
    r"chendol|cendol|bingsu|pudding|tau\s*huay|beancurd|mousse|donut|doughnut|churro|"
    r"tiramisu|macaron|pastry|sweet\s*soup|cheng\s*tng|bo\s*bo\s*cha\s*cha|pulut\s*hitam|"
    r"tang\s*yuan|ah\s*balling)\b",
    re.I,
)
DESSERT_SAVORY_EXCEPTION_RE = re.compile(
    r"\b(salted\s*egg|salted\s*caramel|sea\s*salt|chili|chilli|cheese|mala|savou?ry|"
    r"chicken|pork|beef)\b",
    re.I,
)
DESSERT_GINGER_RE = re.compile(r"\bginger\b", re.I)
CLEAR_SOUP_RE = re.compile(
    r"\b(clear\s+.*soup|sliced\s+fish\s+soup|fish\s+soup|double\s*boiled|herbal\s+soup|buddha\s+jumps)\b",
    re.I,
)
SPICY_EXCEPTION_RE = re.compile(
    r"\b(tom\s*yum|mala|spicy|chili|chilli|pepper|curry|assam|laksa)\b",
    re.I,
)

BRACKETS_RE = re.compile(r"\[[^\]]*\]|\([^)]*\)")
NOISE_WORDS_RE = re.compile(
    r"\b(set\s*[a-z0-9]+|combo|value\s*meal|promo|special|signature|homemade|authentic)\b",
    re.I,
)
SIZE_WORDS_RE = re.compile(
    r"\b(\d+\s*(pc|pcs|pieces?|g|kg|ml|l)|regular|large|small|medium|xl|upsize)\b",
    re.I,
)
NON_ALNUM_RE = re.compile(r"[^a-z0-9\s&'-]+")
WS_RE = re.compile(r"\s+")
EXACT_NORM_RE = re.compile(r"[^a-z0-9]+")


def round_half(val: float) -> float:
    clamped = min(10.0, max(0.0, val))
    return round(clamped * 2.0) / 2.0


def exact_norm(name: str) -> str:
    return EXACT_NORM_RE.sub(" ", (name or "").lower()).strip()


def normalize_archetype(name: str) -> tuple[str, tuple[str, ...]]:
    raw = (name or "").strip()
    modifiers = tuple(mod for mod, pat in MODIFIER_PATTERNS if pat.search(raw))
    cleaned = raw.lower()
    cleaned = BRACKETS_RE.sub(" ", cleaned)
    cleaned = NOISE_WORDS_RE.sub(" ", cleaned)
    cleaned = SIZE_WORDS_RE.sub(" ", cleaned)
    cleaned = NON_ALNUM_RE.sub(" ", cleaned)
    cleaned = WS_RE.sub(" ", cleaned).strip()
    if not cleaned:
        cleaned = raw.lower().strip()
    return cleaned, modifiers


def apply_modifier_deltas(base: tuple[float, ...], modifiers: tuple[str, ...]) -> tuple[float, ...]:
    vals = list(base)
    has_strong_spice = "extra_spicy" in modifiers or "mala" in modifiers
    for mod in modifiers:
        if mod == "spicy" and has_strong_spice:
            continue
        delta = MODIFIER_DELTAS.get(mod)
        if not delta:
            continue
        for idx, axis in enumerate(TASTE_AXES):
            if axis in delta:
                vals[idx] = round_half(vals[idx] + delta[axis])
    return tuple(vals)


def sanitize_vector(
    name: str, food_category: str, scores: tuple[float, ...], confidence: float
) -> tuple[tuple[float, ...], float]:
    sweet, spicy, sour, salty, rich, aromatic = (round_half(v) for v in scores)
    conf = min(1.0, max(0.0, confidence))
    adjusted = False
    cat = (food_category or "").lower()
    is_dessert = bool(DESSERT_NAME_RE.search(name)) or (
        "dessert" in cat and not DESSERT_SAVORY_EXCEPTION_RE.search(name)
    )
    if is_dessert and not DESSERT_SAVORY_EXCEPTION_RE.search(name):
        max_spice = 3.5 if DESSERT_GINGER_RE.search(name) else 1.5
        if spicy > max_spice:
            spicy = 2.5 if DESSERT_GINGER_RE.search(name) else 0.0
            adjusted = True
        if salty > 3.5:
            salty = 1.5
            adjusted = True
    if CLEAR_SOUP_RE.search(name) and not SPICY_EXCEPTION_RE.search(name):
        if spicy > 2.5:
            spicy = 1.0
            adjusted = True
    if adjusted:
        conf = min(conf, 0.72)
    return (sweet, spicy, sour, salty, rich, aromatic), round(conf, 3)


def derive_taste_tags(scores: tuple[float, ...], taxonomy_tags: tuple[str, ...] | None = None) -> list[str]:
    if taxonomy_tags:
        return list(taxonomy_tags)[:3]
    sweet, spicy, sour, salty, rich, aromatic = scores
    candidates: list[tuple[float, str]] = []
    if spicy >= 6.0:
        candidates.append((spicy + 1.0, "Spicy"))
    if sweet >= 6.5:
        candidates.append((sweet + 0.5, "Sweet"))
    if sour >= 5.5:
        candidates.append((sour + 0.5, "Tangy"))
    if salty >= 5.5:
        candidates.append((salty, "Savoury"))
    if rich >= 7.0:
        candidates.append((rich - 0.2, "Rich"))
    if aromatic >= 7.0:
        candidates.append((aromatic - 0.3, "Aromatic"))
    if not candidates:
        if rich <= 3.5 and spicy <= 2.5 and sweet <= 4.0:
            return ["Light", "Balanced"]
        return ["Balanced"]
    candidates.sort(key=lambda x: x[0], reverse=True)
    return [tag for _, tag in candidates[:3]]


# Canonical mapping from scripts/dish_taxonomy.py entries to DB vocabulary
TAXONOMY_TO_DB_TYPE: dict[str, tuple[str, str, str]] = {
    "Hainanese Chicken Rice": ("Chicken Rice", "Rice", "Main"),
    "Nasi Lemak": ("Nasi Lemak", "Rice", "Main"),
    "Laksa": ("Laksa", "Noodles", "Main"),
    "Char Kway Teow": ("Char Kway Teow", "Noodles", "Main"),
    "Hokkien Mee": ("Hokkien Mee", "Noodles", "Main"),
    "Bak Chor Mee": ("Bak Chor Mee", "Noodles", "Main"),
    "Wanton Mee": ("Wanton Mee", "Noodles", "Main"),
    "Fishball Noodles": ("Fishball Noodles", "Noodles", "Main"),
    "Mee Rebus": ("Mee Rebus", "Noodles", "Main"),
    "Mee Siam": ("Mee Siam", "Noodles", "Main"),
    "Mee Soto": ("Mee Soto", "Noodles", "Main"),
    "Mee Goreng": ("Mee Goreng", "Noodles", "Main"),
    "Roti Prata": ("Roti Prata", "Local Favourites", "Main"),
    "Nasi Briyani": ("Biryani", "Rice", "Main"),
    "Nasi Padang": ("Nasi Padang & Malay", "Rice", "Main"),
    "Economy Rice": ("Economy Rice", "Rice", "Main"),
    "Hainanese Curry Rice": ("Curry Rice", "Rice", "Main"),
    "Yong Tau Foo": ("Yong Tau Foo", "Soups & Hotpot", "Main"),
    "Fish Soup": ("Fish Soup", "Soups & Hotpot", "Main"),
    "Bak Kut Teh": ("Bak Kut Teh", "Soups & Hotpot", "Main"),
    "Kway Chap": ("Kway Chap", "Soups & Hotpot", "Main"),
    "Lor Mee": ("Lor Mee", "Noodles", "Main"),
    "Prawn Noodles": ("Prawn Noodles", "Noodles", "Main"),
    "Ban Mian": ("Ban Mian", "Noodles", "Main"),
    "Curry Chicken": ("Chicken Dishes", "Mains", "Main"),
    "Satay": ("Satay", "Local Favourites", "Main"),
    "Sambal Stingray": ("Seafood Dishes", "Mains", "Main"),
    "Chilli Crab": ("Crab & Lobster", "Local Favourites", "Main"),
    "Black Pepper Crab": ("Crab & Lobster", "Local Favourites", "Main"),
    "Oyster Omelette": ("Oyster Omelette", "Local Favourites", "Main"),
    "Chai Tow Kway": ("Carrot Cake (Chai Tow Kway)", "Local Favourites", "Main"),
    "Kaya Toast": ("Kaya Toast", "Local Favourites", "Main"),
    "Kopi": ("Kopi & Teh", "Drinks", "Drink"),
    "Teh Tarik": ("Kopi & Teh", "Drinks", "Drink"),
    "Milo Dinosaur": ("Milk & Chocolate Drinks", "Drinks", "Drink"),
    "Bubble Tea": ("Bubble Tea", "Drinks", "Drink"),
    "Ice Kachang": ("Local Desserts", "Bakery & Desserts", "Dessert & bakery"),
    "Chendol": ("Local Desserts", "Bakery & Desserts", "Dessert & bakery"),
    "Tau Huay": ("Local Desserts", "Bakery & Desserts", "Dessert & bakery"),
    "Min Jiang Kueh": ("Kueh", "Local Favourites", "Dessert & bakery"),
    "Dim Sum": ("Dim Sum & Bao", "Local Favourites", "Main"),
    "Dumplings": ("Dumplings", "Local Favourites", "Main"),
    "Fried Rice": ("Fried Rice", "Rice", "Main"),
    "Claypot Rice": ("Claypot", "Rice", "Main"),
    "Congee": ("Porridge", "Rice", "Main"),
    "Murtabak": ("Murtabak", "Local Favourites", "Main"),
    "Tandoori Chicken": ("Indian Curry & Naan", "Asian", "Main"),
    "Butter Chicken": ("Indian Curry & Naan", "Asian", "Main"),
    "Masala Dosa": ("Thosai", "Local Favourites", "Main"),
    "Bibimbap": ("Korean", "Asian", "Main"),
    "Bulgogi": ("Korean", "Asian", "Main"),
    "Korean Fried Chicken": ("Fried Chicken", "Western", "Main"),
    "Sushi": ("Sushi & Sashimi", "Asian", "Main"),
    "Sashimi": ("Sushi & Sashimi", "Asian", "Main"),
    "Ramen": ("Ramen", "Noodles", "Main"),
    "Udon": ("Udon & Soba", "Noodles", "Main"),
    "Tempura": ("Japanese Dishes", "Asian", "Main"),
    "Tonkatsu": ("Japanese Dishes", "Asian", "Main"),
    "Donburi": ("Donburi & Rice Bowls", "Rice", "Main"),
    "Teriyaki Chicken": ("Japanese Dishes", "Asian", "Main"),
    "Thai Green Curry": ("Thai", "Asian", "Main"),
    "Tom Yum": ("Tom Yum", "Soups & Hotpot", "Main"),
    "Pad Thai": ("Pad Thai", "Noodles", "Main"),
    "Mango Sticky Rice": ("Local Desserts", "Bakery & Desserts", "Dessert & bakery"),
    "Pho": ("Pho", "Noodles", "Main"),
    "Banh Mi": ("Sandwiches & Wraps", "Western", "Main"),
    "Beef Noodles": ("Beef Noodles", "Noodles", "Main"),
    "Burger": ("Burgers", "Western", "Main"),
    "Pizza": ("Pizza", "Western", "Main"),
    "Pasta": ("Pasta", "Western", "Main"),
    "Fish and Chips": ("Fish & Chips", "Western", "Main"),
    "Steak": ("Steak & Grill", "Western", "Main"),
    "Waffles": ("Waffles & Pancakes", "Bakery & Desserts", "Dessert & bakery"),
    "Pancakes": ("Waffles & Pancakes", "Bakery & Desserts", "Dessert & bakery"),
    "Cheesecake": ("Cakes & Tarts", "Bakery & Desserts", "Dessert & bakery"),
    "Chocolate Cake": ("Cakes & Tarts", "Bakery & Desserts", "Dessert & bakery"),
}

# Ordered deterministic keyword rules (specific -> general) matching DB's exact vocabulary
KEYWORD_TAXONOMY_RULES: tuple[tuple[re.Pattern[str], str, str, str], ...] = (
    # Drinks
    (re.compile(r"\b(boba|pearl\s+milk\s+tea|bubble\s+tea|brown\s+sugar\s+milk|macchiato|cheese\s+foam|cheezho|fragrant\s+tea|oolong\s+milk|jasmine\s+milk|da\s+hong\s+pao|tie\s+guan\s+yin)\b", re.I), "Bubble Tea", "Drinks", "Drink"),
    (re.compile(r"\b(kopi|teh\s+o|teh\s+c|teh\s+peng|teh\s+tarik|teh\s+halia|yuan\s+yang|cham)\b", re.I), "Kopi & Teh", "Drinks", "Drink"),
    (re.compile(r"\b(espresso|americano|latte|cappuccino|mocha|flat\s+white|cold\s+brew|macchiato|affogato|cortado|long\s+black|coffee)\b", re.I), "Coffee", "Drinks", "Drink"),
    (re.compile(r"\b(smoothie|milkshake|juice|lemonade|lime\s+juice|orange\s+juice|apple\s+juice|watermelon\s+juice|sugarcane|coconut\s+shake|bandung|calamansi|barley|aloe\s+vera)\b", re.I), "Juices & Smoothies", "Drinks", "Drink"),
    (re.compile(r"\b(milo|horlicks|ovaltine|chocolate\s+drink|hot\s+chocolate|iced\s+chocolate|matcha|hojicha|soy\s+milk|soya\s+milk|fresh\s+milk|milk)\b", re.I), "Milk & Chocolate Drinks", "Drinks", "Drink"),
    (re.compile(r"\b(beer|wine|sake|soju|cocktail|whisky|whiskey|vodka|gin|rum|cider|heineken|tiger\s+beer|asahi|sapporo|kirin|carlsberg)\b", re.I), "Alcoholic Drinks", "Drinks", "Drink"),
    (re.compile(r"\b(green\s+tea|black\s+tea|oolong|jasmine\s+tea|pu\s*er|earl\s+grey|chamomile|peppermint|hibiscus|chrysanthemum|lemon\s+tea|peach\s+tea|lychee\s+tea|iced\s+tea|tea\s+bag|\btea\b)\b", re.I), "Tea", "Drinks", "Drink"),
    (re.compile(r"\b(coke|coca[- ]cola|pepsi|sprite|fanta|7\s*up|root\s+beer|mountain\s+dew|ginger\s+ale|tonic|sparkling\s+water|mineral\s+water|bottled\s+water|soda|100\s*plus|pocari|pokka|ribena|soft\s+drink|mineral)\b", re.I), "Soft Drinks & Water", "Drinks", "Drink"),
    # Bakery & Desserts
    (re.compile(r"\b(ice\s*cream|gelato|sorbet|sundae|soft\s*serve|bingsu|froyo|frozen\s+yogurt|mcflurry)\b", re.I), "Ice Cream", "Bakery & Desserts", "Dessert & bakery"),
    (re.compile(r"\b(donut|doughnut|churro|churros)\b", re.I), "Donuts & Churros", "Bakery & Desserts", "Dessert & bakery"),
    (re.compile(r"\b(waffle|pancake|crepe|french\s+toast)\b", re.I), "Waffles & Pancakes", "Bakery & Desserts", "Dessert & bakery"),
    (re.compile(r"\b(cookie|biscuit|macaron|brownie|blondie|madeleine|financier|shortbread)\b", re.I), "Cookies & Biscuits", "Bakery & Desserts", "Dessert & bakery"),
    (re.compile(r"\b(cake|cheesecake|tiramisu|mille\s*crepe|tart|mousse|gateau|swiss\s+roll|choux|eclair|cupcake|pound\s+cake|chiffon|sponge|torte|fondant|shortcake|black\s*forest)\b", re.I), "Cakes & Tarts", "Bakery & Desserts", "Dessert & bakery"),
    (re.compile(r"\b(croissant|brioche|baguette|sourdough|bagel|ciabatta|danish|muffin|scone|bun|bread|toast|focaccia|pastry|pain\s+au|pretzel|roll|loaf)\b", re.I), "Bread & Pastries", "Bakery & Desserts", "Dessert & bakery"),
    (re.compile(r"\b(kueh|ondeh|ang\s+ku|putu\s+piring|pandan\s+cake|min\s+jiang|huat\s+kueh|chwee\s+kueh)\b", re.I), "Kueh", "Local Favourites", "Dessert & bakery"),
    (re.compile(r"\b(tau\s*huay|chendol|cendol|ice\s+kachang|cheng\s+tng|pulut\s+hitam|bo\s+bo\s+cha\s+cha|tang\s+yuan|ah\s+balling|orh\s+nee|yam\s+paste|mango\s+sago|bird'?s\s+nest|dessert|pudding|jelly)\b", re.I), "Local Desserts", "Bakery & Desserts", "Dessert & bakery"),
    # Sets & Bundles
    (re.compile(r"\b(combo|bundle|platter|family\s+meal|feast|party\s+pack|value\s+meal|meal\s+for\s+\d|set\s+[a-z0-9]|bento\s+set|buddy\s+meal)\b", re.I), "Set Meals & Bundles", "Sets & Bundles", "Main"),
    # Western
    (re.compile(r"\b(sub|sandwich|wrap|panini|melt|quesadilla|burrito|taco|club\s+sandwich|blt|tuna\s+mayo|egg\s+mayo)\b", re.I), "Sandwiches & Wraps", "Western", "Main"),
    (re.compile(r"\b(burger|whopper|big\s+mac|mcchicken|mcspicy|cheeseburger|slider|patty)\b", re.I), "Burgers", "Western", "Main"),
    (re.compile(r"\b(pizza|calzone|margherita|pepperoni)\b", re.I), "Pizza", "Western", "Main"),
    (re.compile(r"\b(pasta|spaghetti|penne|fettuccine|linguine|carbonara|bolognese|aglio\s+olio|alfredo|lasagna|lasagne|ravioli|risotto|mac\s*&\s*cheese|mac\s+and\s+cheese)\b", re.I), "Pasta", "Western", "Main"),
    (re.compile(r"\b(hot\s*dog|sausage|frankfurter|bratwurst|corn\s+dog)\b", re.I), "Hot Dogs & Sausages", "Western", "Main"),
    (re.compile(r"\b(fries|french\s+fries|tater\s+tots|onion\s+rings|coleslaw|mashed\s+potato|whipped\s+potato|hash\s*brown|wedges|nuggets|popcorn\s+chicken|cheese\s+fries)\b", re.I), "Fries & Sides", "Western", "Side"),
    (re.compile(r"\b(steak|ribeye|sirloin|tenderloin|striploin|wagyu|lamb\s+chop|pork\s+chop|chicken\s+chop|grilled\s+chicken|bbq\s+ribs)\b", re.I), "Steak & Grill", "Western", "Main"),
    (re.compile(r"\b(fish\s*&\s*chips|fish\s+and\s+chips)\b", re.I), "Fish & Chips", "Western", "Main"),
    (re.compile(r"\b(fried\s+chicken|chicken\s+wing|wings|drumstick|karaage|katsu\s+chicken|chickenjoy|mccrispy|tender|tenders|cutlet)\b", re.I), "Fried Chicken", "Western", "Main"),
    (re.compile(r"\b(salad|caesar|poke\s+bowl|acai|grain\s+bowl|quinoa)\b", re.I), "Salads & Bowls", "Western", "Main"),
    (re.compile(r"\b(nachos|fajita|tacos|enchilada|chimichanga|guacamole|salsa)\b", re.I), "Mexican", "Western", "Main"),
    # Rice & Noodles & Local
    (re.compile(r"\b(laksa)\b", re.I), "Laksa", "Noodles", "Main"),
    (re.compile(r"\b(nasi\s+lemak)\b", re.I), "Nasi Lemak", "Rice", "Main"),
    (re.compile(r"\b(chicken\s+rice|roasted\s+chicken\s+rice|steamed\s+chicken\s+rice)\b", re.I), "Chicken Rice", "Rice", "Main"),
    (re.compile(r"\b(duck\s+rice)\b", re.I), "Duck Rice", "Rice", "Main"),
    (re.compile(r"\b(char\s+siew|roast\s+pork|siew\s+yok|sio\s+bak|roast\s+duck)\b", re.I), "Char Siew & Roast Meat", "Rice", "Main"),
    (re.compile(r"\b(curry\s+rice)\b", re.I), "Curry Rice", "Rice", "Main"),
    (re.compile(r"\b(fried\s+rice|nasi\s+goreng|yang\s*zhou)\b", re.I), "Fried Rice", "Rice", "Main"),
    (re.compile(r"\b(porridge|congee|jook|bubur)\b", re.I), "Porridge", "Rice", "Main"),
    (re.compile(r"\b(biryani|briyani|beriyani)\b", re.I), "Biryani", "Rice", "Main"),
    (re.compile(r"\b(donburi|oyakodon|gyudon|katsudon|unadon|tendon|chirashi|rice\s+bowl|bibimbap)\b", re.I), "Donburi & Rice Bowls", "Rice", "Main"),
    (re.compile(r"\b(bento)\b", re.I), "Bento", "Rice", "Main"),
    (re.compile(r"\b(nasi\s+padang|nasi\s+campur|rendang|lontong|ketupat)\b", re.I), "Nasi Padang & Malay", "Rice", "Main"),
    (re.compile(r"\b(claypot)\b", re.I), "Claypot", "Rice", "Main"),
    (re.compile(r"\b(bak\s+chor\s+mee|minced\s+meat\s+noodle|minced\s+pork\s+noodle)\b", re.I), "Bak Chor Mee", "Noodles", "Main"),
    (re.compile(r"\b(wanton\s+mee|wonton\s+mee|wanton\s+noodle|wonton\s+noodle)\b", re.I), "Wanton Mee", "Noodles", "Main"),
    (re.compile(r"\b(hokkien\s+mee)\b", re.I), "Hokkien Mee", "Noodles", "Main"),
    (re.compile(r"\b(char\s+kway\s+teow|char\s+kuay\s+teow|fried\s+kway\s+teow)\b", re.I), "Char Kway Teow", "Noodles", "Main"),
    (re.compile(r"\b(hor\s+fun|beef\s+hor\s+fun|wat\s+tan)\b", re.I), "Hor Fun", "Noodles", "Main"),
    (re.compile(r"\b(bee\s+hoon|vermicelli|meehoon|xing\s+zhou)\b", re.I), "Bee Hoon", "Noodles", "Main"),
    (re.compile(r"\b(mee\s+siam)\b", re.I), "Mee Siam", "Noodles", "Main"),
    (re.compile(r"\b(mee\s+rebus)\b", re.I), "Mee Rebus", "Noodles", "Main"),
    (re.compile(r"\b(mee\s+goreng|maggi\s+goreng|mi\s+goreng)\b", re.I), "Mee Goreng", "Noodles", "Main"),
    (re.compile(r"\b(mee\s+soto|soto\s+ayam)\b", re.I), "Mee Soto", "Noodles", "Main"),
    (re.compile(r"\b(prawn\s+mee|prawn\s+noodle|hae\s+mee|har\s+mee)\b", re.I), "Prawn Noodles", "Noodles", "Main"),
    (re.compile(r"\b(lor\s+mee)\b", re.I), "Lor Mee", "Noodles", "Main"),
    (re.compile(r"\b(fish\s*ball\s+noodle|fishball\s+mee)\b", re.I), "Fishball Noodles", "Noodles", "Main"),
    (re.compile(r"\b(ban\s+mian|mee\s+hoon\s+kueh|u\s+mian)\b", re.I), "Ban Mian", "Noodles", "Main"),
    (re.compile(r"\b(beef\s+noodle)\b", re.I), "Beef Noodles", "Noodles", "Main"),
    (re.compile(r"\b(ramen|tonkotsu|tsukemen)\b", re.I), "Ramen", "Noodles", "Main"),
    (re.compile(r"\b(udon|soba)\b", re.I), "Udon & Soba", "Noodles", "Main"),
    (re.compile(r"\b(pad\s+thai|kway\s+teow|kuay\s+teow)\b", re.I), "Pad Thai", "Noodles", "Main"),
    (re.compile(r"\b(pho)\b", re.I), "Pho", "Noodles", "Main"),
    (re.compile(r"\b(noodle|noodles|mee|la\s+mian|zhajiangmian|glass\s+noodle|tang\s+hoon)\b", re.I), "Noodles (Other)", "Noodles", "Main"),
    # Soups & Hotpot
    (re.compile(r"\b(mala|ma\s*la)\b", re.I), "Mala", "Soups & Hotpot", "Main"),
    (re.compile(r"\b(bak\s+kut\s+teh)\b", re.I), "Bak Kut Teh", "Soups & Hotpot", "Main"),
    (re.compile(r"\b(yong\s+tau\s+foo|yong\s+tofu)\b", re.I), "Yong Tau Foo", "Soups & Hotpot", "Main"),
    (re.compile(r"\b(fish\s+soup)\b", re.I), "Fish Soup", "Soups & Hotpot", "Main"),
    (re.compile(r"\b(tom\s*yum|tom\s*yam)\b", re.I), "Tom Yum", "Soups & Hotpot", "Main"),
    (re.compile(r"\b(hotpot|steamboat|shabu|sukiyaki)\b", re.I), "Hotpot & Steamboat", "Soups & Hotpot", "Main"),
    (re.compile(r"\b(soup|broth|stew|chowder|bisque)\b", re.I), "Soups", "Soups & Hotpot", "Main"),
    # Local / Asian specialties
    (re.compile(r"\b(roti\s+prata|prata|roti\s+canai|roti\s+john|roti\s+tissue)\b", re.I), "Roti Prata", "Local Favourites", "Main"),
    (re.compile(r"\b(murtabak|martabak)\b", re.I), "Murtabak", "Local Favourites", "Main"),
    (re.compile(r"\b(thosai|dosai|dosa|idli|vadai|appam|uttapam)\b", re.I), "Thosai", "Local Favourites", "Main"),
    (re.compile(r"\b(naan|masala|tikka|tandoori|paneer|dal|dhal|chapati|paratha|curry\s+fish|butter\s+chicken|palak|vindaloo|korma|samosa|pakora|papadum)\b", re.I), "Indian Curry & Naan", "Asian", "Main"),
    (re.compile(r"\b(sushi|sashimi|maki|nigiri|temaki|onigiri|handroll|hand\s+roll)\b", re.I), "Sushi & Sashimi", "Asian", "Main"),
    (re.compile(r"\b(takoyaki|okonomiyaki|yakitori|teriyaki|tempura|gyoza|edamame|tonkatsu|agedashi|unagi|bentou)\b", re.I), "Japanese Dishes", "Asian", "Main"),
    (re.compile(r"\b(kimchi|bulgogi|tteokbokki|japchae|jjigae|ramyeon|kimbap|gimbap|samgyeopsal|budae)\b", re.I), "Korean", "Asian", "Main"),
    (re.compile(r"\b(kebab|shawarma|falafel|hummus|pita|baklava|biryani|kofta|doner)\b", re.I), "Kebab & Middle Eastern", "Asian", "Main"),
    (re.compile(r"\b(dim\s+sum|siew\s+mai|siu\s+mai|har\s+gow|char\s+siew\s+bao|pau|bao|xiao\s+long\s+bao|xlb|lo\s+mai\s+gai|lor\s+mai\s+gai)\b", re.I), "Dim Sum & Bao", "Local Favourites", "Main"),
    (re.compile(r"\b(chee\s+cheong\s+fun|rice\s+roll)\b", re.I), "Chee Cheong Fun", "Local Favourites", "Main"),
    (re.compile(r"\b(dumpling|jiaozi|guo\s+tie|potsticker|wanton|wonton)\b", re.I), "Dumplings", "Local Favourites", "Main"),
    (re.compile(r"\b(curry\s+puff|epok\s+epok)\b", re.I), "Curry Puff", "Local Favourites", "Side"),
    (re.compile(r"\b(popiah|spring\s+roll)\b", re.I), "Popiah", "Local Favourites", "Side"),
    (re.compile(r"\b(otah|otak)\b", re.I), "Otah", "Local Favourites", "Side"),
    (re.compile(r"\b(satay)\b", re.I), "Satay", "Local Favourites", "Main"),
    (re.compile(r"\b(rojak)\b", re.I), "Rojak", "Local Favourites", "Side"),
    (re.compile(r"\b(ayam\s+penyet|ayam\s+bakar|ikan\s+bakar|gado\s+gado|tahu\s+telur|sambal\s+belacan)\b", re.I), "Ayam Penyet & Indonesian", "Local Favourites", "Main"),
    (re.compile(r"\b(crab|lobster)\b", re.I), "Crab & Lobster", "Local Favourites", "Main"),
    (re.compile(r"\b(oyster\s+omelette|orh\s+luak)\b", re.I), "Oyster Omelette", "Local Favourites", "Main"),
    (re.compile(r"\b(carrot\s+cake|chai\s+tow\s+kway)\b", re.I), "Carrot Cake (Chai Tow Kway)", "Local Favourites", "Main"),
    (re.compile(r"\b(kaya\s+toast|half[- ]boiled\s+egg|soft[- ]boiled\s+egg)\b", re.I), "Kaya Toast", "Local Favourites", "Main"),
    (re.compile(r"\b(sauce|dip|dressing|sambal|chilli\s+oil|add[- ]on|extra\s+|topping|side\s+of)\b", re.I), "Sauces & Add-ons", "Snacks & Sides", "Side"),
    # Generic protein / dish mains
    (re.compile(r"\b(rice|nasi)\b", re.I), "Rice Dishes (Other)", "Rice", "Main"),
    (re.compile(r"\b(prawn|shrimp|squid|calamari|sotong|fish|salmon|cod|tuna|seabass|stingray|mussel|clam|lala|scallop|oyster|seafood|crabstick)\b", re.I), "Seafood Dishes", "Mains", "Main"),
    (re.compile(r"\b(chicken|ayam|duck|turkey)\b", re.I), "Chicken Dishes", "Mains", "Main"),
    (re.compile(r"\b(pork|bacon|ham|ribs|belly|siew\s+yok|char\s+siew)\b", re.I), "Pork Dishes", "Mains", "Main"),
    (re.compile(r"\b(beef|mutton|lamb|kambing|meatball|meat)\b", re.I), "Meat Dishes", "Mains", "Main"),
    (re.compile(r"\b(egg|omelette|omelet|tamago)\b", re.I), "Egg Dishes", "Mains", "Main"),
    (re.compile(r"\b(tofu|beancurd|tau\s*kwa|vegetable|veggie|broccoli|spinach|kailan|kang\s+kong|cabbage|mushroom|brinjal|eggplant|okra|lady\s*finger|bittergourd|lotus|corn|potato|pea|bean|salad)\b", re.I), "Vegetable Dishes", "Mains", "Main"),
    (re.compile(r"\b(cracker|keropok|chip|chips|crisp|snack|bite|bites|finger|finger\s+food|skewer|stick|roll|puff|ball|balls|cake)\b", re.I), "Snacks & Sides", "Snacks & Sides", "Side"),
)

SIDE_TYPES = {"Fries & Sides", "Sauces & Add-ons", "Snacks & Sides", "Curry Puff", "Popiah", "Otah", "Rojak"}
DESSERT_TYPES = {
    "Cakes & Tarts",
    "Bread & Pastries",
    "Cookies & Biscuits",
    "Desserts (Other)",
    "Donuts & Churros",
    "Ice Cream",
    "Local Desserts",
    "Waffles & Pancakes",
    "Kueh",
}
DRINK_TYPES = {
    "Alcoholic Drinks",
    "Bubble Tea",
    "Coffee",
    "Juices & Smoothies",
    "Kopi & Teh",
    "Milk & Chocolate Drinks",
    "Soft Drinks & Water",
    "Tea",
}


def infer_course(food_category: str, food_type: str) -> str:
    if food_category == "Drinks" or food_type in DRINK_TYPES:
        return "Drink"
    if food_category == "Bakery & Desserts" or food_type in DESSERT_TYPES:
        return "Dessert & bakery"
    if food_category == "Snacks & Sides" or food_type in SIDE_TYPES:
        return "Side"
    return "Main"


def load_upsert_sql(sql_path: Path) -> dict[str, tuple[tuple[float, ...], float, str]]:
    out: dict[str, tuple[tuple[float, ...], float, str]] = {}
    if not sql_path.exists():
        return out
    row_re = re.compile(
        r"^\s*\('([^']+)',\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*'([^']+)'"
    )
    with sql_path.open("r", encoding="utf-8") as f:
        for line in f:
            m = row_re.match(line)
            if not m:
                continue
            did = m.group(1)
            scores = tuple(float(m.group(i)) for i in range(2, 8))
            conf = float(m.group(8))
            src = m.group(9)
            out[did] = (scores, conf, src)
    return out


def pg_array(tags: list[str]) -> str:
    escaped = []
    for t in tags:
        clean = t.replace("\\", "\\\\").replace('"', '\\"').replace("\t", " ").replace("\n", " ")
        escaped.append(f'"{clean}"')
    return "{" + ",".join(escaped) + "}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--scratch", required=True)
    args = parser.parse_args()
    scratch = Path(args.scratch)

    dishes_path = scratch / "dishes.tsv"
    dtv_path = scratch / "dtv.tsv"
    upsert_sql_path = REPO_ROOT / "data/taste-backfill/all-singapore/upsert.sql"

    print(f"Loading existing upsert.sql from {upsert_sql_path}...")
    repo_vectors = load_upsert_sql(upsert_sql_path)
    print(f"  loaded {len(repo_vectors)} exact dish_id vectors from upsert.sql")

    print(f"Loading dtv.tsv from {dtv_path}...")
    db_dtv: dict[str, tuple[tuple[float, ...], float, str]] = {}
    with dtv_path.open("r", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 9:
                continue
            did = parts[0]
            scores = tuple(float(parts[i]) for i in range(1, 7))
            conf = float(parts[7])
            src = parts[8]
            db_dtv[did] = (scores, conf, src)
    print(f"  loaded {len(db_dtv)} existing dish_taste_vectors rows")

    print(f"Loading dishes.tsv from {dishes_path}...")
    dishes: list[tuple[str, str, str, str, str, bool, bool]] = []
    ft_cat_counts: dict[str, Counter[str]] = defaultdict(Counter)
    norm_tax_counts: dict[str, Counter[tuple[str, str]]] = defaultdict(Counter)
    arch_tax_counts: dict[str, Counter[tuple[str, str]]] = defaultdict(Counter)
    exact_vec_samples: dict[str, list[tuple[float, ...]]] = defaultdict(list)
    arch_vec_unmod: dict[str, list[tuple[float, ...]]] = defaultdict(list)
    arch_vec_any: dict[str, list[tuple[float, ...]]] = defaultdict(list)

    before_stats = Counter()
    with dishes_path.open("r", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 7:
                continue
            did, name, ft, fc, course, has_tt_s, is_active_s = parts[:7]
            ft = ft.strip()
            fc = fc.strip()
            course = course.strip()
            has_tt = has_tt_s == "1"
            is_active = is_active_s == "1"
            dishes.append((did, name, ft, fc, course, has_tt, is_active))

            before_stats["total"] += 1
            if is_active:
                before_stats["active"] += 1
            if ft:
                before_stats["food_type"] += 1
            if fc:
                before_stats["food_category"] += 1
            if course:
                before_stats["course"] += 1
            if has_tt:
                before_stats["taste_tags"] += 1

            en = exact_norm(name)
            arch_key, mods = normalize_archetype(name)

            if ft and fc:
                ft_cat_counts[ft][fc] += 1
                if len(en) >= 2:
                    norm_tax_counts[en][(ft, fc)] += 1
                if len(arch_key) >= 2:
                    arch_tax_counts[arch_key][(ft, fc)] += 1

            dtv = db_dtv.get(did)
            if dtv is not None:
                scores, conf, src = dtv
                if src in GOOD_SOURCES and conf >= 0.7:
                    before_stats["good_dtv"] += 1
                    if len(en) >= 2:
                        exact_vec_samples[en].append(scores)
                    if len(arch_key) >= 2:
                        if not mods:
                            arch_vec_unmod[arch_key].append(scores)
                        else:
                            arch_vec_any[arch_key].append(scores)
                else:
                    before_stats["weak_dtv"] += 1
            else:
                before_stats["missing_dtv"] += 1

    ft_to_cat: dict[str, str] = {
        ft: cnt.most_common(1)[0][0] for ft, cnt in ft_cat_counts.items()
    }
    norm_to_tax: dict[str, tuple[str, str]] = {
        k: cnt.most_common(1)[0][0] for k, cnt in norm_tax_counts.items()
    }
    arch_to_tax: dict[str, tuple[str, str]] = {
        k: cnt.most_common(1)[0][0] for k, cnt in arch_tax_counts.items()
    }

    def median_vec(samples: list[tuple[float, ...]]) -> tuple[float, ...]:
        if len(samples) == 1:
            return tuple(round_half(v) for v in samples[0])
        return tuple(round_half(statistics.median(s[i] for s in samples)) for i in range(6))

    exact_vec_map: dict[str, tuple[float, ...]] = {
        k: median_vec(v) for k, v in exact_vec_samples.items()
    }
    arch_vec_map: dict[str, tuple[float, ...]] = {}
    for k, v in arch_vec_unmod.items():
        arch_vec_map[k] = median_vec(v)
    for k, v in arch_vec_any.items():
        if k not in arch_vec_map:
            arch_vec_map[k] = median_vec(v)

    print(
        f"Reference indexes ready: exact_vec={len(exact_vec_map)}, "
        f"arch_vec={len(arch_vec_map)}, norm_tax={len(norm_to_tax)}, arch_tax={len(arch_to_tax)}"
    )

    dtv_sources = Counter()
    ft_sources = Counter()
    unmapped_dtv_names = Counter()
    unmapped_ft_names = Counter()
    unmapped_dtv_total = 0
    unmapped_ft_total = 0

    after_stats = Counter()
    dtv_rows = 0
    dish_rows = 0

    upsert_dtv_path = scratch / "upsert_dtv.tsv"
    update_dishes_path = scratch / "update_dishes.tsv"

    tax_cache: dict[str, object] = {}

    def cached_lookup(name: str):
        if name not in tax_cache:
            tax_cache[name] = lookup_dish_taxonomy(name)
        return tax_cache[name]

    with (
        upsert_dtv_path.open("w", encoding="utf-8") as f_dtv,
        update_dishes_path.open("w", encoding="utf-8") as f_dish,
    ):
        for did, name, ft, fc, course, has_tt, is_active in dishes:
            en = exact_norm(name)
            arch_key, mods = normalize_archetype(name)
            tax_entry = None

            # --- 1) Taxonomy: food_type, food_category, course ---
            new_ft = ft
            new_fc = fc
            new_course = course
            dish_changed = False

            if not new_ft:
                if en in norm_to_tax:
                    new_ft, mapped_fc = norm_to_tax[en]
                    if not new_fc:
                        new_fc = mapped_fc
                    ft_sources["exact_name_prop"] += 1
                elif arch_key in arch_to_tax:
                    new_ft, mapped_fc = arch_to_tax[arch_key]
                    if not new_fc:
                        new_fc = mapped_fc
                    ft_sources["archetype_prop"] += 1
                else:
                    tax_entry = cached_lookup(name)
                    if tax_entry is not None and tax_entry.canonical_name in TAXONOMY_TO_DB_TYPE:
                        new_ft, mapped_fc, mapped_course = TAXONOMY_TO_DB_TYPE[tax_entry.canonical_name]
                        if not new_fc:
                            new_fc = mapped_fc
                        if not new_course:
                            new_course = mapped_course
                        ft_sources["dish_taxonomy_py"] += 1
                    else:
                        matched = False
                        for pat, r_ft, r_fc, r_course in KEYWORD_TAXONOMY_RULES:
                            if pat.search(name):
                                new_ft = r_ft
                                if not new_fc:
                                    new_fc = r_fc
                                if not new_course:
                                    new_course = r_course
                                ft_sources["keyword_rule"] += 1
                                matched = True
                                break
                        if not matched:
                            unmapped_ft_total += 1
                            unmapped_ft_names[name] += 1

            if new_ft and not new_fc and new_ft in ft_to_cat:
                new_fc = ft_to_cat[new_ft]

            if not new_course and (new_fc or new_ft):
                new_course = infer_course(new_fc, new_ft)

            if new_ft != ft or new_fc != fc or new_course != course:
                dish_changed = True

            # --- 2) 6-axis taste vector ---
            existing_dtv = db_dtv.get(did)
            has_good_dtv = (
                existing_dtv is not None
                and existing_dtv[2] in GOOD_SOURCES
                and existing_dtv[1] >= 0.7
            )
            final_scores: tuple[float, ...] | None = existing_dtv[0] if has_good_dtv else None

            if not has_good_dtv:
                new_scores: tuple[float, ...] | None = None
                new_conf = 0.0
                new_src = ""

                if did in repo_vectors:
                    r_scores, r_conf, r_src = repo_vectors[did]
                    new_scores, new_conf = sanitize_vector(name, new_fc, r_scores, max(r_conf, 0.75))
                    new_src = r_src
                    dtv_sources["repo_upsert_sql"] += 1
                elif en in exact_vec_map:
                    new_scores, new_conf = sanitize_vector(name, new_fc, exact_vec_map[en], 0.85)
                    new_src = "archetype_propagated_v1"
                    dtv_sources["exact_name_prop"] += 1
                elif arch_key in arch_vec_map:
                    mod_scores = apply_modifier_deltas(arch_vec_map[arch_key], mods)
                    new_scores, new_conf = sanitize_vector(name, new_fc, mod_scores, 0.80)
                    new_src = "archetype_propagated_v1"
                    dtv_sources["archetype_prop"] += 1
                else:
                    if tax_entry is None:
                        tax_entry = cached_lookup(name)
                    if tax_entry is not None:
                        tv = tax_entry.taste_vector
                        base_v = tuple(float(tv[a]) for a in TASTE_AXES)
                        mod_scores = apply_modifier_deltas(base_v, mods)
                        new_scores, new_conf = sanitize_vector(name, new_fc, mod_scores, 0.75)
                        new_src = "dish_taxonomy_v1"
                        dtv_sources["dish_taxonomy_py"] += 1
                    else:
                        unmapped_dtv_total += 1
                        unmapped_dtv_names[name] += 1

                if new_scores is not None:
                    final_scores = new_scores
                    f_dtv.write(
                        f"{did}\t{new_scores[0]:.1f}\t{new_scores[1]:.1f}\t{new_scores[2]:.1f}\t"
                        f"{new_scores[3]:.1f}\t{new_scores[4]:.1f}\t{new_scores[5]:.1f}\t"
                        f"{new_conf:.3f}\t{new_src}\n"
                    )
                    dtv_rows += 1

            # --- 3) taste_tags ---
            new_tt_sql = ""
            if not has_tt and final_scores is not None:
                if tax_entry is None:
                    tax_entry = cached_lookup(name)
                tags = derive_taste_tags(
                    final_scores,
                    tax_entry.taste_tags if tax_entry is not None else None,
                )
                new_tt_sql = pg_array(tags)
                dish_changed = True

            if dish_changed:
                f_dish.write(f"{did}\t{new_ft}\t{new_fc}\t{new_course}\t{new_tt_sql}\n")
                dish_rows += 1

            if new_ft:
                after_stats["food_type"] += 1
            if new_fc:
                after_stats["food_category"] += 1
            if new_course:
                after_stats["course"] += 1
            if has_tt or new_tt_sql:
                after_stats["taste_tags"] += 1
            if final_scores is not None:
                after_stats["good_dtv"] += 1

    summary = {
        "total_dishes": before_stats["total"],
        "active_dishes": before_stats["active"],
        "before": {
            "food_type": before_stats["food_type"],
            "food_category": before_stats["food_category"],
            "course": before_stats["course"],
            "taste_tags": before_stats["taste_tags"],
            "good_dtv": before_stats["good_dtv"],
            "weak_dtv": before_stats["weak_dtv"],
            "missing_dtv": before_stats["missing_dtv"],
        },
        "after_projected": {
            "food_type": after_stats["food_type"],
            "food_category": after_stats["food_category"],
            "course": after_stats["course"],
            "taste_tags": after_stats["taste_tags"],
            "good_dtv": after_stats["good_dtv"],
        },
        "rows_to_upsert_dtv": dtv_rows,
        "rows_to_update_dishes": dish_rows,
        "dtv_sources": dict(dtv_sources),
        "ft_sources": dict(ft_sources),
        "unmapped_dtv_total": unmapped_dtv_total,
        "unmapped_dtv_top10": unmapped_dtv_names.most_common(10),
        "unmapped_ft_total": unmapped_ft_total,
        "unmapped_ft_top10": unmapped_ft_names.most_common(10),
    }
    (scratch / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
