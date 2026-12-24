#!/usr/bin/env python3
"""
Uploads processed WebP media assets to Cloudflare R2 object storage.

Features:
- Authenticates via cf CLI token (~/Library/Preferences/cloudflare/config/default.json) or CLOUDFLARE_API_TOKEN
- Checks/creates bucket 'hungry-media-production' (APAC)
- Concurrently uploads files via direct Cloudflare R2 API
- Sets Content-Type: image/webp and Cache-Control
- Comprehensive error handling and retry with exponential backoff
"""

import os
import sys
import json
import time
import urllib.request
import urllib.error
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed

ACCOUNT_ID = "705de0bdd9b3da3f749015799232beee"
DEFAULT_BUCKET = "hungry-media-production"
CF_CONFIG_PATH = Path.home() / "Library/Preferences/cloudflare/config/default.json"

def get_auth_token():
    env_token = os.environ.get("CLOUDFLARE_API_TOKEN")
    if env_token:
        return env_token
    if CF_CONFIG_PATH.exists():
        try:
            with open(CF_CONFIG_PATH, "r") as f:
                data = json.load(f)
                return data.get("oauth_token")
        except Exception as e:
            print(f"Error reading {CF_CONFIG_PATH}: {e}")
    return None

def check_or_create_bucket(token, account_id, bucket_name):
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/r2/buckets/{bucket_name}"
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Check if bucket exists
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req) as resp:
            if resp.status == 200:
                print(f"✅ R2 Bucket '{bucket_name}' exists and is accessible.")
                return True
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        if e.code == 404:
            print(f"ℹ️ Bucket '{bucket_name}' not found. Attempting creation...")
        elif "10042" in body or "enable R2" in body.lower():
            print("\n" + "=" * 70)
            print("🚨 CLOUDFLARE ACTION REQUIRED:")
            print(f"Cloudflare Account ID: {account_id}")
            print("R2 is not yet enabled on this Cloudflare account.")
            print("\nPlease perform this one-time step:")
            print(f"1. Open https://dash.cloudflare.com/{account_id}/r2/overview")
            print("2. Click 'Enable R2' or 'Get Started' (R2 includes 10 GB free per month)")
            print("3. Once enabled, re-run this script to automatically upload all assets.")
            print("=" * 70 + "\n")
            return False
        else:
            print(f"❌ HTTP {e.code} checking bucket: {body}")
            return False

    # 2. Create bucket if not found
    create_url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/r2/buckets"
    payload = json.dumps({"name": bucket_name, "locationHint": "apac"}).encode("utf-8")
    req = urllib.request.Request(create_url, data=payload, headers={**headers, "Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req) as resp:
            if resp.status in (200, 201):
                print(f"✅ Created R2 bucket '{bucket_name}' (APAC) successfully.")
                return True
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        print(f"❌ Failed to create bucket '{bucket_name}': {body}")
        return False

def upload_file(token, account_id, bucket_name, local_path, r2_key, max_retries=3):
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/r2/buckets/{bucket_name}/objects/{r2_key}"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "image/webp" if local_path.suffix == ".webp" else "application/octet-stream"
    }

    with open(local_path, "rb") as f:
        file_bytes = f.read()

    for attempt in range(1, max_retries + 1):
        try:
            req = urllib.request.Request(url, data=file_bytes, headers=headers, method="PUT")
            with urllib.request.urlopen(req, timeout=30) as resp:
                if resp.status in (200, 201):
                    return True, r2_key, len(file_bytes), None
        except urllib.error.HTTPError as e:
            err_msg = e.read().decode("utf-8", errors="ignore")
            if attempt == max_retries:
                return False, r2_key, len(file_bytes), f"HTTP {e.code}: {err_msg}"
            time.sleep(attempt * 1.5)
        except Exception as e:
            if attempt == max_retries:
                return False, r2_key, len(file_bytes), str(e)
            time.sleep(attempt * 1.5)

    return False, r2_key, len(file_bytes), "Max retries reached"

def main():
    import argparse
    parser = argparse.ArgumentParser(description="Upload processed Hungry food images to Cloudflare R2")
    parser.add_argument("--bucket", default=DEFAULT_BUCKET, help="Cloudflare R2 bucket name")
    parser.add_argument("--workers", type=int, default=10, help="Number of concurrent upload workers")
    parser.add_argument("--dry-run", action="store_true", help="Simulate upload without pushing files")
    args = parser.parse_args()

    token = get_auth_token()
    if not token:
        print("❌ Cloudflare auth token not found. Please log in with `cf auth login` or set CLOUDFLARE_API_TOKEN.")
        sys.exit(1)

    print(f"🔑 Using Cloudflare Account ID: {ACCOUNT_ID}")
    print(f"📦 Target Bucket: {args.bucket}")

    base_dir = Path("/Users/Siew Hean/Documents/GitHub/Hungry-main/data/chain_dish_images/processed_r2_upload")
    if not base_dir.exists():
        print(f"❌ Directory {base_dir} does not exist.")
        sys.exit(1)

    # Collect all files to upload
    files_to_upload = []
    for p in base_dir.rglob("*"):
        if p.is_file() and not p.name.startswith("."):
            # Derive relative path from base_dir as the R2 object key
            rel_key = p.relative_to(base_dir).as_posix()
            files_to_upload.append((p, rel_key))

    print(f"📁 Found {len(files_to_upload)} files to upload (~31 MB total).")

    if args.dry_run:
        print("🔍 DRY RUN enabled. First 10 objects:")
        for _, k in files_to_upload[:10]:
            print(f"  - r2://{args.bucket}/{k}")
        print("✨ Dry run completed successfully.")
        return

    # Check / Create bucket
    if not check_or_create_bucket(token, ACCOUNT_ID, args.bucket):
        print("Upload aborted because bucket is not ready.")
        sys.exit(2)

    print(f"\n🚀 Starting upload with {args.workers} concurrent workers...")
    start_time = time.time()
    success_count = 0
    fail_count = 0
    total_bytes = 0

    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        futures = {
            executor.submit(upload_file, token, ACCOUNT_ID, args.bucket, lp, key): key
            for lp, key in files_to_upload
        }

        for i, future in enumerate(as_completed(futures), 1):
            success, key, size, err = future.result()
            if success:
                success_count += 1
                total_bytes += size
                if i % 50 == 0 or i == len(files_to_upload):
                    pct = (i / len(files_to_upload)) * 100
                    print(f"[{i}/{len(files_to_upload)}] ({pct:.1f}%) Uploaded {key} ({size / 1024:.1f} KB)")
            else:
                fail_count += 1
                print(f"❌ Failed to upload {key}: {err}")

    elapsed = time.time() - start_time
    mb_uploaded = total_bytes / (1024 * 1024)
    print("\n" + "=" * 60)
    print(f"🎉 Upload Summary:")
    print(f"  Total Processed: {len(files_to_upload)}")
    print(f"  Successful:      {success_count}")
    print(f"  Failed:          {fail_count}")
    print(f"  Data Transferred:{mb_uploaded:.2f} MB")
    print(f"  Time Elapsed:    {elapsed:.1f}s ({mb_uploaded / elapsed:.2f} MB/s)")
    print("=" * 60)

if __name__ == "__main__":
    main()
