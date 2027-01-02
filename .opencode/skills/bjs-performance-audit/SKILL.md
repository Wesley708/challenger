---
name: bjs-performance-audit
description: Reviews a Babylon.js project's rendering and runtime performance against a declared quality/performance/balanced profile — checks instancing strategy, culling, material cost, per-frame allocations, lighting approach, and scene-level optimization flags, and can apply safe automatic fixes. Use when the user asks whether their Babylon.js scene is optimized, reports low FPS, high draw calls, or wants a performance review of their Babylon.js code. Triggers on "babylon.js performance review", "is my scene optimized", "babylon.js fps drop", "too many draw calls", "optimize my babylon.js game". Takes no arguments to print full usage.
---

# bjs-performance-audit

Reviews against the concrete parameter tables in `../bjs-reference/reference/performance/profiles.md`, using the priority-ordered checklist in `../bjs-reference/reference/performance/rendering-performance.md` and (for `--engine full`) the flag-level detail in `../bjs-reference/reference/babylonjs-full/performance.md`. Part of `bjs-skillkit`.

## Usage

No flags → print this block and stop:

```
bjs-performance-audit — profile-driven Babylon.js performance review

  --profile quality|performance|balanced   default: read from .bjs/config.json, else asked
  --target mobile|desktop|both             default: both
  --report <path>                          write a markdown report; default: print inline
  --fix                                    apply only safe, reversible fixes; everything else is reported, not changed

Examples:
  bjs-performance-audit
  bjs-performance-audit --profile performance --target mobile --fix
  bjs-performance-audit --report perf-report.md
```

## Procedure

1. Resolve `--profile` (from `.bjs/config.json` if not explicitly given; ask if neither is available) and `--engine` (same source) — the review baseline and which reference file's flag-level detail applies both depend on this.

2. Walk the priority order from `../bjs-reference/reference/performance/rendering-performance.md`:
   1. **Instancing strategy** — grep for repeated `MeshBuilder.Create*`/clone calls that look like they should be thin instances or `InstancedMesh` per the comparison table in `../bjs-reference/reference/babylonjs-full/meshes.md`; flag mismatches against the object counts actually found.
   2. **Culling & visibility** — check whether frustum culling is disabled anywhere without justification, whether occlusion queries/selection octrees are warranted given scene density.
   3. **Material/shader cost** — flag `PBRMaterial` used on high-count/low-visual-impact objects where `StandardMaterial` would suffice (per the corrected framing in `../bjs-reference/reference/babylonjs-full/materials.md` — do not flag PBR usage itself as a problem, only its use where cost isn't earning its keep), unshared materials that could be shared, missing `material.freeze()` on static materials.
   4. **Per-frame allocations** — grep render-loop callbacks (`registerBeforeRender`, `onBeforeRenderObservable`) for object/array literals or `new Vector3(...)`-style allocations inside the hot path.
   5. **Lighting** — count simultaneous dynamic lights per material; if above the profile's Clustered Lighting threshold (`../bjs-reference/reference/performance/profiles.md`) and `--engine full`, flag as a Clustered Lighting candidate (v9+, see `../bjs-reference/reference/babylonjs-full/whats-new-v9.md`).
   6. **Scene-level flags** — check for `ScenePerformancePriority`, `freezeActiveMeshes`, `skipPointerMovePicking`, and Snapshot Rendering candidacy (only flag Snapshot Rendering for scenes that are actually static/near-static — see the applicability note in `../bjs-reference/reference/performance/rendering-performance.md`).

3. **`--engine lite` scenes**: skip full-engine-only flags entirely; instead check Lite-specific correctness (which doubles as performance here — a missing `addToScene` isn't a slow render, it's no render) per `../bjs-reference/reference/babylonjs-lite/porting-guide.md`'s opt-in feature list.

4. **`--target mobile`**: additionally weight texture-size and shadow-resolution findings more heavily per `../bjs-reference/reference/performance/profiles.md`'s per-profile table, and note (don't duplicate) that platform/input/packaging concerns belong to `bjs-mobile-check`, not this skill.

5. **Profile before prescribing where possible** — if `SceneInstrumentation`/`EngineInstrumentation` data is available or obtainable, use it to confirm which findings are the actual bottleneck rather than reporting every deviation as equally urgent; rank findings by likely impact, not just by rule violated.

6. **`--fix`**: apply only changes that are safe and reversible without behavioral risk — e.g. adding `material.freeze()` to a material with no runtime mutation found anywhere in the codebase, enabling `skipPointerMovePicking` when no code relies on hover-picking. Anything context-dependent (swapping instancing strategy, changing material types, restructuring the render loop) is reported with a suggested change, never auto-applied.

7. **Output**: findings ranked by likely impact, each citing the specific file/line and the `reference/` source backing the recommendation. `--report <path>` writes this as markdown instead of printing inline.
