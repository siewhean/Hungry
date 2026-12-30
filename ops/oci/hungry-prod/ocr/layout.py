"""Turn a menu photo into "name $price" lines by using where each word sits on the photo.

Reading a menu line by line breaks on boards with two or more columns, leader dots and small
price grids: the reader runs across columns and prices land on the wrong dish. Here Tesseract
reports every word with its box, each price is matched to the name on its own row to its left
(stopping at any price further left on that row), prices printed under their names (option grids)
are paired with the words just above, and headings in capitals are dropped.
"""
import csv
import io
import os
import re
import subprocess

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 40_000_000

PRICE = re.compile(r"^(S\$|S|\$)?(\d{1,3})[.,](\d{2})$")
LEADER_CHARS = set("secnrtaiouvwm.:-,;_~=+'\"`")
CJK = re.compile(r"[一-鿿]")
BARS = ("|", "||", "!")


def cy(w):
    return w["y"] + w["h"] / 2


def right(w):
    return w["x"] + w["w"]


def prepare(src: str, workdir: str) -> tuple[str, Image.Image]:
    im = ImageOps.exif_transpose(Image.open(src)).convert("L")
    longest = max(im.size)
    scale = 2 if longest < 2000 else (1 if longest < 3600 else 3600 / longest)
    if scale != 1:
        im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    im = ImageOps.autocontrast(im)
    path = os.path.join(workdir, "prepared.png")
    im.save(path)
    return path, im


def read_words(path: str, langs: str, timeout: int) -> list[dict]:
    out = subprocess.run(
        ["tesseract", path, "stdout", "-l", langs, "--psm", "11", "tsv"],
        check=True, capture_output=True, timeout=timeout,
    ).stdout.decode("utf-8", "replace")
    words = []
    for row in csv.DictReader(io.StringIO(out), delimiter="\t", quoting=csv.QUOTE_NONE):
        text = (row.get("text") or "").strip()
        if row.get("level") != "5" or not text or float(row.get("conf") or -1) < 0:
            continue
        words.append({"t": text, "x": int(row["left"]), "y": int(row["top"]),
                      "w": int(row["width"]), "h": int(row["height"])})
    return words


def is_leader_scrap(t: str) -> bool:
    """Leader dots that Tesseract read as letters, such as 'seer' or 'tet ee'."""
    return t == t.lower() and len(t) >= 2 and all(c in LEADER_CHARS for c in t)


def is_garbage(t: str) -> bool:
    if t.count(".") >= 2 and not re.search(r"[A-Za-z]{2}", t.split("..")[0] if ".." in t else ""):
        return True
    if len(t) >= 4 and t == t.lower() and sum(c in LEADER_CHARS for c in t) / len(t) >= 0.85:
        return True
    letters = [c for c in t.lower() if c.isalpha()]
    if len(t) >= 8 and letters and max(letters.count(c) for c in set(letters)) / len(letters) >= 0.5:
        return True
    return re.fullmatch(r"[.:;,_~=+'\"`|!-]{2,}", t) is not None


def namelike(chain: list[dict]) -> bool:
    for w in chain:
        t = w["t"]
        if t[:1].isupper() or t[:1].isdigit() or t[:1] == "(" or CJK.search(t):
            return True
        if len(t) >= 4 and t.isalpha() and not is_leader_scrap(t):
            return True
    return False


def is_heading(s: str) -> bool:
    letters = [c for c in s if c.isalpha() and not CJK.match(c)]
    return len(letters) >= 4 and all(c.isupper() for c in letters)


def text_of(chain: list[dict]) -> str:
    s = " ".join(w["t"].split("..")[0] if ".." in w["t"] else w["t"] for w in chain)
    return re.sub(r"\s+", " ", s).strip(" .:|-")


def _joinable(w: dict, cur: dict) -> bool:
    return (abs(cy(w) - cy(cur)) < 0.5 * max(w["h"], cur["h"])
            and not PRICE.match(w["t"]) and not is_garbage(w["t"]) and w["t"] not in BARS)


def chain_left(anchor: dict, pool: list[dict]) -> list[dict]:
    chain = [anchor]
    while True:
        cur = chain[0]
        prev = [w for w in pool if w not in chain and right(w) <= cur["x"] + 2 and _joinable(w, cur)
                and cur["x"] - right(w) < 1.6 * max(w["h"], cur["h"])]
        if not prev:
            return chain
        chain.insert(0, max(prev, key=right))


def chain_right(start: dict, pool: list[dict]) -> list[dict]:
    chain = [start]
    while True:
        cur = chain[-1]
        nxt = [w for w in pool if w not in chain and w["x"] >= right(cur) - 2 and _joinable(w, cur)
               and w["x"] - right(cur) < 1.6 * max(w["h"], cur["h"])]
        if not nxt:
            return chain
        chain.append(min(nxt, key=lambda w: w["x"]))


def price_value(t: str, dollar_style: bool) -> float | None:
    m = PRICE.match(t)
    if not m:
        return None
    whole, cents = m.group(2), m.group(3)
    # A "$" read as 9, 3, 5 or 8: "96.00" on a menu that otherwise prints "$6.00".
    if not m.group(1) and dollar_style and len(whole) == 2 and whole[0] in "9358":
        whole = whole[1:]
    value = float(f"{whole}.{cents}")
    return value if value > 0 else None


def reread_price(im: Image.Image, p: dict, workdir: str, timeout: int) -> float | None:
    """Read one doubtful price again on its own, allowing only price characters."""
    pad = max(4, p["h"] // 3)
    box = im.crop((max(0, p["x"] - pad), max(0, p["y"] - pad), right(p) + pad, p["y"] + p["h"] + pad))
    box = box.resize((box.width * 2, box.height * 2), Image.LANCZOS)
    path = os.path.join(workdir, "price.png")
    box.save(path)
    try:
        out = subprocess.run(
            ["tesseract", path, "stdout", "-l", "eng", "--psm", "7",
             "-c", "tessedit_char_whitelist=$S0123456789.,"],
            check=True, capture_output=True, timeout=timeout,
        ).stdout.decode("utf-8", "replace")
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return None
    m = PRICE.match(out.strip().replace(" ", ""))
    if m and m.group(1):
        value = float(f"{m.group(2)}.{m.group(3)}")
        return value if value > 0 else None
    return None


def read_menu(src: str, workdir: str, langs: str, timeout: int) -> list[tuple[str, float | None]]:
    path, im = prepare(src, workdir)
    words = read_words(path, langs, timeout)
    width = im.width
    prices = [w for w in words if PRICE.match(w["t"])]
    dollar_style = sum(w["t"][0] in "S$" for w in prices) >= max(1, len(prices) // 2)
    pool = [w for w in words if w not in prices and not is_garbage(w["t"]) and w["t"] not in BARS]
    used: set[int] = set()
    items: list[list] = []
    orphans: list[tuple[dict, float | None]] = []

    def free(ws):
        return [w for w in ws if id(w) not in used]

    def take(chain, value):
        for w in chain:
            used.add(id(w))
        items.append([text_of(chain), value, cy(chain[0]), chain[0]["x"]])

    reread_budget = 25
    for p in sorted(prices, key=lambda w: (cy(w), w["x"])):
        value = price_value(p["t"], dollar_style)
        if dollar_style and p["t"][0] not in "S$" and reread_budget > 0:
            reread_budget -= 1
            value = reread_price(im, p, workdir, timeout) or value
        band = 0.6 * p["h"]
        blockers = [right(q) for q in prices if q is not p and right(q) <= p["x"] and abs(cy(q) - cy(p)) < band]
        limit = max(blockers) if blockers else -1
        cands = [w for w in free(pool) if right(w) <= p["x"] + 2 and w["x"] > limit
                 and abs(cy(w) - cy(p)) < 0.6 * max(w["h"], p["h"]) and p["x"] - right(w) < 0.75 * width
                 and w["h"] > 0.45 * p["h"] and not is_leader_scrap(w["t"])]
        if cands:
            chain = chain_left(max(cands, key=right), free(pool))
            if namelike(chain) and not is_heading(text_of(chain)):
                take(chain, value)
                continue
        orphans.append((p, value))

    # Prices printed under their names, as in a row of add-on options.
    for p, value in orphans:
        mid = p["x"] + p["w"] / 2
        above = [w for w in free(pool) if w["y"] + w["h"] <= p["y"] + 2
                 and p["y"] - (w["y"] + w["h"]) < 2.5 * p["h"]
                 and w["x"] <= mid + p["w"] and right(w) >= mid - 2 * p["w"]]
        if not above:
            continue
        start = min(above, key=lambda w: (p["y"] - w["y"], abs(w["x"] + w["w"] / 2 - mid)))
        chain = chain_right(chain_left(start, free(pool))[0], free(pool))
        if namelike(chain) and not is_heading(text_of(chain)):
            take(chain, value)

    # A menu with no prices still gives its dish names; on a priced menu, unpriced lines are
    # headings and descriptions.
    if sum(1 for i in items if i[1] is not None) < 3:
        rest = free(pool)
        while rest:
            first = min(rest, key=lambda w: (cy(w), w["x"]))
            chain = chain_right(chain_left(first, rest)[0], rest)
            for w in chain:
                rest.remove(w)
            s = text_of(chain)
            if namelike(chain) and not is_heading(s) and re.search(r"[A-Za-z一-鿿]{2}", s):
                items.append([s, None, cy(chain[0]), chain[0]["x"]])

    items.sort(key=lambda i: (i[3] > width / 2, i[2]))
    return [(name, value) for name, value, _, _ in items]


def as_lines(items: list[tuple[str, float | None]]) -> str:
    return "\n".join(f"{name} ${value:.2f}" if value is not None else name for name, value in items)
