# Munchy v10 Hybrid Clay Rigging Checklist (Rive Editor)

This checklist builds `assets/munchy.riv` using the **short-legged base Munchy** (matching the original turnaround sheet) and the **classic smooth-rimmed Laksa rooster bowl** (no U-notch, matching Singapore Noodle Collection 01) with full 3-layer contact shadows.

---

## Step 1: Import Pre-Aligned v10 Assets Into a 1024 × 1024 Artboard
1. Open **rive.app** and create a `1024 × 1024` Artboard named **`Munchy`**.
2. Drag in these pre-aligned assets (every file shares the exact `1024 × 1024` origin—center each at `(512, 512)` and scale `512 × 512` WebPs to `200%`):
   - `munchy_body_clay.webp` — faceless armed clay body with **short, chubby stubby legs** (`leg/sphere = 0.128`, matching the original base turnaround)
   - `munchy_body_costumed_clay.webp` — armless clay sphere with matching short rounded feet and **baked bowl-to-feet cast shadow** (costumed mode)
   - `munchy-face-expressions.svg` — compact, dome-centered eyes (`452, 532` & `582, 517.5`), curved D-mouth (`526, 579.5`), coral cheeks (`398, 580.5` & `636, 561`), 6 Solo moods, and tapered marks
   - `costumes/laksa/front.webp` — classic **smooth-rimmed ceramic rooster bowl** (no U-notch!) with rounded U-bottom, open inverted-U noodle arch, and **baked burnt-sienna overhang & lip contact shadows**
   - `munchy_hand_left.webp` & `munchy_hand_right.webp` — halo-free plump rim-grip paws with **baked paw-to-bowl cast shadows**
   - `munchy_fx_dashes.webp` & `munchy_fx_dashes_costumed.webp` — 3D clay 3-marks sprites (naked vs costumed position)
   - `munchy_reference_happy.webp` & `munchy_reference_laksa.webp` — guide layers (hide before export)
3. Arrange layers in this exact bottom-to-top Z-order:
   1. `ground_shadow` (soft native Rive radial gradient oval centered at `(508, 872)`)
   2. `costume_back_slot` (Referenced Image Asset: `costume_back` for rear skewers/nori/straws)
   3. `body_group`
      - `BodySolo` (`isCostumed == false` -> `munchy_body_clay.webp`; `isCostumed == true` -> `munchy_body_costumed_clay.webp`)
      - `face_group` (from `munchy-face-expressions.svg` — zero horizontal shift needed between naked and costumed!)
   4. `costume_front_slot` (Referenced Image Asset: `costume_front` — test with `costumes/laksa/front.webp`)
   5. `rim_hands_group` -> contains `munchy_hand_left.webp` & `munchy_hand_right.webp` (visible only when `isCostumed == true`)
   6. `emotion_fx_group` -> swap `munchy_fx_dashes.webp` <-> `munchy_fx_dashes_costumed.webp` (or offset vector `fx_dashes` by `(+98, -72)`) when `isCostumed == true`.

---

## Step 2: Set Up Solos & Parallax
1. **BodySolo:** Driven by boolean `isCostumed` (toggles short-legged armed base <-> short-legged armless costumed base).
2. **ExpressionSolo:** Set `expr_happy` .. `expr_winking` to **Opacity: 100%**, group into `ExpressionSolo`, default `expr_happy`.
3. **2.5D Parallax:** Create `LookTarget` at `(516, 538)` and apply a **Translation Constraint** on `face_group` (Strength `10%`).

---

## Step 3: Wire `MunchyStateMachine` & View Model
Match these exact View Model properties used in `MunchyMascot.tsx`:
- `mood` (**Number**: `0` Happy, `1` Excited, `2` Yummy, `3` Surprised, `4` Thinking, `5` Winking)
- `isCostumed` (**Boolean**)
- `lookX` / `lookY` (**Number**: `-100..100`)
- `onTap` (**Trigger**)
- `onEquip` (**Trigger**)

Export via **Export -> For newest runtime (.riv)** to `assets/munchy.riv`.

---

## Optional Base-Mode Independent Arm Waving (v9)
To wave Munchy's arms independently in `NoCostume` (`isCostumed == false`) mode without baked arms:
1. Swap `body_clay` (`munchy_body_clay.webp`) to **`munchy_body_naked_armless_clay.webp`**.
2. Place two shoulder-pivoted arm nodes **behind** `body_clay` in Z-order (visible when `isCostumed == false`, hidden when `isCostumed == true`):
   - `naked_arm_left_pivot` at `x="-180" y="116"` containing `munchy_naked_arm_left.webp` (`x="180" y="-116" scaleX="2" scaleY="2"`).
   - `naked_arm_right_pivot` at `x="170" y="94"` containing `munchy_naked_arm_right.webp` (`x="-170" y="-94" scaleX="2" scaleY="2"`).
3. Animate `rotation` on the shoulder pivots:
   - Right arm up-wave = **negative radians** in Rive Y-down space (`0 → -0.85 → -0.55 → -0.90 → 0`).
   - Left arm up-wave = **positive radians** in Rive Y-down space (`0 → +0.65 → 0`).

---

## v10 Native 1024 × 1024 Costume Upgrade Note
`costumes/laksa/front.webp` is now exported at native **`1024 × 1024`** resolution (instead of `512 × 512` scaled 2×) for razor-sharp Retina detail.
- Set `costume_front` (`id="0:130"`) to **`scaleX="1" scaleY="1"`** in `rive/munchy/scene.rml` (all other `512 × 512` body/hand/dash WebPs remain `scaleX="2" scaleY="2"`).
- Keep `CostumeFrontRig` (`x="0" y="120"`) → `CostumeFrontContent` (`x="0" y="-120"`) unchanged; every Beat 1–3, `TapSquish`, and `EquipPop` keyframe aligns 1:1 with zero gaps.
