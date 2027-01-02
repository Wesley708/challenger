# Performance — Scene, Mesh, Material Optimization

Applies to `@babylonjs/core` v9.x. Used by `bjs-performance-audit`. See also `../performance/rendering-performance.md` (cross-engine strategy) and `../performance/profiles.md` (how `--profile` maps to these settings).

## Corrected up front: material cost

**`PBRMaterial` is not a performance optimization over `StandardMaterial`** — it's more expensive per pixel (IBL sampling, more complex shader). If you find advice claiming otherwise, it's wrong; see `materials.md`. The real material-perf levers are: share materials across meshes wherever visually acceptable, call `material.freeze()` once a material stops changing, and prefer `StandardMaterial` specifically where photorealism isn't the goal.

## Scene-level flags (the highest-leverage, lowest-effort wins)

| Flag | Effect |
|---|---|
| `scene.skipPointerMovePicking = true` | Stops picking on every pointer-move; pick explicitly on click/tap instead |
| `scene.freezeActiveMeshes()` | Freezes the active-mesh list for scenes where visibility doesn't change frame to frame (static camera-relative culling) |
| `scene.blockMaterialDirtyMechanism = true` | Skips material dirty-flag propagation when you're not changing materials at runtime |
| `mesh.freezeWorldMatrix()` | Skips world-matrix recompute for meshes that never move |
| `mesh.doNotSyncBoundingInfo = true` + `mesh.alwaysSelectAsActiveMesh = true` | Pair for static meshes you don't want bounding-info recalculated for, while keeping them always rendered |
| `ScenePerformancePriority.Intermediate` / `.Aggressive` | One-line preset that auto-enables a bundle of the above at increasing aggressiveness — start here before hand-tuning individual flags |

## Culling & LOD

Frustum culling is automatic; the culling *strategy* is tunable (`AbstractMesh.CULLINGSTRATEGY_STANDARD` vs. `_OPTIMISTIC_INCLUSION` variants) for scenes with many small meshes. Selection octrees (`scene.createOrUpdateSelectionOctree()`) help large static scenes. Occlusion queries add GPU-side "don't even shade what's hidden behind other geometry" culling — worth it for dense indoor scenes, wasted overhead for sparse outdoor scenes.

## Instancing strategy

See `meshes.md`'s comparison table — get this choice right first; it dominates draw-call count more than any flag above.

## Snapshot Rendering

`scene.snapshotRendering = true` (with `SnapshotRenderingMode`) records the GPU command sequence once and replays it — a major win for **static or mostly-static** scenes (product viewers, architectural walkthroughs) where nothing changes frame to frame; not applicable to scenes with continuous animation/simulation.

## Lighting

v9's Clustered Lighting (see `whats-new-v9.md`) is the current answer for "many dynamic lights" — reach for it before manually capping light count or baking everything to lightmaps, unless targets don't support it.

## Monitoring

```ts
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
const instr = new SceneInstrumentation(scene);
instr.captureFrameTime = true;
// instr.frameTimeCounter.average, .activeMeshesEvaluationTimeCounter, etc.
```

`EngineInstrumentation` covers GPU-side timing (`gpuFrameTimeCounter`) where the underlying API supports timestamp queries. Use these to find the actual bottleneck before applying flags speculatively — profile first.

## Memory

Dispose GPU resources explicitly when done: `mesh.dispose()`, `texture.dispose()`, `material.dispose()` — Babylon.js does not garbage-collect GPU-side buffers/textures just because the JS object goes out of scope (see `gotchas.md`).
