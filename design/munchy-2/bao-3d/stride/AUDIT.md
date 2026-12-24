# Bao · One step across five looks

[Side-by-side replay](motion/Bao-sync.mp4) · [All five reactions](motion/Bao-motion.mp4) · [Interactive viewer](Bao.html) · [Artwork and model comparison](review.jpg)

## Why the old leg grew

Classic opened with its ankles tucked into the bun. The animation released that tuck, moved the hips and ankles independently, and enlarged the forward foot during the kick. A second stretch affected the whole character during playback. The previous comparison checked the shared clip, while Classic actually played a separate first clip.

## What changed

Every file now opens on the same two planted feet. The same single Step clip leans the body over the support foot, rotates the other hip and tips the toe. Neither leg has translation or scale keys. Each foot moves as one piece, and the preview keeps the body at unit scale. The lower panels sit above the planted toes. The two lower ribbon tips clear the ground during the lean.

The bun sits 7.1% of its width above the ground, up from 4.6% on the old tucked Classic. The new height lets both feet show beneath the food. The hems naturally hide more of the upper foot than Classic does. The small lift is deliberate. The illustrated high kick would need a larger whole-body tilt or a jump to keep this leg length.

## Checks

- Each GLB contains one Step clip. The bare geometry, skeleton, default transforms, animation tracks and 13 sampled world poses match across the five looks.
- At 25 animation keys, 72 intermediate samples and 90 movie timestamps per look, the distance from each hip to its ankle stayed at 0.170000 model units. The maximum change in ankle-relative vertex position was below 0.000001. The planted sole stayed within 0.000001 of ground level. The lifted sole reached 0.09324.
- Coverage probes at 13 poses per costume found no unexplained openings. Sushi's bow covered zero sampled arm pixels at the two tested angles in both poses. The Burger collar cleared the arms at all 25 keys.
- Offline Chrome checks covered idle, reaction, reset, pose controls and outfit removal. Blender reopened the five collections and checked sole positions and wardrobe toggles. All seven MP4s decoded.
- These checks cover the supplied movement. Unseen garment backs and depth remain interpretations of the illustrations. Rive and app integration await approval.
