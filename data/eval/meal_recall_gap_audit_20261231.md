# Meal Classification Recall & Label Audit · 2026-12-31

## 1. Before / After Replay Metrics (Offline Diagnostic — Frozen Datasets Untouched)

| Dataset | Slot | Precision (Before → After) | Recall (Before → After) |
|---|---|---:|---:|
| `golden` (502) | Breakfast | 100.00% → 100.00% | 88.57% → 88.57% |
| `golden` (502) | Lunch | 99.15% → **99.17%** | 74.36% → **76.28%** |
| `golden` (502) | Dinner | 99.15% → **99.17%** | 74.36% → **76.28%** |
| `golden` (502) | Supper | 100.00% → 100.00% | 96.15% → 96.15% |
| `heldout_1000` (1,000) | Breakfast | 98.53% → 98.53% | 99.01% → 99.01% |
| `heldout_1000` (1,000) | Lunch | 99.26% → **99.28%** | 67.51% → **69.27%** |
| `heldout_1000` (1,000) | Dinner | 99.26% → **99.28%** | 67.59% → **69.35%** |
| `heldout_1000` (1,000) | Supper | 97.26% → 97.26% | 100.00% → 100.00% |

## 2. Why `heldout_1000` Lunch/Dinner Recall Is ~69.3%

1. **Genuine solo mains recovered (+7 TP in `heldout_1000`, +3 TP in `golden`, 0 FP added):**
   - `Fish Sliced Soup 鱼片汤` / `Sliced Fish Soup` / `肉圆汤` (meatball soup)
   - `O.R. Tenders (3 pcs Meal)` (individual combo meal)
   - `Lobster Salad Roll` (savory sandwich roll)
   - `Beef Stew with Tomato 牛肉炖柿子`
   - `Braised Fish Maw Bisque` / `Crab Meat & Fish Maw Soup`
   - Concatenated promo-badge suffix stripping (`Hyderbadi Chicken BiryaniPopular` → `Hyderbadi Chicken Biryani`)
2. **Remaining false negatives in `heldout_1000` (~122 rows) are predominantly noisy legacy labels or non-solo dishes that should stay excluded:**
   - **Zi-char communal sharing dishes & side dishes** labeled `lunch/dinner` in the frozen fixture: e.g. `Garlic Nai Bai 蒜炒奶白菜 (Large 大)`, `Snow Bean Curd 雪花豆腐 (Small 小)`, `Assam Fish Head 亚参鱼头 (Medium 中)`, `Sweet & Sour Sliced Fish 酸甜生鱼片 (Medium 中)`, `Kang Kong Cuttle Fish`, `Stir-Fried French Bean with Preserved Olive (素)`, `Spinach With Assorted Eggs 三蛋苋菜 (Small)`, `Ginger 姜 5 Pcs`.
   - **Bakery treats & packaged tins** labeled `lunch/dinner` in `golden`: e.g. `Almond Peanut Butter Love Letter`, `Folded Love Letter (Tin)`, `Snowy Nougat (Cranberry)`, `Mango Sticky Rice Danish`, `Soft French Breadstick`, `Strawberry Soft French Breadstick Set`.
   - **Raw/uncooked items** (`猪大肠（生)`) or standalone omelettes (`Fu Rong Omelette`).

## 3. Conclusion

Lowering exclusions to admit `Large`/`Medium` zi-char sharing plates, vegetable sides, or bakery tins would inflate recall artificially while hurting real-world Top 3 quality. True solo-meal precision stays **99.28%**, and structured attributes (`product_type`, `course_type`, `serving_type`, `preparation_state`) are now exported from `scripts/catalog/meal_classifier.mjs` for independent evaluation on the 2,000-dish blind dataset.
