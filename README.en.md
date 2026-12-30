# Fly into Van Gogh's Field

<!-- TOMOAI:LANG:BEGIN -->
[中文](README.md) · **English**
<!-- TOMOAI:LANG:END -->

A third-person 3D flying and collection mini-game in the browser. Rendered in real time with Three.js, the entire scene is built from 3D geometry: terrain, wheat fields, fruit trees, stone bridge, red-tile village, rainbow gate and glider are all modeled in code, with textures and brushstrokes generated on canvas. The dog pilot is modeled with a Blender script (`tools/blender-dog.py`), exported to GLB and inlined into the page. No image or video generation API was called, and there is no full-screen oil-painting filter — the brushstrokes of wheat, clouds and water each flow along their own forms.

Lighting is real-time: one sun light with two-level cascaded shadows, sky hemisphere light plus environment reflections, ACES tone mapping, bloom, a warm sun-facing glow and a very light vignette. Shadows lean cool blue while lit surfaces lean warm gold, the two temperature ranges pushing against each other; every object has a contact shadow baked into the ground texture so trees and houses "stand" on the ground; river water absorbs by actual riverbed depth, shallow parts show pebbles, under the bridge arch it naturally darkens; water brushstrokes flow downstream along the channel (two flow maps cross-fading so they never stretch), white foam only appears in shallows and rapids, and calm water stays blue. Shallows are semi-transparent, showing the riverbed and small fish swimming in it.

Atmosphere comes from two very slow layers, neither flickering: one is large cloud shadows gliding over fields, wheat, canopies and village together; the other is aerial perspective, where distant ridges recede into blue and lean warm on the sunward side, so hills separate layer by layer. Field plots on distant hills are drawn in the shader (no triangles spent): irregular polygons rather than a grid, so no straight line cuts across a whole hill; each plot differs in size and color, with hedges and groves between them, filtered by pixel and appearing as you get closer, without flickering into stripes.

The UI uses only three colors: linen canvas ground, ochre ink lines and a little chrome yellow. Icons are hand-written SVG with consistent stroke width and light direction, no glow or gradients. Both start and end screens are linen-colored labels: wheat-ear corner ornaments, the glider under the rainbow on the start page, a sheaf of wheat tied with a red ribbon on the end page, with key hints and buttons below.

## How to open

- Play online (nothing to install): [Fly into Van Gogh's Field](https://nekoinekoi.github.io/van-gogh-field/), click and play on phone or desktop.
- Double-click `dist/index.html` and open with Chrome or Edge (single file, works with `file://`).
- Or start a local server with `npm run serve`, then visit `http://localhost:5173`.

## Controls

| Key | Action |
| --- | --- |
| ← → or A D | Steer, glider banks with the turn |
| ↑ or W | Climb, wing feathers spread |
| ↓ or S | Dive, wing feathers fold |
| Any arrow key | Take off from the wheat field |
| Space | Boost (cruise 21 m/s → 34 m/s) |
| Shift | Slow down (→ 12 m/s), easier to line up seeds and arches |
| P or Esc | Pause / resume (also auto-pauses when the window loses focus) |
| F2 or ` | Show diagnostics (FPS, resolution, draw distance, GPU context loss count) |
| Enter / Space | Fly again after finishing |
| "Replay" button (top right) | Restart anytime, seed count resets |

The on-screen ring indicator points to the next route node; on the final leg it points to the rainbow gate and shows the remaining distance.

## When the screen turns light blue

That light blue is the page background, meaning the canvas output no pixels. It renders fine under software rendering but blank on some real GPUs; the most common cause is the post-processing offscreen buffer (half-float + 4x MSAA) failing to write on that device, so the final pass outputs alpha 0 and the canvas becomes transparent. Current handling:

- Periodically reads back a few canvas pixels; if the whole screen is one flat color, automatically turns off post-processing and renders directly to the canvas (no popup; F2 diagnostics shows "Post: off"), and only pops a full diagnostic notice if that still fails.
- When the GPU resets the WebGL context (out of VRAM, driver timeout), shows "Graphics context was reset by the GPU"; on recovery automatically rebuilds the environment map, shadows and post-processing buffers; a second context loss on the same page switches to lightweight mode and reloads.
- If the window or embedded page has size 0 on load, skips that resize and checks window dimensions every frame.
- Errors in the render loop no longer stop it silently; the error text appears on screen with a "Reload" button.

Manual switches: `dist/index.html?raw` bypasses post-processing; `dist/index.html?lite` is lightweight mode (pixel ratio ≤ 1, anti-aliasing off, shorter draw distance for wheat and ground cover). Press F2 or ` anytime to open the diagnostics panel.

## One route

Take off skimming the wheat → dive into the orchard → pass through the right arch of the twin-arch stone bridge → climb along the hillside and skim the red-tile village roofs → fly through the rainbow gate. About 64 seconds total, no fixed rail; you control both direction and altitude.

Along the way are 26 "sunlight wheat seeds"; touching one collects it: a flash, a glockenspiel note, and +1 in the top-left counter.

Small moving details: hitting a tree shakes a shower of leaves from its canopy; exactly three houses have chimney smoke; three flocks of birds circle in the distance; ten schools of small fish swim back and forth along the banks in the river shallows. No falling leaves during normal flight.

Hitting an obstacle does not teleport you after a flash: the glider bounces, rolls and briefly loses control, and the camera shakes. Only three collisions within 6 seconds, or flying off-course or overshooting, returns you to the nearest route node — the whole run never restarts.

## Directory

- `dist/index.html`: packaged playable build, double-click to play.
- `index.html`: page skeleton and styles.
- `src/`: source code.
  - `main.js`: startup, input, main loop, UI, indicator.
  - `world.js`: terrain height, river channel, road, route spline.
  - `meadow.js`: wheat, wildflowers, lavender, grass, near ground cover and riverside reeds; flying low parts the wheat to both sides. Ground cover is planted by "whether the ground is over water", so grass grows right up to the water edge; wheat extends to 46 m from the route, and on the high final leg spreads further by altitude up to 106 m.
  - `flora.js`, `bridge.js`, `village.js`, `water.js`, `sky.js`, `gate.js`: scene parts. `village.js` also includes six farmsteads scattered along both sides of the route (thatched cottage, barn, barn pavilion, haystack, fence, windmill) and a waterwheel mill; houses and barns are all at least 42 m from the flight line.
  - `fish.js`: small fish in the river, only in shallows the route passes over, swimming in schools along the banks.
  - `contact.js`: bakes contact shadows under trees, houses and props into a ground texture.
  - `glider.js`: glider and dog (dog model data from `dog-data.js`). The wing is not a thin sheet floating beside the fuselage: a leather saddle sits on the side of the fuselage, connected to the keel by two brass struts, with a brass ball joint on the saddle; the blue main spar extends from the joint, wrapped in brass collars, with five broad feather vanes fanning backward from the spar root and overlapping each other, tapering to a scalloped wingtip; the tail is two small feathers hung under a brass mount at the tail. The dog's long ears hang down at low speed, sweep back more as speed increases, and spread outward when boosting.
  - `dog-data.js`: generated from `assets/dog.glb` by `tools/dog-import.mjs`.
  - `seeds.js`: wheat seeds.
  - `leaves.js`, `life.js`: falling leaves, chimney smoke and bird flocks. Smoke is assigned to three specific houses, not every house.
  - `flight.js`: flight feel, collisions, chase camera.
  - `light.js`, `haze.js`: shared lighting/shadow shader snippets and the sun-direction glow post-pass.
  - `audio.js`: synthesized background music and sound effects.
  - `kit.js`, `kit-data.js`: runtime and packed data for the village model kit.
  - `textures.js`, `assets.js`, `util.js`: procedural textures and utilities.
  - `manor.js`: leftover from an early manor plan, no longer referenced anywhere; can be deleted.
- `assets/kit/`: raw GLB of the village model kit.
- `assets/dog.glb`: dog pilot model exported from Blender.
- `tools/`:
  - `build.mjs` (build), `serve.mjs` (local server)
  - `playtest.mjs` (automated playtest), `shots.mjs` (screenshots at route positions), `measure-tris.mjs` (triangle counts per position)
  - `check-context.mjs` (simulates GPU context loss and recovery to confirm the picture returns)
  - `check-audio.mjs` (attaches an analyzer to the master output to confirm music has signal and does not clip)
  - `check-glider.mjs` (multi-angle glider screenshots, measures ear sweep at slow / cruise / boost, confirms leaves only fall on tree hits)
  - `check-clearance.mjs` (route clearance), `check-layout.mjs` (terrain / arch / river self-check), `kit-import.mjs` (GLB → `src/kit-data.js`)
  - `blender-dog.py` (models the dog in Blender and exports GLB), `dog-import.mjs` (GLB → `src/dog-data.js`)

## Rebuild

```text
npm install
npm run build
```

After changing models in `assets/kit/`, run `node tools/kit-import.mjs` to regenerate `src/kit-data.js` before building. After changing the dog model (`tools/blender-dog.py`), run the script in Blender to export `assets/dog.glb`, then `node tools/dog-import.mjs` to regenerate `src/dog-data.js`.

## Automated playtest and screenshots

```text
npm run playtest
node tools/check-context.mjs
node tools/shots.mjs 700:bridge.png 726:arch.png
node tools/shots.mjs "150:closeup.png:2.4,1.0,-3.2:0,0.2,0"
```

The numbers in the third form are the camera's offset relative to the glider (world coordinates), used for model close-ups. The screenshot script accepts environment variables for resolution and frame count; fewer frames run much faster: `W=800 H=450 FRAMES=6 node tools/shots.mjs 600:bridge.png`; add `NOSTART=1` to skip the takeoff key and capture the start card.

`check-glider.mjs` also saves time: under software rendering each camera angle takes dozens of frames, and the full nine shots can exceed half an hour, so it supports `W`, `H`, `PRE` (warmup frames, default 45) and `ONLY` (`wing`, `chase`, `ears`, `leaves`, default all). To check only ears and chase camera: `W=640 H=360 PRE=26 ONLY=chase,ears node tools/check-glider.mjs`.

Both scripts launch local Chrome or Edge (headless, software rendering) and need `puppeteer-core`. The playtest first uses real keyboard events to check arrow keys, boost / brake and pause, then lets an autopilot fly the full route with the same keys, checking bridge passage, seed count and replay reset, saving key frames to `shots/`; redirect output for a log: `node tools/playtest.mjs > shots/playtest.log`. `check-context.mjs` uses the WebGL lose-context extension to simulate a GPU reset, confirming the notice appears and the picture recovers, and also verifies the `?raw` path that bypasses post-processing.

## Verified and unverified

Verified (most recent full outputs in `shots/playtest-final.log`, `shots/check-audio.log`, `shots/check-ears.log`):

- `npm run playtest`: all 21 checks passed, no page errors throughout.
  - Real keyboard events: takeoff and climb, left/right steering, dive, Space boost, Shift brake, P pause and resume.
  - Hitting a bridge pier bounces the glider instead of returning to a node.
  - Autopilot flew the full route: through the right bridge arch, into the rainbow gate, all 26 seeds collected, counter matching markers (each counted once), in 64.3 seconds.
  - After replay the count resets and returns to takeoff; flying back over a collected seed does not double-count.
- `node tools/check-audio.mjs`: analyzer on the master output sampled for 12 seconds, signal present all 12 seconds, peak 0.18, no clipping, no errors.
- `node tools/check-glider.mjs`:
  - No "post-processing produced no picture" notice or element in the page.
  - No falling leaves during clean flight (0 alive); a shower after hitting a tree (70 alive).
  - Dog ears really sweep back with wind: measured "backward" component in fuselage coordinates is -0.01 slow, 0.41 cruise, 0.69 boost; "outward" component is 0.00 slow, 0.46 boost.
- Screenshots confirm: the new wing occupies roughly half to 40% of frame width in the chase view (`shots/g10-chase-cruise.png`, `shots/g11-chase-boost.png`) without blocking the forward view or direction indicator; bridge, wheat, orchard, village and rainbow gate frames in `shots/01-wheat.png` to `shots/07-finish.png`.
- Screenshots confirm this round's three fixes: distant hill plots are irregular polygons with no straight line across a hill (`shots/s2-hills.png`); river center is deep blue while shallows are transparent to the bottom (`shots/t2-water.png`); close up the fish shapes are clear and red-and-white fish are visible underwater from 27 m away (`shots/v1-fish-close.png`, `shots/v3-fish-chase.png`, `shots/v2-fish-ahead.png`); only three houses emit smoke (`shots/t3-village.png`).
- `node tools/measure-tris.mjs` (`shots/measure-tris.log`): measured 1.37M to 3.07M triangles and 447 to 694 draw calls along the route.

Three points to note:

- The playtest collected 26/26 seeds in 64.3 seconds, longer than the 30–60 seconds in the spec. That is the result of slowing the base flight speed as requested; it was not tuned back.
- The playtest ran under headless software rendering at single-digit FPS (3.0 FPS at 320×180), so key hold durations were measured in in-game time.
- Leaves now fall only when you actually hit a tree. Trees along the route are at least 13 m from the flight line, so a normal clean run shows no falling leaves; aim at a tree if you want to see them.

Unverified:

- Frame rate and smoothness on a real GPU. The scene runs 1.37M to 3.07M triangles and 447 to 694 draw calls along the route; software rendering gives single-digit FPS at 320×180, and a real GPU has not been tested. When FPS is too low the game automatically lowers resolution and shortens wheat and grass draw distance: the resolution step actually ran under software rendering (auto-dropped to 0.75, no errors), while later degradation steps and real-device behavior are untested.
- Water. After making shallows semi-transparent, no draw-order issues were seen with smoke, seeds or leaves under software rendering, but real GPUs and high resolution are unverified; fish were only seen in static screenshots, not swimming, and whether they are noticeable at real frame rates needs an actual flight.
- The root cause of "all light blue" on your machine. It could not be reproduced under software rendering, so what was added is detection and fallback: on a blank frame, automatically turn off post-processing and render directly to the canvas, and if that still fails show a notice with diagnostics. Whether the fallback solves it on your machine and whether the picture is normal with post-processing off need your confirmation when you open it.
- Whether the music sounds good. Scripts can only confirm signal, no clipping and no errors; they cannot hear it. This version is D major, 70 BPM, four-chord loop plus a written melody; whether it gives the "relaxed pastoral feel" you want is for you to judge.
- Real human feel. An autopilot finishing the route does not mean manual flying feels good; keyboard smoothness needs your own test.
- Ear jitter amplitude and small head movements are generated by formulas; direction and amplitude were measured, but the animation was not reviewed frame by frame for naturalness.

## Assets and licenses

- Village buildings, fruit trees, fences, barrels and other models come from Polyfork's **Medieval Village Kit** under **CC BY 4.0**: <https://polyfork.dev/kit/medieval-village-kit-ca0b43>. Sizes were adjusted as needed and roofs repainted red tile.
- The dog pilot is procedurally modeled in Blender 5.2 by `tools/blender-dog.py` and is the project's own model.
- All other models (terrain, wheat, glider, stone bridge, rainbow gate), textures, music and sound effects are generated by this project's code.
- three.js is under the MIT license.

<!-- TOMOAI:FOOTER:BEGIN -->
---

## About the Author & License

I'm Zhijing (TOMOAI), an AI content creator behind the WeChat Official Account and WeChat Channels account "智井AI", covering hands-on AI tool reviews and practical workflows.

This project and all other TOMOAI open projects are **for personal learning and self-use only. No commercial use** (including but not limited to selling, renting, integrating into paid products, offering paid services, or using in a commercial environment). Third-party dependencies, tools and assets keep their own licenses. See [LICENSE](LICENSE) for details.

<div align="center">

| WeChat Official Account · 智井AI | WeChat Channels · 智井AI |
| :---: | :---: |
| <img src="assets/brand/wechat-public-account.png" alt="智井AI WeChat Official Account" width="220" /> | <img src="assets/brand/video-channel.png" alt="智井AI WeChat Channels" width="220" /> |

Scan to follow for AI tool reviews and practical updates. Star the repo if it helps.

[@NEKOINEKOI](https://github.com/NEKOINEKOI) · 智井AI · TOMOAI

</div>
<!-- TOMOAI:FOOTER:END -->
