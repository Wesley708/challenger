---
name: bjs-mobile-check
description: Checks a Babylon.js project's readiness for the mobile web browser and desktop browser — touch input handling, viewport/resize behavior, device capability detection, and texture budgets. Use when the user asks about mobile support, touch controls, or responsive canvas sizing for a Babylon.js project. Triggers on "babylon.js mobile support", "touch controls not working", "babylon.js responsive canvas", "is my babylon.js app mobile-ready". Takes no arguments to print full usage.
---

# bjs-mobile-check

Browser-based mobile web vs. desktop web checklist — a distinct concern from `bjs-performance-audit` (which reviews the render pipeline itself). Native/installable packaging (PWA, Electron, Capacitor, Babylon Native) is out of scope for now — see `../bjs-reference/reference/performance/mobile-desktop-targets.md`'s scope note. Uses that file as the primary source. Part of `bjs-skillkit`.

## Usage

No flags → print this block and stop:

```
bjs-mobile-check — mobile web / desktop web readiness checklist

  --target mobile|desktop|both   default: both
  --report <path>                default: print inline

Examples:
  bjs-mobile-check
  bjs-mobile-check --target mobile --report mobile-report.md
```

## Procedure

1. Resolve `--engine` from `.bjs/config.json` if present — a Lite project has a hard WebGPU requirement with no fallback (see `../bjs-reference/reference/babylonjs-lite/overview.md`), which changes what "mobile-ready" can even mean for it; state this upfront rather than checking for a WebGL fallback that a Lite project can't have by design.

2. **Input** (`--target mobile` or `both`): grep for mouse-only event handling (`mousedown`/`mousemove` without a corresponding `PointerEventTypes`-based or touch-aware path); check for gesture-guard code (pinch/double-tap-zoom suppression) if targeting iOS Safari; check tap-target sizing in any HTML-overlay UI against touch-friendly minimums.

3. **Viewport & resize** (both targets): check for a `window.resize` → `engine.resize()` wiring; for `--target mobile`, also check for safe-area CSS handling on overlay UI.

4. **Device capability detection** (both targets): for `--engine full`, confirm the WebGPU→WebGL2 fallback path (`../bjs-reference/reference/babylonjs-full/core-concepts.md`) is actually present and not just aspirational; check for any adaptive-quality mechanism (frame-time-based step-down) versus a fixed-quality assumption — matters more for `--target mobile`, worth checking either way.

5. **Texture & asset budgets** (both targets, weighted more heavily for `--target mobile`): cross-reference actual texture file sizes/formats in the project against `../bjs-reference/reference/performance/profiles.md`'s per-profile table for the project's `--profile`; flag uncompressed textures where KTX2/Basis would apply.

6. **Output**: a checklist report (done / missing / not-applicable per item), grouped by the sections above, filtered to the selected `--target`. `--report <path>` writes it as markdown instead of printing inline.
