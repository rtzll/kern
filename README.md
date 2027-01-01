# Kern

Kern is an interactive 62-key split mechanical keyboard with warm white keys, grey modifiers, a shallow tray and one orange Enter. Turn on the speaker and try tapping a letter, holding Shift, then pressing Space. Move the orange slider to the mark and run a finger along the exposed switches.

[![The keyboard keeps typing as the caps, switches, plates and circuit boards lift out of both halves. Enter brings it back together.](assets/demo/hero.gif)](assets/demo/hero.mp4)

[Try Kern in your browser](https://kern.christianrotzoll.com/) · [Watch with sound · 12.5 seconds](assets/demo/hero.mp4) · [Build and open](#build-and-open) · [Remake the demo](#remake-the-demo) · [Credits and licences](CREDITS.md)

## Build and open

Install [Baku](https://github.com/anomalyco/baku) (`ba` on your `PATH`) and Node.js with npm. From this directory, run:

```sh
./rebuild.sh
```

Open the generated `index.html` in a browser with WebGL 2. This single file includes the model, Three.js, the switch sounds and the licences. It runs offline. Node.js 26 runs the TypeScript build scripts directly. The first build needs access to npm unless the packages are cached. Tested on macOS with Baku 0.7.5, Blender 5.3 and Node.js 26.

On the first visit in a tab the keycaps lift briefly, then settle back onto the switches. Click, drag or type to take over. The keyboard stays assembled on load with reduced motion enabled.

| Control | Action |
| --- | --- |
| Drag either half | Slide it across the desk. The cases stay apart and the cable limits their reach. Drag the rim to move a half while the parts are separated. |
| Tap the cable or pull and release it | Pluck the cable. The pitch rises with tension. |
| Click or tap a key, exposed switch or PCB footprint | Follow one keystroke through the assembly |
| Type on a physical keyboard | Press the corresponding keys. Space pushes both thumb bars. Rest the pointer on one case to damp its resonance. |
| Hold either **Shift** and press **/** | Both keys move. The **?** fills the keycap until the stroke ends. Try **Shift + 1** or **Shift + [** too. |
| Drag a lifted keycap | Turn it over to see the moulding. Flick and release to spin it back into place. |
| Sweep across bare switches | Play a row in one stroke |
| White key with a **+** on the left of the controls | Inspect the last key you pressed (initially **F**). **Alt/Option-click** a key or switch to inspect it directly. |
| In the cutaway | Drag vertically to close the contacts and light the test board before the stem bottoms out. Hold a full press and release for a slow spring return. Type to change keys. Use the slider to separate the cap, housing, stem, spring and board. |
| **Esc** or **×** | Leave the cutaway and restore the previous camera, layout and slider position |
| Moon and speaker keys | Toggle night lighting and mechanical sounds. Sound starts off. |
| Drag the background, scroll or pinch | Orbit, zoom in or zoom out |
| Shift-drag or two-finger drag | Pan |
| Bottom slider | Lift the caps, switches, plates and circuit boards in order. Click either end icon to assemble or explode the keyboard. |
| Reset arrow | Appears when you move a half or change the camera. Restores the view while keeping the slider position. |
| With the keyboard fully separated | Tap a brass weight to hear it ring. Orbit underneath to find the engraved serial numbers. Type or tap a switch footprint to see its diode, path to the controller and LED. |
| Arrow keys, Page Up / Down, Home | Rotate, zoom and reset with the canvas focused |

The viewer follows physical key positions on its US layout. It distinguishes the left and right Shift, Ctrl, Option/Alt and Command/Windows keys. If the browser supplies only a modifier flag, the viewer uses the left key. Keypad digits, operators and Enter use their equivalents on the main keyboard. Browser and system shortcuts keep their usual behaviour. Some shortcuts and hardware keys such as Fn never reach the page. You can always click the Fn cap.

Keystrokes stay in the browser. Kern keeps no typing history. It saves the finishes you’ve found in local storage and remembers whether the opening animation has played in this tab. If storage is blocked, progress lasts until you close or reload the page.

## Sound

The viewer plays separate recordings for the downstroke and return of each key. The two thumb bars share a recording with different pitches and a 3 ms offset. As you lift the caps the strikes get shorter and brighter. Lift the switches out of the plate and the case resonance drops away. The cable, spring, brass weights and case use synthesised sounds.

Keyboard sounds from Mechvibes (https://mechvibes.com). The [Cherry MX Brown (PBT) recordings](https://github.com/hainguyents13/mechvibes/tree/7074575c7af03f9ea644e8fee3cdbd564b453a0f/soundpacks/keyboard/cherrymx-brown-pbt) are © Hai Nguyen, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The clips were trimmed, aligned, equalised, levelled, mixed to mono and resampled. [Credits](viewer/audio/credits.txt) are embedded in the standalone file. [The optional preparation script](viewer/audio/prepare.py) documents the edits. The builds use the included FLAC, a lossless copy of that WAV, and need no audio tools.

## Follow a keystroke

Fully separate the layers and hold **A**. The cap starts moving immediately. The stem takes up the slack, then the contacts close at 61% of travel. The amber line highlights the connection through the diode to a controller pin. After the contact has settled, the LED lights to indicate registration. The plate gives slightly as the stem bottoms out. Release the key and the contacts reopen at 50% travel.

On a physical keyboard the controller scans a matrix and filters brief contact bounce. The viewer illustrates this with a simplified route and a per-key indicator. It stretches time as the layers separate so you can see the steps. The browser has already received the input when the sequence starts. In the cutaway, drag up and down slowly near the actuation point to try a partial stroke.

## Change the model or the viewer

`scene/kern.js` builds the geometry and animation in Blender. `scene/chalk.js` defines the tray, removable grid and keycap profile. One unit equals a 19.05 mm key pitch. `scene/check.js` checks framing and clearances between moving parts across all 144 frames and samples the cable length and socket positions. `scene/finish.js` saves `Kern.blend` at frame 75. Save manual Blender edits under a different name: the next rebuild replaces this file.

`scene/export.js` exports the assembled geometry, both poses and the extended cable into `.work/`. `viewer/build.ts` uses them to generate `Kern.glb` and embed a compressed copy in `index.html`. `Kern.glb` stays plain glTF for other tools. The viewer’s copy ([viewer/model.ts](viewer/model.ts)) snaps vertices to about 5 µm and uses `EXT_meshopt_compression`.

The viewer adds the interactive details at runtime. The standalone GLB and optional Blender renders show the assembly animation in the original finish.

- `viewer/layout.ts` fits the 8.62-pitch lead between the moving plugs, including during a pluck. `viewer/parts.ts` calculates individual key and switch positions directly from the slider so separation can reverse at any point.
- `viewer/input.ts` handles physical keys, modifiers and symbol pairs. `viewer/play.ts` maps these and pointer gestures to the model. `viewer/sound.ts` mixes the recordings and material resonances according to key position, separation and contact with the case.
- `viewer/stroke.ts` controls travel and contact timing. `viewer/signal.ts` adds the plate deflection and the highlighted circuit.
- `viewer/inspection.ts` pairs the selected keycap with an illustrative switch cutaway on a small test board. `viewer/optics.ts` aligns the two views during the camera move and focuses on the spring and contacts.
- `viewer/finish.ts` generates the plastic grain, brushed metal, interior mouldings and underside marks locally.
- `viewer/palettes.ts` defines each finish. `viewer/editions.ts` applies it to the board and cutaway. `viewer/switcher.ts` keeps the controls and saved collection in sync.

With reduced motion enabled, the viewer skips the camera flight, automatic layer animation, spins, inertia and rebound. The slider, physical typing, direct dragging and contact indicator remain available.

After editing only the viewer code or HTML template, reuse the existing exports:

```sh
node viewer/build.ts
```

The generated scene, model, viewer and optional Blender renders are ignored by Git. Baku’s build log is in `.work/build.jsonl`.

## Development and checks

Use [just](https://just.systems/), Node.js 26, npm and Baku as above. `just run` also needs Python 3 for its local HTTP server.

```sh
just setup       # Install both npm locks and the Playwright Chromium shell
just check       # Run the same verification as GitHub Actions
just run         # Build and serve dist/ at http://127.0.0.1:5187
```

`just fmt` writes Oxfmt changes to the viewer and deployment TypeScript. `just lint` runs type-aware Oxlint. Baku runs the JavaScript in `scene/` and `concepts/` directly. `npm run typecheck` checks the viewer, tools and tests in strict mode, then checks `cloudflare.config.ts` separately with Worker globals.

`just test` runs the unit tests and 250 Tear simulations of switch travel, bounce and registration on a virtual clock (seed 42). `just stress 42` runs 10,000 sequences; change the seed to explore another set. On failure, use the printed `PBT_REPLAY` command to repeat the minimized sequence.

`just check` verifies formatting without rewriting source, runs lint and builds the site (`just build`), including all 144 scene frames, type checks and regular tests. It then runs `npm run test:browser`, which reuses the scene exports to build `index.html` and `dev.html`. The muted desktop and touch checks use temporary profiles and exercise keyboard navigation, the cutaway, saved progress, reduced motion and blocked storage. The development build uses separate local storage. Share only `index.html` for the standalone viewer.

Only the optional audio edit needs [uv](https://docs.astral.sh/uv/) and Python 3.12 or newer. To replace the bundled samples from the original pack, run `uv run --locked viewer/audio/prepare.py /path/to/cherrymx-brown-pbt`.

## Website

Cloudflare Workers Builds watches `main` on GitHub. Each push runs `npm run build` and, if the build, type check and tests pass, `npm run deploy`. Only `dist/` goes live at [kern.christianrotzoll.com](https://kern.christianrotzoll.com/). Unlike the offline `index.html`, the site downloads the model and recordings as separate, content-hashed files.

After `just setup`, build and inspect the deployment without publishing:

```sh
just dry-run
```

The site build regenerates the model and viewer from source. On Linux x86-64, if `ba` is missing, the build downloads Baku 0.7.5 and verifies its SHA-256 checksum. The WebGL fallback uses the two stills and video in `assets/renders/`. To refresh them, run `./rebuild.sh --renders` and copy `Kern-assembled.png`, `Kern-exploded.png` and `Kern.mp4` into that directory.

To host a fork, change the Worker name and domain in [cloudflare.config.ts](cloudflare.config.ts) and the social URLs in [viewer/page.html](viewer/page.html).

## Remake the demo

The keys type a short message. Watch the orange highlights to read it. The MP4 uses the viewer’s mechanical sounds in stereo. The looping GIF is silent.

After the regular build, install FFmpeg and gifsicle. Run the first command once to install the matching headless Chromium:

```sh
viewer/node_modules/.bin/playwright-core install chromium --only-shell
node viewer/demo/render.ts
```

Edit [the keystrokes and pauses](viewer/demo/score.ts) or [the camera move](viewer/demo/film.ts). Run `node viewer/demo/render.ts --proof` for a contact sheet in `.work/proof/proof.png`. The full render captures 750 frames at 1920 × 1280 and 60 fps, then writes `assets/demo/hero.mp4` and `assets/demo/hero.gif`. Allow about 2 GB for temporary frames in `.work/demo/`.

## Optional renders

```sh
./rebuild.sh --renders
```

This also runs Cycles for two PNGs (2560 × 1440 assembled, 2400 × 2160 exploded) and a silent 1200 × 1080 MP4 loop at 24 fps. Allow several minutes and space for 144 frames under `.work/frames/`. Open [the render gallery](renders.html) separately.

## Separate design studies

Run `bash concepts/render.sh` to render the original and three Dieter Rams–inspired studies at 2560 × 1440. Open [the comparison](concepts/index.html) and use **← / →** or **0–3** to switch between views. If ImageMagick is available, the script also makes `concepts/comparison.png`.

The comparison preserves the original concept images. The script starts each study from the prototype geometry with `original: true`, then applies `concepts/studies.js`. All four share the same camera, lighting, legends and 62 key positions. The script leaves the working Kern assembly and the viewer untouched.

## Licence

Kern’s original code and documentation are [MIT licensed](LICENSE). The model and media are [CC BY 4.0](LICENSES/CC-BY-4.0.txt). See [Credits and licences](CREDITS.md) for the font, Three.js, sound recordings and how to credit the demo. In the standalone viewer, select **©** or open `index.html#credits` to read the notices offline.
