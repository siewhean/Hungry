# Catalogue Evidence Remediation Queue (Read-Only) · 2026-12-31

- **Source:** `hungry-prod-db` (`BEGIN READ ONLY; ... ROLLBACK;`) + `data/eval/image_coverage_audit_20261231.json`
- **Live DB writes:** `0` (ops review queue only)

## 1. `halal` + `beef_free` Dietary Claims Gap (1 km around 5 Hubs)

- Total active standalone-meal dishes carrying legacy `{halal,beef_free}` flags within 1 km: **847**

| Hub | Legacy Flag Candidates | Both Claims Verified | Missing Halal | Missing Beef-Free | Missing Both |
|---|---:|---:|---:|---:|---:|
| pioneer | 86 | 44 | 0 | 10 | 32 |
| jurong_point | 112 | 76 | 0 | 35 | 1 |
| tampines | 331 | 147 | 0 | 68 | 116 |
| orchard | 186 | 101 | 0 | 41 | 44 |
| ang_mo_kio | 132 | 0 | 0 | 0 | 132 |

### Top Brands to Verify First (MUIS Cert + Beef-Free Ingredient Evidence)

| Brand / Stall | Missing Dishes | Missing Halal | Missing Beef-Free | Hubs | Sample Dishes |
|---|---:|---:|---:|---|---|
| Subway | 60 | 44 | 60 | jurong_point, orchard, pioneer, tampines | Cold Cut Trio (Footlong); Cold Cut Trio (6-inch); Subway Melt™ (6-inch) |
| Sukiya | 47 | 28 | 47 | ang_mo_kio, jurong_point, orchard, pioneer, tampines | KIMCHI; GREEN VEGGIES; MINUTE MAID REFRESH ORANGE |
| Jollibee | 45 | 31 | 45 | ang_mo_kio, jurong_point, orchard | Fun for One Meal C (D); Perfect Pair Meal A (D); OK Laksa Value Meal for 1 |
| McDonald's | 45 | 30 | 45 | ang_mo_kio, orchard, tampines | Egg McMuffin; Egg McMuffin®; Chicken McCrispy® Signature (2pc) |
| KFC | 40 | 17 | 40 | ang_mo_kio, jurong_point, orchard, pioneer, tampines | Cheesy Tenders Twister Meal; Famous Bowl Meal; The Ultimate Smokey Zinger |
| Kaffe & Toast - Our Tampines Hub | 23 | 23 | 23 | tampines | Chwee Kueh; Green Curry Chicken Delight; Soft-Boiled Eggs |
| Pizza Hut | 23 | 22 | 23 | ang_mo_kio, tampines | Hawaiian Pan Pizza; Curry Zazzle Baked Rice; Personal Pan Pizza |
| Ayam Penyet President Century Square | 22 | 0 | 22 | tampines | Rujak Mangga; Martabak Coconut Brown Sugar; Fried Catfish |
| Domino's Pizza | 19 | 19 | 19 | ang_mo_kio, orchard | Classified Chicken Pizza (Regular 9"); Cheese Volcano Alfredo Prawn; Cheese Volcano Classic Pepperoni |
| Burger King | 18 | 18 | 18 | orchard | Cheeseburger; Mushroom Swiss Plant Based Whopper; Ultimate Chicken King Meal |
| Texas Chicken | 15 | 12 | 15 | pioneer, tampines | 4pc Drumlets Meal; 2 pc Chicken Meal; 2pcs Chicken Meal |
| Munchi Pancakes | 13 | 6 | 13 | pioneer, tampines | Homemade Hazelnut; Homemade Biscoff; Classic Mini Munchi (Box of 6 - Choose up to 2 flavours per box!) |
| Pezzo | 10 | 0 | 10 | jurong_point, pioneer | Hawaiian Pizza; Spicy Italian Pizza; Garden Fresh Pizza |
| Popeyes | 9 | 4 | 9 | ang_mo_kio, orchard, tampines | 3 pcs Handcrafted Tenders Combo; Popeyes Chicken Sandwich Combo; Mac & Cheese |
| WOK HEY | 9 | 9 | 9 | ang_mo_kio, orchard | Healthier Wholegrain Fried Rice with Grilled Chicken; Shanghai Fried Rice with Grilled Chicken; Fresh Ramen (Dry Wok-Tossed) with Grilled Chicken |

## 2. Image Coverage Remediation Queue

- Hub sample audited: **250** dishes
- Named dish issues (non-OK): **11**

| Status | Count |
|---|---:|
| `missing_url` | 60 |
| `ok_official` | 109 |
| `unapproved_external` | 14 |
| `ai_illustrative` | 18 |
| `ok_r2` | 35 |
| `broken_4xx_5xx` | 12 |
| `unapproved_r2` | 2 |

### Named Dish Issues by Stall

| Stall | Status | Count | Sample Dishes |
|---|---|---:|---|
| WOK HEY | `ai_illustrative` | 5 | Egg Fried Rice with Grilled Chicken |
| Pezzo | `ai_illustrative` | 1 | Cheesy Cheese Pizza |
| Swensen's | `missing_url` | 1 | Spaghetti Carbonara |
| Swensen’s NEX | `missing_url` | 1 | Spaghetti Carbonara |
| Swensen’s Northpoint City | `missing_url` | 1 | Spaghetti Carbonara |
| Swensen’s Tampines Mall | `missing_url` | 1 | Spaghetti Carbonara |
| WOK HEY | `missing_url` | 1 | Salted Egg Fried Rice |
