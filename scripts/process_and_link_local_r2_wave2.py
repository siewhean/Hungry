#!/usr/bin/env python3
"""
Wave 2: Match local extracted chain dish images in data/chain_dish_images/drive_*_extracted/
against missing-image dishes in Oracle hungry-prod-db, convert ONLY matched images to
WebP (360x360 thumb.webp + max 1024px detail.webp), upload to Cloudflare R2
(hungry-media-production), and link via media.usehungry.com.

Never overwrites dishes that already pass public.catalog_display_image_url().

Usage:
  python3 scripts/process_and_link_local_r2_wave2.py --dry-run
  python3 scripts/process_and_link_local_r2_wave2.py --apply
"""

import argparse
import csv
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import uuid
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE_DIR = ROOT / "data" / "chain_dish_images"
OUT_DIR = BASE_DIR / "wave2_r2_upload"
SSH_KEY = Path.home() / ".ssh/matchday-c5-staging-oracle.key"
VM_HOST = "opc@129.146.6.204"
CF_CONFIG_PATH = Path.home() / "Library/Preferences/cloudflare/config/default.json"
ACCOUNT_ID = "705de0bdd9b3da3f749015799232beee"
BUCKET = "hungry-media-production"
R2_DOMAIN = "https://media.usehungry.com"

THUMB_SIZE = (360, 360)
DETAIL_MAX_EDGE = 1024
WEBP_QUALITY = 82
MIN_DIM = 256

BRAND_ALIASES = {
    "swee heng 1989 classic": ["swee heng", "swee heng 1989 classic"],
    "mcdonald": ["mcdonald s", "mcdonalds"],
    "swensens": ["swensen s", "swensens"],
    "koi": ["koi the"],
    "koi the": ["koi the"],
    "liho": ["liho tea"],
    "liho tea": ["liho tea"],
    "jack s place": ["jack s place", "jacks place"],
    "carl s jr": ["carl s jr", "carls jr"],
    "auntie anne s": ["auntie anne s", "auntie annes"],
    "4 fingers crispy chicken": ["4fingers", "4fingers crispy chicken", "4 fingers crispy chicken"],
    "4fingers crispy chicken": ["4fingers", "4fingers crispy chicken"],
    "long john silver s": ["long john silver s", "long john silvers"],
    "beard papa s": ["beard papa s", "beard papas"],
    "han s": ["han s", "hans"],
    "hans": ["han s", "hans"],
    "stuff d": ["stuff d", "stuffd"],
    "stuf d": ["stuff d"],
    "old chang kee": ["old chang kee"],
    "mr bean": ["mr bean"],
    "polar puffs": ["polar puffs cakes", "polar puffs"],
    "ya kun": ["ya kun kaya toast"],
    "ya kun kaya toast": ["ya kun kaya toast"],
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def parse_file(p: Path) -> tuple[str, str]:
    stem = p.stem
    if " - " in stem:
        dish, brand = stem.rsplit(" - ", 1)
    else:
        dish = stem
        folder = p.parent.name
        brand = re.sub(r"_(full_menu|full_batch\d+|batch\d+)$", "", folder)
        brand = re.sub(r"^regen_", "", brand).replace("_", " ")
    return norm(brand), norm(dish)


def run_psql(sql: str, raw: bool = False) -> str:
    extra = " -t -A -F '|'" if raw else ""
    cmd = [
        "ssh", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes",
        "-i", str(SSH_KEY), VM_HOST,
        f"docker exec -i hungry-prod-db psql -U postgres -d postgres -v ON_ERROR_STOP=1{extra}",
    ]
    res = subprocess.run(cmd, input=sql, text=True, capture_output=True)
    if res.returncode != 0:
        raise RuntimeError(f"psql failed: {res.stderr.strip()}")
    return res.stdout


def get_cf_token() -> str:
    tok = os.environ.get("CLOUDFLARE_API_TOKEN")
    if tok:
        return tok
    if CF_CONFIG_PATH.exists():
        return json.loads(CF_CONFIG_PATH.read_text()).get("oauth_token", "")
    raise RuntimeError("Missing Cloudflare auth token")


def load_local_candidates():
    # Skip un-regenerated flagged items from batch 1 audit CSV
    regen_flagged = set()
    audit_csv = BASE_DIR / "complete_533_image_audit.csv"
    if audit_csv.exists():
        with audit_csv.open() as f:
            for r in csv.DictReader(f):
                if r["Status"].upper() != "PASS":
                    regen_flagged.add(r["Image Filename"].strip().lower())

    candidates: dict[tuple[str, str], Path] = {}
    for d in sorted(BASE_DIR.iterdir()):
        if not (d.is_dir() and "extracted" in d.name):
            continue
        is_regen_dir = "regen" in d.name.lower()
        for p in sorted(d.rglob("*")):
            if not (p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"} and not p.name.startswith(".")):
                continue
            if p.name.lower() in regen_flagged and not is_regen_dir:
                continue
            nb, nd = parse_file(p)
            if not nb or not nd:
                continue
            # Also expand brand aliases so "Swee Heng 1989 Classic" matches "Swee Heng"
            for alias in BRAND_ALIASES.get(nb, [nb]):
                key = (alias, nd)
                if key not in candidates or is_regen_dir:
                    candidates[key] = p
    return candidates


def load_existing_wave1_sha() -> dict[str, str]:
    mapping: dict[str, str] = {}
    manifest = BASE_DIR / "processed_r2_upload" / "passed_images_manifest.jsonl"
    if manifest.exists():
        for line in manifest.read_text().splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            mapping[r["content_sha256"]] = r["asset_id"]
    return mapping


def process_image(src_path: Path, asset_id: str) -> dict | None:
    from PIL import Image, ImageOps
    variant_dir = OUT_DIR / "catalog" / "dish-assets" / asset_id / "v1"
    detail_path = variant_dir / "detail.webp"
    thumb_path = variant_dir / "thumb.webp"

    with Image.open(src_path) as img:
        img = ImageOps.exif_transpose(img)
        orig_w, orig_h = img.size
        if orig_w < MIN_DIM or orig_h < MIN_DIM:
            return None
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            img = img.convert("RGBA")
        else:
            img = img.convert("RGB")

        variant_dir.mkdir(parents=True, exist_ok=True)
        detail_img = img.copy()
        detail_img.thumbnail((DETAIL_MAX_EDGE, DETAIL_MAX_EDGE), Image.Resampling.LANCZOS)
        detail_img.save(detail_path, "WEBP", quality=WEBP_QUALITY, method=4)

        thumb_img = ImageOps.fit(img, THUMB_SIZE, Image.Resampling.LANCZOS)
        thumb_img.save(thumb_path, "WEBP", quality=WEBP_QUALITY, method=4)

    return {
        "asset_id": asset_id,
        "width": orig_w,
        "height": orig_h,
        "detail_path": detail_path,
        "thumb_path": thumb_path,
        "detail_key": f"catalog/dish-assets/{asset_id}/v1/detail.webp",
        "thumb_key": f"catalog/dish-assets/{asset_id}/v1/thumb.webp",
        "detail_size": detail_path.stat().st_size,
        "thumb_size": thumb_path.stat().st_size,
    }


def upload_one(token: str, local_path: Path, r2_key: str) -> tuple[bool, str, str]:
    url = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/r2/buckets/{BUCKET}/objects/{r2_key}"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=31536000, immutable",
    }
    data = local_path.read_bytes()
    for attempt in range(1, 4):
        try:
            req = urllib.request.Request(url, data=data, headers=headers, method="PUT")
            with urllib.request.urlopen(req, timeout=30) as resp:
                if resp.status in (200, 201):
                    return True, r2_key, ""
        except Exception as e:
            if attempt == 3:
                return False, r2_key, str(e)
            time.sleep(attempt * 1.5)
    return False, r2_key, "max retries"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--workers", type=int, default=12)
    args = parser.parse_args()
    do_apply = args.apply and not args.dry_run

    candidates = load_local_candidates()
    local_brands = sorted({k[0] for k in candidates})
    print(f"Indexed {len(candidates)} local (brand, dish) keys across {len(local_brands)} brands")

    # Fetch missing-image dishes from Oracle DB for matching brands only
    # Normalize venue name in SQL by stripping punctuation
    raw_rows = run_psql("""
        SELECT v.name, d.id, d.name
        FROM public.dishes d
        JOIN public.venues v ON v.id = d.venue_id
        WHERE public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NULL;
    """, raw=True)

    # Match strictly by (norm_brand, norm_dish)
    dish_to_file: list[tuple[str, str, str, Path]] = []
    brand_counts = Counter()
    for line in raw_rows.splitlines():
        parts = line.split("|", 2)
        if len(parts) != 3:
            continue
        vname, did, dname = parts
        nb, nd = norm(vname), norm(dname)
        p = candidates.get((nb, nd))
        if p is not None:
            dish_to_file.append((did, vname, dname, p))
            brand_counts[vname] += 1

    unique_files = sorted({p for _, _, _, p in dish_to_file})
    print(f"Matched {len(dish_to_file)} missing dishes across {len(brand_counts)} brands using {len(unique_files)} unique local files")
    print("Top 25 matched brands:")
    for b, c in brand_counts.most_common(25):
        print(f"  {b}: {c}")

    if not do_apply:
        print("\nDRY RUN complete. Re-run with --apply to convert, upload to R2, and link on Oracle DB.")
        return

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    existing_sha = load_existing_wave1_sha()

    # Dedupe by SHA-256 and convert ONLY new images
    file_to_asset: dict[Path, str] = {}
    new_media_rows = []
    upload_jobs: list[tuple[Path, str]] = []
    reused_wave1 = 0
    skipped_small = 0
    seen_new_sha: dict[str, str] = {}

    t0 = time.time()
    for p in unique_files:
        sha = sha256_file(p)
        if sha in existing_sha:
            file_to_asset[p] = existing_sha[sha]
            reused_wave1 += 1
            continue
        if sha in seen_new_sha:
            file_to_asset[p] = seen_new_sha[sha]
            continue
        asset_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"hungry:r2:{sha}"))
        info = process_image(p, asset_id)
        if info is None:
            skipped_small += 1
            continue
        seen_new_sha[sha] = asset_id
        file_to_asset[p] = asset_id
        upload_jobs.append((info["detail_path"], info["detail_key"]))
        upload_jobs.append((info["thumb_path"], info["thumb_key"]))
        new_media_rows.append({
            "id": asset_id,
            "object_key": info["detail_key"],
            "thumbnail_key": info["thumb_key"],
            "sha256": sha,
            "width": info["width"],
            "height": info["height"],
            "byte_size": info["detail_size"] + info["thumb_size"],
            "source_archive": p.parent.name,
            "source_member": p.name,
        })

    print(f"\nProcessed {len(new_media_rows)} new unique assets ({len(upload_jobs)} WebP files) in {time.time() - t0:.1f}s "
          f"(reused Wave 1: {reused_wave1}, skipped <{MIN_DIM}px: {skipped_small})")

    # Write manifest
    manifest_out = OUT_DIR / "import_manifest.jsonl"
    with manifest_out.open("w") as f:
        for row in new_media_rows:
            f.write(json.dumps(row) + "\n")

    # Upload to Cloudflare R2
    token = get_cf_token()
    ok = 0
    fail = 0
    t1 = time.time()
    print(f"Uploading {len(upload_jobs)} WebP objects to r2://{BUCKET}/ with {args.workers} workers...")
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [ex.submit(upload_one, token, lp, key) for lp, key in upload_jobs]
        for i, fut in enumerate(as_completed(futs), 1):
            success, key, err = fut.result()
            if success:
                ok += 1
            else:
                fail += 1
                print(f"  UPLOAD FAIL {key}: {err}")
            if i % 200 == 0 or i == len(upload_jobs):
                print(f"  [{i}/{len(upload_jobs)}] ok={ok} fail={fail} ({time.time() - t1:.1f}s)")

    if fail > 0:
        raise RuntimeError(f"Aborting DB link because {fail} R2 uploads failed")

    # Insert new media_assets rows
    if new_media_rows:
        def esc(s: str) -> str:
            return s.replace("'", "''")
        vals = ",\n".join(
            f"('{r['id']}', 'cloudflare_r2', '{BUCKET}', '{esc(r['object_key'])}', '{esc(r['thumbnail_key'])}', "
            f"'{r['sha256']}', 'image/webp', {r['width']}, {r['height']}, {r['byte_size']}, 'ai_generated', true, "
            f"'{esc(r['source_archive'])}', '{esc(r['source_member'])}', 'ai_illustrative', 'approved', 1)"
            for r in new_media_rows
        )
        run_psql(f"""
BEGIN;
INSERT INTO public.media_assets (
  id, provider, bucket, object_key, thumbnail_key, content_sha256,
  mime_type, width, height, byte_size, origin_type, is_ai_generated,
  source_archive, source_member, rights_status, moderation_status, version
) VALUES
{vals}
ON CONFLICT (provider, bucket, object_key) DO NOTHING;
COMMIT;
""")
        print(f"Upserted {len(new_media_rows)} rows into public.media_assets")

    # Link missing dishes to media.usehungry.com URLs
    link_pairs = []
    for did, _, _, p in dish_to_file:
        aid = file_to_asset.get(p)
        if not aid:
            continue
        link_pairs.append((did, f"{R2_DOMAIN}/catalog/dish-assets/{aid}/v1/detail.webp"))

    if link_pairs:
        # Dedupe by dish_id
        dedup = dict(link_pairs)
        vals = ",\n".join(
            "('" + did.replace("'", "''") + "', '" + url.replace("'", "''") + "')"
            for did, url in dedup.items()
        )
        out = run_psql(f"""
BEGIN;
CREATE TEMP TABLE tmp_wave2_r2 (dish_id text PRIMARY KEY, image_url text NOT NULL) ON COMMIT DROP;
INSERT INTO tmp_wave2_r2 (dish_id, image_url) VALUES
{vals};
UPDATE public.dishes d
SET image_url = t.image_url,
    media_rights_status = 'ai_illustrative',
    media_approved_for_display = true,
    updated_at = now()
FROM tmp_wave2_r2 t
WHERE d.id = t.dish_id
  AND public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NULL;
COMMIT;
""")
        print(out.strip())


if __name__ == "__main__":
    main()
