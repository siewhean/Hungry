#!/usr/bin/env python3
"""
Read-only audit of dish image coverage across Oracle Cloud (hungry-prod-db)
and Cloudflare R2 (hungry-media-production).

Outputs prioritized CSV/JSON reports into data/image_gap_audit/:
  - summary.json
  - missing_dishes_by_stall_launch_zones.csv (Jurong East 60xxxx, Jurong West/Pioneer 64xxxx, Pioneer/Tuas 63xxxx)
  - top_missing_chains.csv

Usage:
  python3 scripts/audit_oracle_r2_image_gaps.py
"""

import csv
import json
import subprocess
from pathlib import Path

SSH_KEY = Path.home() / ".ssh/matchday-c5-staging-oracle.key"
VM_HOST = "opc@129.146.6.204"
OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "image_gap_audit"


def run_psql(sql: str) -> str:
    cmd = [
        "ssh", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes",
        "-i", str(SSH_KEY), VM_HOST,
        "docker exec -i hungry-prod-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -t -A -F '|'",
    ]
    res = subprocess.run(cmd, input=sql, text=True, capture_output=True)
    if res.returncode != 0:
        raise RuntimeError(f"psql failed: {res.stderr.strip()}")
    return res.stdout


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    summary_raw = run_psql("""
        SELECT
          count(*),
          count(*) FILTER (WHERE nullif(trim(coalesce(image_url, '')), '') IS NOT NULL),
          count(*) FILTER (WHERE public.catalog_display_image_url(image_url, media_approved_for_display, media_rights_status, media_source_url) IS NOT NULL),
          count(*) FILTER (WHERE media_rights_status = 'ai_illustrative' AND media_approved_for_display = true),
          count(*) FILTER (WHERE nullif(trim(coalesce(image_url, '')), '') IS NULL)
        FROM public.dishes;
    """).strip()
    total, has_raw, displayable, ai_r2, null_url = [int(x) for x in summary_raw.split("|")]
    summary = {
        "total_dishes": total,
        "has_raw_image_url": has_raw,
        "displayable_image_url": displayable,
        "displayable_pct": round((displayable / total) * 100, 2) if total else 0.0,
        "ai_illustrative_r2_approved": ai_r2,
        "null_image_url": null_url,
        "stripped_by_rights_gate": has_raw - (displayable),
    }
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")

    launch_rows = run_psql("""
        SELECT
          CASE
            WHEN coalesce(v.postal_code, b.postal_code) ~ '^60' THEN 'Jurong East (60xxxx)'
            WHEN coalesce(v.postal_code, b.postal_code) ~ '^63' THEN 'Pioneer/Tuas (63xxxx)'
            WHEN coalesce(v.postal_code, b.postal_code) ~ '^64' THEN 'Jurong West/Pioneer (64xxxx)'
          END AS zone,
          v.id,
          v.name,
          coalesce(v.postal_code, b.postal_code, ''),
          count(d.id),
          count(d.id) FILTER (WHERE public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NOT NULL),
          count(d.id) FILTER (WHERE public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NULL)
        FROM public.venues v
        LEFT JOIN public.buildings b ON b.id = v.building_id
        JOIN public.dishes d ON d.venue_id = v.id
        WHERE coalesce(v.postal_code, b.postal_code) ~ '^(60|63|64)'
        GROUP BY 1, 2, 3, 4
        HAVING count(d.id) FILTER (WHERE public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NULL) > 0
        ORDER BY 7 DESC;
    """)
    with (OUT_DIR / "missing_dishes_by_stall_launch_zones.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["zone", "venue_id", "venue_name", "postal_code", "total_dishes", "displayable_dishes", "missing_dishes"])
        for line in launch_rows.splitlines():
            if line.strip():
                w.writerow(line.split("|"))

    chain_rows = run_psql("""
        SELECT
          v.name,
          count(DISTINCT v.id),
          count(d.id),
          count(d.id) FILTER (WHERE public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NOT NULL),
          count(d.id) FILTER (WHERE public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NULL)
        FROM public.venues v
        JOIN public.dishes d ON d.venue_id = v.id
        GROUP BY v.name
        HAVING count(DISTINCT v.id) >= 5
           AND count(d.id) FILTER (WHERE public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) IS NULL) > 0
        ORDER BY 5 DESC
        LIMIT 100;
    """)
    with (OUT_DIR / "top_missing_chains.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["chain_name", "outlets", "total_dishes", "displayable_dishes", "missing_dishes"])
        for line in chain_rows.splitlines():
            if line.strip():
                w.writerow(line.split("|"))

    print("Audit complete:", json.dumps(summary))
    print(f"Wrote reports to {OUT_DIR}")


if __name__ == "__main__":
    main()
