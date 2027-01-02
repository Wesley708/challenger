# Babylon Lite — Overview

Source: `BabylonJS/Babylon-Lite` repo docs. Verified 2026-08-28 — see `reference/freshness/version-matrix.md`.

## What it is

Babylon Lite is a ground-up rewrite, not a trimmed build of full Babylon.js. It is **WebGPU-exclusive** — no WebGL fallback, no legacy wrappers, no abstraction layers for older APIs. It trades "runs everywhere" for "extremely small and fast where it runs."

## Architectural model

Full Babylon.js is class-based and object-oriented (`new Mesh()`, `new PBRMaterial()`, methods on long-lived instances). Babylon Lite is **data-oriented and functional**:

- Cameras, lights, meshes, and materials are **plain state objects** — no methods, no hidden back-references.
- Everything is created via **factory functions** (`createSphere()`, `createHemisphericLight()`, `createPbrMaterial()`) instead of constructors.
- Objects do **not** auto-register with a scene. You must explicitly call `addToScene(scene, entity)`.
- A function you never call is stripped from your bundle entirely — this is what makes the tree-shaking so aggressive compared to class hierarchies with inherited methods.

## Why it exists

Full Babylon.js optimizes for feature breadth and API stability across a huge surface (WebGL1/2, WebGPU, XR, physics, GUI, node editors, ...). Babylon Lite optimizes for one thing: the smallest, fastest path to a **pixel-identical** rendered frame. It is built and maintained by the same team as full Babylon.js — not a fork, not a competing project — explicitly described as "one family" serving different points on the size/breadth trade-off.

## When to reach for it

Good fit: bundle size or startup time is a hard constraint (mobile web, ad units, e-commerce product viewers, embedded widgets), or you're targeting only modern WebGPU-capable browsers/devices by design.

Not yet a safe default for: anything that needs WebGL fallback (older devices, Safari versions without WebGPU, some Android WebViews), or that needs a full-Babylon.js-only feature not yet ported to Lite (see `feature-comparison.md` — Lite's feature set is actively growing, so re-check before assuming something is missing).

See `getting-started.md` for setup, `feature-comparison.md` for the size/perf numbers and what's covered, and `porting-guide.md` for migrating an existing full-Babylon.js project.
