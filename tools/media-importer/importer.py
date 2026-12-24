#!/usr/bin/env python3
"""
Hungry Media Importer & Processor
Extracts AI-generated food images, checks zip-slip safety, deduplicates by SHA-256,
generates optimized WebP variants (360x360 square thumbnail crop and 1024px max detail),
and produces an import manifest compliant with Hungry Image Architecture.
"""

import os
import sys
import json
import zipfile
import hashlib
import uuid
import argparse
from pathlib import Path
from PIL import Image, ImageOps

THUMB_SIZE = (360, 360)
DETAIL_MAX_EDGE = 1024
WEBP_QUALITY = 82


def sha256_file(filepath: Path) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def is_safe_zip_path(target_dir: Path, path: str) -> bool:
    resolved_target = target_dir.resolve()
    resolved_path = (target_dir / path).resolve()
    return resolved_path.is_relative_to(resolved_target)


def process_image(src_path: Path, output_dir: Path, asset_id: str):
    """
    Decodes image, strips EXIF, generates thumbnail and detail WebP variants.
    """
    variant_dir = output_dir / "catalog" / "dish-assets" / asset_id / "v1"
    variant_dir.mkdir(parents=True, exist_ok=True)

    with Image.open(src_path) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            img = img.convert("RGBA")
        else:
            img = img.convert("RGB")

        orig_w, orig_h = img.size

        # 1. Detail Variant (Max edge 1024px, preserve aspect ratio)
        detail_img = img.copy()
        detail_img.thumbnail((DETAIL_MAX_EDGE, DETAIL_MAX_EDGE), Image.Resampling.LANCZOS)
        detail_path = variant_dir / "detail.webp"
        detail_img.save(detail_path, "WEBP", quality=WEBP_QUALITY, method=6)
        detail_size = detail_path.stat().st_size

        # 2. Thumbnail Variant (360x360 square center crop)
        thumb_img = ImageOps.fit(img, THUMB_SIZE, Image.Resampling.LANCZOS)
        thumb_path = variant_dir / "thumb.webp"
        thumb_img.save(thumb_path, "WEBP", quality=WEBP_QUALITY, method=6)
        thumb_size = thumb_path.stat().st_size

        return {
            "width": orig_w,
            "height": orig_h,
            "detail_size": detail_size,
            "thumb_size": thumb_size,
            "detail_key": f"catalog/dish-assets/{asset_id}/v1/detail.webp",
            "thumb_key": f"catalog/dish-assets/{asset_id}/v1/thumb.webp",
        }


def process_archive(zip_path: Path, output_dir: Path, brand_key: str = "general"):
    print(f"[*] Processing archive: {zip_path.name}")
    extract_dir = output_dir / "raw_extracted" / zip_path.stem
    extract_dir.mkdir(parents=True, exist_ok=True)

    manifest_entries = []
    seen_hashes = {}

    with zipfile.ZipFile(zip_path, "r") as zf:
        for member in zf.infolist():
            if member.is_dir():
                continue
            if not is_safe_zip_path(extract_dir, member.filename):
                print(f"[!] Warning: unsafe zip path skipped: {member.filename}")
                continue

            # Only process image extensions
            ext = Path(member.filename).suffix.lower()
            if ext not in [".jpg", ".jpeg", ".png", ".webp"]:
                continue

            zf.extract(member, extract_dir)
            extracted_file = extract_dir / member.filename

            file_hash = sha256_file(extracted_file)

            if file_hash in seen_hashes:
                # Deduplicated: reuse asset_id
                asset_id = seen_hashes[file_hash]["asset_id"]
                manifest_entries.append({
                    "source_archive": zip_path.name,
                    "source_member": member.filename,
                    "brand_key": brand_key,
                    "asset_id": asset_id,
                    "content_sha256": file_hash,
                    "is_duplicate": True,
                    "match_status": "candidate",
                    "is_ai_generated": True,
                    "render_label": "illustrative",
                    "rights_status": "ai_illustrative",
                    "moderation_status": "pending"
                })
                continue

            asset_id = str(uuid.uuid4())
            result = process_image(extracted_file, output_dir, asset_id)
            seen_hashes[file_hash] = {"asset_id": asset_id}

            manifest_entries.append({
                "source_archive": zip_path.name,
                "source_member": member.filename,
                "brand_key": brand_key,
                "asset_id": asset_id,
                "content_sha256": file_hash,
                "is_duplicate": False,
                "width": result["width"],
                "height": result["height"],
                "detail_key": result["detail_key"],
                "thumb_key": result["thumb_key"],
                "detail_size": result["detail_size"],
                "thumb_size": result["thumb_size"],
                "match_status": "candidate",
                "is_ai_generated": True,
                "render_label": "illustrative",
                "rights_status": "ai_illustrative",
                "moderation_status": "pending",
                "image_version": 1
            })

    return manifest_entries


def main():
    parser = argparse.ArgumentParser(description="Hungry Media Importer")
    parser.add_argument("--archive", type=str, help="Path to a zip file")
    parser.add_argument("--dir", type=str, help="Directory containing zip files")
    parser.add_argument("--out", type=str, default="./processed_media", help="Output directory")
    parser.add_argument("--brand", type=str, default="general", help="Brand key")
    args = parser.parse_args()

    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    all_entries = []

    if args.archive:
        entries = process_archive(Path(args.archive).resolve(), out_dir, args.brand)
        all_entries.extend(entries)
    elif args.dir:
        for p in Path(args.dir).glob("*.zip"):
            entries = process_archive(p.resolve(), out_dir, args.brand)
            all_entries.extend(entries)

    manifest_file = out_dir / "import_manifest.jsonl"
    with open(manifest_file, "w") as f:
        for entry in all_entries:
            f.write(json.dumps(entry) + "\n")

    print(f"[+] Successfully generated manifest with {len(all_entries)} items at {manifest_file}")


if __name__ == "__main__":
    main()
