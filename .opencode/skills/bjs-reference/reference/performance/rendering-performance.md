# Rendering Performance Strategy (Cross-Engine)

Engine-agnostic strategy layer above `../babylonjs-full/performance.md` (full-engine-specific API) — used by `bjs-performance-audit` for the parts of a review that apply regardless of `--engine`.

## Priority order when auditing a scene

1. **Draw-call / instancing strategy first.** Wrong choice here (see `../babylonjs-full/meshes.md`'s comparison table) dominates everything else — no amount of flag-tuning fixes "1000 individual clones where thin instances belong."
2. **Culling & visibility.** Is anything off-screen or occluded still being processed? Frustum culling is automatic; verify it isn't defeated by disabling it globally for convenience, and check whether occlusion queries or a selection octree are warranted for the scene's density.
3. **Material/shader cost.** Shared vs. duplicated materials, `StandardMaterial` vs. `PBRMaterial` choice per object (see `../babylonjs-full/materials.md` — cost framing corrected there), frozen materials for static objects.
4. **Per-frame allocations.** Anything allocating objects (new `Vector3`, array literals, closures) inside a `registerBeforeRender`/render-loop callback is GC pressure that compounds at 60fps — reuse pre-allocated scratch objects instead.
5. **Lighting.** Many dynamic lights on pre-v9 patterns (manual light-count capping) vs. Clustered Lighting (v9+, see `../babylonjs-full/whats-new-v9.md`).
6. **Scene-level flags last** (`freezeActiveMeshes`, `ScenePerformancePriority`, etc.) — these are real wins but they're tuning on top of a sound structural choice, not a substitute for one.

## Instancing strategy — quick reference

See the full comparison table in `../babylonjs-full/meshes.md`. The one-line version: clones for few+independent, `InstancedMesh` for moderate+uniform-material, thin instances for large counts of visually-identical geometry, `MergeMeshes` for fully static never-moving geometry.

## Snapshot Rendering — when it applies

Records the GPU command sequence once and replays it. Genuine win for scenes that are static or nearly so frame-to-frame (product viewers, architectural walkthroughs, UI-heavy screens with a mostly-idle background scene) — **not applicable** to anything with continuous simulation/animation, which is most of a scene's frames by definition once it's actually playing.

## Babylon Lite note

Lite's data-oriented design (see `../babylonjs-lite/overview.md`) means several of these concerns (per-frame allocation discipline, explicit registration) are closer to load-bearing correctness than optional tuning — a Lite scene that never calls `addToScene` doesn't render at all, it isn't a performance regression. `bjs-performance-audit --engine lite` should check Lite-specific opt-in features (mirrored meshes, vertex colors — see `../babylonjs-lite/porting-guide.md`) rather than full-engine-specific flags that don't exist in Lite's API.

## Profiling before optimizing

Use `SceneInstrumentation`/`EngineInstrumentation` (full engine, see `../babylonjs-full/performance.md`) to find the actual bottleneck before applying any of the above speculatively — "optimize everything" wastes effort on parts that were never the bottleneck and adds code complexity without measurable benefit.
