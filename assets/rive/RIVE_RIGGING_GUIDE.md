# Munchy Rive Rigging Spec (`assets/rive/munchy.riv`)

`src/features/paywall/MunchyMascot.tsx` binds directly to the names below. Keep exact spelling and casing when building `munchy.riv` in the Rive Editor.

## 1. Artboard & Coordinate System
- **Artboard Name**: `Munchy`
- **Artboard Size**: `1024 × 1024`
- **State Machine Name**: `MunchyStateMachine`

## 2. Layer Stack (Bottom → Top)
1. `costume_back` — Referenced Image Asset (optional back layer behind body/feet)
2. `foot_left` (`munchy_foot_left.webp`) & `foot_right` (`munchy_foot_right.webp`)
3. `body_clay` (`munchy_body_clay.webp`) — centered at `(512, 560)`
4. `face_group` — centered at `(512, 562)`, driven by `lookX` / `lookY` (`-100..100`) and `mood` Solo (`0..5`)
5. `costume_front` — Referenced Image Asset (`costumes/laksa/front.webp` or CDN URL), centered over `(512, 562)`
6. `arm_left` (`munchy_arm_left.webp`) & `arm_right` (`munchy_arm_right.webp`) — pose switch between `Hands_Free` (`isCostumed == false`) and `Hands_RimGrip` (`isCostumed == true`)

## 3. ViewModel Properties (Data Binding)
Bind a default ViewModel to the `Munchy` artboard with these exact properties:

| Property | Type | Range / Values | Purpose |
| --- | --- | --- | --- |
| `mood` | Number | `0` happy, `1` excited, `2` yummy, `3` surprised, `4` thinking, `5` winking | Drives Solo expression group |
| `isCostumed` | Boolean | `true` / `false` | Toggles `costume_front` / `costume_back` visibility & `Hands_RimGrip` arm pose |
| `lookX` | Number | `-100` to `100` | Horizontal pupil/face gaze offset |
| `lookY` | Number | `-100` to `100` | Vertical pupil/face gaze offset |
| `onTap` | Trigger | — | Plays squish/bounce reaction on tap |
| `onEquip` | Trigger | — | Plays costume-equip pop animation |

## 4. Referenced Assets (Out-of-Band / CDN Swappable)
Mark both costume image assets as **Referenced** in the Rive Assets panel so `MunchyMascot.tsx` can swap them at runtime:
- `costume_front`
- `costume_back`

## 5. Export & Wire Up
1. Export `munchy.riv` from Rive Editor to `assets/rive/munchy.riv`.
2. In `src/app/screens/paywall/HungryPlusPaywallRouteScreen.tsx`, pass:
   ```tsx
   munchyRivSource={require("../../../../assets/rive/munchy.riv")}
   heroCostume={{
     slug: "laksa",
     frontUrl: "https://cdn.hungry.app/mascots/costumes/laksa/front.webp",
   }}
   ```
   (`MunchyMascot` automatically renders `munchy-hero-dark.webp` if loading or if `munchyRivSource` is omitted.)
