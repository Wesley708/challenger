---
name: bjs-sketch
description: Generates a single, zero-build HTML file with Babylon.js loaded from CDN script tags — for trying out a visualization/game idea directly in a browser in under a minute, before committing to a full bjs-scaffold project. Use when the user wants to quickly prototype, sketch, or try out a Babylon.js idea without setting up npm/Vite/TypeScript, or asks for a minimal single-file Babylon.js demo. Triggers on "quick babylon.js prototype", "sketch a babylon.js idea", "single file babylon.js demo", "try this out without a full project", "babylon.js playground-style file". Takes no arguments to print full usage.
---

# bjs-sketch

Produces one self-contained HTML file — Babylon.js loaded via CDN `<script>` tags, no npm/Vite/TypeScript/build step at all — for validating whether an idea is worth a real project before running `bjs-scaffold`. The earliest possible rung on the "idea → tested → developed further" ladder this skillkit is built around. Part of `bjs-skillkit` (see the repo root `README.md` for the full skill list and `bjs` for lifecycle guidance).

## Usage

Called with no flags and nothing descriptive to go on, print exactly this usage block and stop. Called with a free-text description — explicit `--idea "..."` or written as the request itself — treat it as `--idea`'s input and follow step 1 instead.

```
bjs-sketch — quick, zero-build Babylon.js prototype

Optional:
  --idea "<free text>"       describe the idea in your own words — inferred into --name/--template per
                              bjs-reference/reference/project-structure/idea-to-flags.md and
                              scene-templates.md, confirmed with you before writing
  --name <string>            default: sketch — used for the output file name (<name>.sketch.html)
  --template default|orbit-viewer|topdown|isometric-perspective|first-person|third-person|
             dataviz-globe|dataviz-plane|physics-playground
                              default: default — see bjs-reference/reference/project-structure/scene-templates.md
                              (first-person, physics-playground: full Babylon.js semantics only, see Notes)
  --assets                    wire in the loaders CDN script + a glTF-loading example
  --dir <path>                default: current directory

Examples:
  bjs-sketch --idea "a lazy orbiting camera around a shiny sphere for a product page"
  bjs-sketch --name globe-demo --template dataviz-globe
```

## Procedure

1. **If `--idea` was given** (explicitly or as the request itself): apply `../bjs-reference/reference/project-structure/idea-to-flags.md`'s `--name`/`--template` inference (the rest of that file's flags don't apply here — no project type, engine, or backend to choose). Present the inferred set with a one-sentence rationale each and confirm before proceeding — same rule as `bjs-scaffold`, never silently final.

2. **Refuse if run inside an existing `bjs-scaffold` project** (a `.bjs/config.json` is present in the target directory) — `bjs-sketch` is for the "before there's a project yet" stage; suggest `bjs-feature` or direct editing instead for an existing project.

3. **Write `<name>.sketch.html`** (`--dir` or current directory) containing:
   - A full-viewport `<canvas id="renderCanvas">` (zero-margin `<body>`, `overflow:hidden`, `touch-action:none` on the canvas).
   - `<script src="https://cdn.babylonjs.com/babylon.js"></script>` (core UMD build — matches Babylon.js's own Playground/doc examples; re-confirm this path is still current if it's been a while since this skillkit's last freshness check, same discipline as `bjs --check-freshness` applies elsewhere).
   - `<script src="https://cdn.babylonjs.com/loaders/babylonjs.loaders.min.js"></script>` only if `--assets`.
   - The Inspector, loaded lazily on first `i` keypress by appending a `<script src="https://cdn.babylonjs.com/inspector/babylon.inspector.bundle.js">` tag at that point (not loaded eagerly) — the CDN/global-script translation of the pattern in `../bjs-reference/reference/babylonjs-full/debug-tooling.md`.
   - One inline `<script>` with the real scene code for the resolved `--template`, written against the global `BABYLON.*` namespace (no `import`/`export` — this file is not a module) per `../bjs-reference/reference/project-structure/scene-templates.md`'s "Reuse in `bjs-sketch`" section — real working content for that template, not a stub.
   - The FPS overlay from `debug-tooling.md`, copied verbatim — it's already plain DOM/JS, nothing to translate.
   - A short HTML comment at the top of the file: what this is, the idea text verbatim if `--idea` was used, and the promotion steps from step 4 below.

4. **State the promotion path** (in the file's header comment and directly to the user): once the idea looks right, run `bjs-scaffold` with matching `--type`/`--engine`/`--template` flags, then move this file's scene-construction code into the generated starter scene, converting global `BABYLON.X` calls to the tree-shaken deep imports `../bjs-reference/reference/babylonjs-full/gotchas.md` requires (`import { X } from "@babylonjs/core/...";`). This is a manual step in v1 — `bjs-sketch` doesn't auto-convert its output into a scaffolded project.

5. **Actually run it before calling the sketch done** — launch via the generic `/run` skill (or tell the user to just open the file / drag it into a browser tab), rather than treating a code read as verification. Scene-construction bugs (reversed triangle winding, a rendering primitive that silently draws nothing, wrong picking behavior) routinely look correct on inspection and only surface once actually rendered — don't skip this step just because there's no build to run.

## Notes

- **Full Babylon.js semantics only — no `--engine` flag at all.** Babylon Lite's own getting-started guidance assumes "a modern ESM bundler" (see `../bjs-reference/reference/babylonjs-lite/getting-started.md`); there's no verified zero-build CDN path for it in this skillkit's reference material, so this skill doesn't offer a Lite mode rather than guessing at one. If Lite specifically is what's being explored, go straight to `bjs-scaffold --engine lite`.
- **WebGPU is available within this full-engine CDN build**, separately from the `--engine lite` question above — `cdn.babylonjs.com/babylon.js` exposes `BABYLON.WebGPUEngine` alongside `BABYLON.Engine` (confirmed by inspecting the bundle). Feature-detect and fall back rather than assuming WebGPU support:
  ```js
  let engine;
  if (BABYLON.WebGPUEngine && (await BABYLON.WebGPUEngine.IsSupportedAsync)) {
    engine = new BABYLON.WebGPUEngine(canvas);
    await engine.initAsync();
  } else {
    engine = new BABYLON.Engine(canvas, true);
  }
  ```
  This is still full Babylon.js (WebGL fallback intact) — not a substitute for `--engine lite` when bundle size is the actual goal.
- No `package.json`, `tsconfig`, test setup, `.bjs/config.json`, or `docs/ARCHITECTURE.md` — deliberately below even a minimal `bjs-scaffold` project's ceremony. Wanting any of that is the signal to run `bjs-scaffold` instead of growing this skill into a second scaffolder.
- Scene composition per `--template` must match `../bjs-reference/reference/project-structure/scene-templates.md` exactly, just translated to the global-namespace style — a different starter scene here than `bjs-scaffold` would produce for the same template defeats the point of a straightforward promotion copy.
- `--template first-person`/`physics-playground` here mean the same full-engine-only shapes (UniversalCamera/collision, Havok physics) that `scene-templates.md` describes — there's no Lite ambiguity to resolve since this skill has no Lite mode to begin with.
- **Fetching a large external dataset or texture (not the zero-dependency default) needs an explicit loading overlay and a stated serving requirement.** A sketch that `fetch()`s a large local JSON file or loads a multi-MB texture by relative path will fail — silently or with a confusing error — under `file://` (the double-click-to-open path this skill otherwise promises): CORS blocks local `fetch()`, and texture loading is unreliable there too. If the idea needs this (a real-world dataset, an 8K texture, anything sizeable), say so explicitly in both the file's header comment and directly to the user: serve the directory locally (`npx serve` or `python3 -m http.server`) rather than opening the file directly. Show a loading overlay (`Promise.all` over the fetch/texture-load promises, dismissed on completion) rather than a blank canvas while multi-MB assets load.
