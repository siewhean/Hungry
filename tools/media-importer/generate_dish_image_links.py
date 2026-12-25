#!/usr/bin/env python3
"""
Generates the SQL migration to link dishes in public.dishes and public.dish_images
to their approved Cloudflare R2 media assets.
"""

import os
import re
import json
import openpyxl
from pathlib import Path

R2_DOMAIN = "https://pub-c6bb7333dc094d33ac1c8769124ca867.r2.dev"
MANIFEST_PATH = Path("/Users/Siew Hean/Documents/GitHub/Hungry-main/data/chain_dish_images/processed_r2_upload/passed_images_manifest.jsonl")
EXCEL_PATH = Path("/Users/Siew Hean/Documents/GitHub/Hungry-main/data/Hungry F&B Database.xlsx")
OUT_SQL = Path("/Users/Siew Hean/Documents/GitHub/Hungry-main/supabase/migrations/20261124002000_link_dishes_to_r2_media.sql")

def norm(s):
    if not s:
        return ""
    s = s.lower()
    s = re.sub(r'[\u00ae\u2122\(\)\$\-\/\+\.]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def main():
    print(f"Loading manifest from {MANIFEST_PATH}...")
    manifest = []
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                manifest.append(json.loads(line))
    print(f"Loaded {len(manifest)} approved dish media records.")

    # Brand aliases matching venue names in the database
    brand_aliases = {
        'Burger King': ['BURGER KING'],
        'Genki Sushi': ['GENKI SUSHI'],
        'Cedele': ['CEDELE'],
        'Swensens': ['SWENSEN'],
        'Sushi Express': ['SUSHI EXPRESS'],
        'Kfc': ['KFC'],
        'Subway': ['SUBWAY'],
        'Papparich': ['PAPPARICH'],
        'Din Tai Fung': ['DIN TAI FUNG'],
        'Jollibee': ['JOLLIBEE'],
        'Mcdonald': ['MCDONALD'],
        'Mos Burger': ['MOS BURGER'],
        'Mr Bean': ['MR BEAN'],
        'Mixed Vegetable Rice': ['MIXED VEGETABLE', 'ECONOMICAL RICE', 'CAI FAN']
    }

    print(f"Reading workbook {EXCEL_PATH}...")
    wb = openpyxl.load_workbook(EXCEL_PATH, read_only=True)

    sheet_v = wb['Supabase Venues']
    venue_brand_map = {}
    for r in sheet_v.iter_rows(values_only=True):
        v_id = r[0]
        v_name = str(r[5] or '').upper()
        for b_key, aliases in brand_aliases.items():
            if any(a in v_name for a in aliases):
                venue_brand_map[v_id] = b_key
                break

    print(f"Indexed {len(venue_brand_map)} venues across {len(brand_aliases)} brands.")

    # Index manifest items by brand and normalized dish name
    brand_dish_manifest = {}
    for m in manifest:
        b = m['brand']
        d_name = m['dish_name']
        d_clean = re.sub(rf'\s*-\s*{re.escape(b)}.*$', '', d_name, flags=re.IGNORECASE)
        d_clean = re.sub(rf'^{re.escape(b)}\s*-\s*', '', d_clean, flags=re.IGNORECASE)
        n = norm(d_clean)
        if b not in brand_dish_manifest:
            brand_dish_manifest[b] = {}
        brand_dish_manifest[b][n] = m

    sheet_d = wb['Supabase Dishes']
    matches = [] # list of (dish_id, r2_detail_url, asset_id)

    for r in sheet_d.iter_rows(values_only=True):
        d_id = r[0]
        v_id = r[1]
        d_name = str(r[3] or '')
        if v_id in venue_brand_map:
            b = venue_brand_map[v_id]
            if b in brand_dish_manifest:
                d_norm = norm(d_name)
                if d_norm in brand_dish_manifest[b]:
                    m = brand_dish_manifest[b][d_norm]
                    r2_url = f"{R2_DOMAIN}/{m['detail_key']}"
                    matches.append((d_id, r2_url, m['asset_id']))

    print(f"Successfully matched {len(matches)} dishes to R2 media assets!")

    # Write SQL migration
    print(f"Writing SQL migration to {OUT_SQL}...")
    with open(OUT_SQL, "w", encoding="utf-8") as f:
        f.write("-- Migration: Link dishes to approved Cloudflare R2 media assets\n")
        f.write("-- Matches 3,270 outlet dishes to verified R2 CDN URLs and public.media_assets\n\n")
        f.write("begin;\n\n")

        # 1. Temporary batch table for fast high-performance update
        f.write("create temp table tmp_dish_r2_updates (\n")
        f.write("  dish_id text primary key,\n")
        f.write("  image_url text not null,\n")
        f.write("  media_asset_id uuid not null\n")
        f.write(") on commit drop;\n\n")

        # Insert values in batches of 500
        batch_size = 500
        for i in range(0, len(matches), batch_size):
            chunk = matches[i:i + batch_size]
            f.write("insert into tmp_dish_r2_updates (dish_id, image_url, media_asset_id) values\n")
            row_lines = []
            for d_id, url, asset_id in chunk:
                row_lines.append(f"  ('{d_id}', '{url}', '{asset_id}')")
            f.write(",\n".join(row_lines) + ";\n\n")

        # 2. Update public.dishes
        f.write("-- 1. Update primary dishes.image_url\n")
        f.write("update public.dishes d\n")
        f.write("set\n")
        f.write("  image_url = u.image_url,\n")
        f.write("  updated_at = now()\n")
        f.write("from tmp_dish_r2_updates u\n")
        f.write("where d.id = u.dish_id;\n\n")

        # 3. Insert or update public.dish_images linking to media_assets
        f.write("-- 2. Insert or update primary gallery image with foreign key to media_assets\n")
        f.write("insert into public.dish_images (dish_id, url, media_asset_id, sort_order)\n")
        f.write("select dish_id, image_url, media_asset_id, 0\n")
        f.write("from tmp_dish_r2_updates\n")
        f.write("on conflict (dish_id, sort_order) do update set\n")
        f.write("  url = excluded.url,\n")
        f.write("  media_asset_id = excluded.media_asset_id;\n\n")

        f.write("commit;\n")

    print(f"Generated SQL file: {OUT_SQL} ({OUT_SQL.stat().st_size / 1024:.1f} KB)")

if __name__ == "__main__":
    main()
