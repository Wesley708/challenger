# Babylon Lite vs. Full Babylon.js — Feature & Performance Comparison

Source: `BabylonJS/Babylon-Lite` repo/README + project announcements. Verified 2026-08-28 — **re-check this file specifically before trusting it**: closing the feature gap with full Babylon.js is the Lite project's explicitly stated top priority, so this list moves faster than the rest of `/reference`.

## Bundle size & performance (measured, not marketing rounding)

| Metric | Babylon Lite vs. full Babylon.js |
|---|---|
| Gzipped JS | ~19× smaller on average; up to ~50× smaller on focused scenes |
| Uncompressed JS | ~30× smaller on average |
| Concrete example (BoomBox PBR scene) | 34 KB vs. 675 KB gzipped (84.5 KB vs. 2.8 MB raw) |
| Frame time (RAF CPU time) | ~3–4× faster |
| Startup time | ~2.5× faster |
| Memory usage | ~5× lower |
| Visual output | Pixel-identical to the equivalent full-Babylon.js scene |

These numbers come from the same rendering math reimplemented data-oriented, not from dropping quality.

## What Lite has

Core rendering pipeline sufficient for the getting-started example: engine/scene bootstrap, cameras (`ArcRotateCamera` equivalent), lights, meshes (including procedural shapes), PBR materials, environment loading, basic shadows (ESM directional shadow generator), mirrored meshes (opt-in), standard vertex colors (opt-in).

## What Lite does not (yet) have / is not designed to have

- **No WebGL fallback, ever** — this is a permanent design constraint, not a temporary gap.
- Feature parity with full Babylon.js's much larger surface (Havok physics integration, WebXR, `@babylonjs/gui` 2D/3D UI toolkit, Node Material/Geometry/Particle editors, Frame Graph, Gaussian Splatting, glTF/USDZ import-export tooling, post-processing pipeline breadth) is a **work in progress**, landing as isolated tree-shakable modules over time — do not assume something is missing without checking current Lite docs/changelog first.
- Class-based mental model and full Babylon.js's `Vector3`/`Color3`/`Matrix` types don't exist — see `porting-guide.md`.

## Decision guidance for `bjs-scaffold --engine`

Choose **Lite** when: bundle size / cold-start time is a hard product requirement, target devices are guaranteed WebGPU-capable, and the required feature set (check against "What Lite has" above) is genuinely covered.

Choose **full Babylon.js** when: you need WebGL fallback for compatibility, you need any feature still missing from Lite (physics, XR, GUI, node editors are the most common blockers as of this verification date), or the project is likely to grow into needing those before Lite catches up.

When unsure, full Babylon.js is the lower-risk default — it can always be narrowed down later; a Lite project that later needs an unshipped feature has no fallback within Lite itself.
