# Hungry · Bao V1 · Shared step

Start with [the synchronized replay](motion/Bao-sync.mp4). The top row shows Classic, Burger, Sushi, Dumpling and Taco. The lower row magnifies the feet in the same frames. The gesture plays at normal speed and again at half speed.

[Full video](motion/Bao-motion.mp4) · [Poses](poses.jpg) · [Viewer](Bao.html) · [Audit](Bao-audit.pdf)

All five looks share one stance, one set of feet and one Step clip. Idle and React use the same viewer code for every model. The viewer adds blinks, turns and facial expressions. The shared GLB clip provides the weight shift and toe lift.

Open **Bao.html** locally in Chrome with WebGL 2. Everything needed to view the models is embedded. Drag to turn or tilt, scroll or pinch to zoom, or focus the canvas and use the arrow keys and +/−.

1. Select Burger, Sushi, Dumpling or Taco. Use **Standing** to check the level hat and planted feet.
2. Turn to the side, select **Stepping**, then **Remove outfit**. The same model stays in the same pose. **Restore outfit** puts the garment back. **Sheer outfit** shows the overlaps.
3. **Compare** pairs the reference with the live model. **Reset view** resets the camera. **Rotate** orbits the whole model.

## Review files

| File | What to look for |
| --- | --- |
| wardrobe.jpg | Same camera and scale with each outfit off and on, standing and stepping |
| seams.jpg | Right shoulder and underside in both poses. Rows run Burger, Sushi, Dumpling, Taco |
| studio.jpg, studio-*.png | Blender Cycles portraits with studio lights and material detail |
| match.jpg, review.jpg | Original artwork alongside this pass, with the previous 3D pass included in review.jpg |
| poses.jpg, comparison.jpg | Live front views in both poses, plus the artwork in comparison.jpg |
| proof.jpg, *-fit.jpg | Four angles per look, then ten per pose including overhead and underneath |
| *.mp4 | Five six-second 720 × 720 turntables at 24 fps |

## Working with the models

**Bao.blend** opens on Classic. Keep Studio enabled. Switch both viewport and render visibility for the top-level character collections in the Outliner so exactly one is enabled. Toggle its Wardrobe subcollection to undress it. Frame 0 is standing, frame 24 is the step. F12 uses the studio camera. The portrait script frames each model individually.

Each **GLB** faces +Z with Y up. Play Step once from 0 to 1 second, then hold the last frame to inspect the lift. The nine bones are the torso and paired shoulders, wrists, hips and ankles. Wardrobe contains the entire removable costume.

grade.js reshapes each costume and its trim in torso coordinates. The radial profile follows the centre Bao's front outline. Depth, hidden surfaces and the backs of the outfits are interpretations. The pleats, cheek colour, eyes and smile stay on the same body. The cutters sample the upper arm and foot vertices in 86 directions across 13 poses. Flexible facings connect the limb weights to a fixed outer edge. Burger's open collar dips beneath each hand. The taco brim has modeled relief and Blender adds fine surface texture. The live renderer uses simpler lighting and materials. Expect differences in grain, shadows and reflections.

These are approval models. Hidden ingredient layers overlap. Close views can show the folded seams, especially at Sushi's raised arm. The tests sample this specific step. They do not establish collision-free motion for arbitrary poses. Cloth simulation, production animation, Rive, app integration and the Hungry+ reveal remain outside this review.

## Verification and rebuilding

Use Node with three 0.170.0, three-mesh-bvh 0.8.3, esbuild, sharp, playwright, Chrome and @ffmpeg-installer/ffmpeg. Use Blender 4.3.2 for the studio. Run from this directory. The archive includes the reference artwork and earlier stills under inputs/. Only the five revised GLBs are included. The saved visibility.json contains the comparison with the previous GLBs. Run visibility.cjs only in the checkout or with those earlier models in inputs/couture/. The project checkout also supports ../../bao-v1-art and ../couture.

    node build.cjs
    node verify.cjs
    node rigid.cjs
    node fit.cjs
    node collar.cjs
    node sushi-clear.cjs
    node ingredients.cjs
    node floor.cjs
    node smoke.cjs
    # The optional historical comparison uses the previous GLBs from the checkout
    node visibility.cjs
    node motion.cjs
    node frames.cjs
    node sync.cjs
    node details.cjs
    node review.cjs proof
    node review.cjs final
    node review.cjs video

rigid.cjs checks the startup clip, offsets, leg lengths, foot shape and support contact at 97 samples and all 90 video timestamps per look. verify.cjs checks data, attachment, skeleton and world-space body identity and floor heights across 65 model poses. fit.cjs casts 576 horizontal and 72 underside rays per costume at each of 13 poses. fit.json distinguishes panels, exposed arms, the swept shoulder allowance, low necklines and soles. Unclassified misses fail. collar.cjs checks both arms against Burger's three upper layers at 25 keyframes. smoke.cjs runs offline Chrome checks.

Set B to the Blender executable and use an unused file stem. The scripts overwrite review imagery. Keep a copy before rebuilding.

    export B
    bash render.sh Revision Classic Burger Sushi Dumpling Taco
    "$B" -b --factory-startup Revision.blend --python-exit-code 1 -P check_master.py
    node compare.cjs
    node audit.cjs

profile.json is the fitted body profile. Run node contour.cjs only to retrace it from the source body. Retain THREE-LICENSE.txt when distributing the viewer.
