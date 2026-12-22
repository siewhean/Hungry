# Hungry · Bao for Rive

Open **Bao.html** locally in Chrome. Tap Bao, use React, or switch outfits. The preview plays the embedded Rive files offline. Choose Full or Compact to compare the two resolutions. Pause holds the current pose. When the operating system requests reduced motion, playback starts paused.

**review/Bao-Rive.mp4** shows the five full files synchronized at 30 fps. The first second comes from Idle. The rest shows React and its return to idle. **review/poses.jpg** shows rest and lift from the runtime.

## Runtime contract

| Item | Value |
| --- | --- |
| Looks | classic, burger, sushi, dumpling, taco |
| Full | output/full/bao-LOOK.riv · 512 px poses |
| Compact | output/compact/bao-LOOK.riv · 256 px poses |
| Artboard | Bao · 512 × 512 with transparency |
| State machine | MunchyStateMachine |
| View model | MunchyViewModel · bind the Default instance |
| Triggers | onTap and onEquip each start React from Idle |
| Direct input | Click inside the artboard |
| Timing | Idle loops every 6 s. React runs once for 1.85 s, then resets to Idle. |

Load one look at a time. To equip an outfit, load its file, bind its view model and fire onEquip. The trigger plays the gesture. The host selects the outfit. In the web preview, the state machine handles canvas clicks directly. Avoid duplicating a click with a host trigger. While React plays, extra taps leave it uninterrupted.

For a small mobile placement, start by testing Compact at the intended physical pixel size. One decoded RGBA sheet occupies approximately 16 MiB for Compact or 64 MiB for Full before renderer overhead. Confirm actual memory, scale and frame pacing on the target device before release.

## Construction and limits

The source is the approved Bao Step 3D set. Each look has a transparent sheet of 64 selected poses. Two native Rive timelines change the visible pose using hold keys and artboard clipping. The image has a constant scale throughout both animations. Foot motion comes directly from the shared fixed-length step. This preserves lighting and costume overlap from the chosen camera. The artwork is pre-rendered and has no live 3D orbit or independently editable limb bones inside Rive. The original GLBs and Blender master remain the source for new angles or different movement.

The local Rive CLI verified each editable RML project. The runtime binaries were written separately by tools/encode.cjs using the [public runtime format](https://github.com/rive-app/help-center/blob/master/runtimes/advanced_topics/format.md) and [Rive runtime definitions](https://github.com/rive-app/rive-runtime/tree/main/dev/defs). They contain images, animation keys, a state machine and data bindings, with no scripts. There was no login, account export, cloud publish or Editor .rev. Keep the RML projects for editing. The encoder implements only this scene structure. Changes to state relationships, triggers, asset layout or artboard properties require corresponding encoder changes.

These files are separate from the existing Hungry mascot. The old mood and gaze controls are outside this animation set. No native Hungry integration or device testing is included.

## Verification and rebuilding

- Run `~/.rive/bin/rive projects/classic` to open the local CLI preview. Substitute any of the five folder names. Add `--verify` to check without opening a window.
- The original tests used Rive CLI 1.12.0, Chrome, Node, @rive-app/canvas 2.61.0, sharp 0.33.5, playwright 1.59.1 and @ffmpeg-installer/ffmpeg 1.1.0. Make the packages available on the Node module path. Set RIVE_CLI for a different executable location.
- The five copies of scene.rml must match source/scene.rml for a common release. Run `node tools/build.cjs` to check each project and write both sizes. Run `node tools/preview.cjs` to rebuild Bao.html, then `node tools/smoke.cjs` for the offline controls and `node tools/playback.cjs` for binary playback, stills, video and measurements.
- To recapture only when changing the artwork, use three 0.170.0 and esbuild 0.28.1. Set BAO_STRIDE to the approved stride folder or an unpacked Bao-Step kit. Run `node tools/capture.cjs`, then `node tools/atlas.cjs`. The default intermediate path is /tmp/bao-riv-captures. For a custom path set BAO_CAPTURE_DIR and pass the same directory to atlas.cjs as its first argument.
- The review/playback.json measurements cover both sizes. Each check advances Idle through a complete loop, checks the first and last rendered frames match, and exercises onTap, onEquip and a pointer click. The planted toe measurement uses the left foot region on the 512 px canvas. The silhouette also includes hanging ribbons. The four RGB mean absolute errors compare rest, blink, lift and return with the full pose sheet over cream, on a 0–255 scale.

The offline preview embeds the MIT-licensed Rive web runtime. See RIVE-LICENSE.txt.
