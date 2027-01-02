---
name: bjs-review
description: Reviews Babylon.js code for domain-specific correctness issues that a generic code reviewer would miss — leaked GPU resources, shared-material mutation, misused thin instances or InstancedMesh, mixed quaternion/Euler rotation, unsafe mesh.metadata casts, inconsistent tree-shaken imports, and physics/async-init ordering bugs. Complements (does not replace) generic code review. Use when the user wants a Babylon.js-specific review of a diff or file, or mentions Babylon.js correctness/gotchas in their code. Triggers on "review my babylon.js code", "babylon.js code review", "check my babylon.js scene code for bugs". Takes no arguments to print full usage.
---

# bjs-review

A domain-specific lens, not a general bug hunt — this environment's own generic code-review skill already covers correctness/simplification/efficiency broadly; this skill exists specifically because that generic pass doesn't know Babylon.js's non-obvious pitfalls (see `../bjs-reference/reference/babylonjs-full/gotchas.md`, the primary source here). Run them together, not as substitutes for each other. Part of `bjs-skillkit`.

## Usage

No flags → print this block and stop:

```
bjs-review — Babylon.js-specific review lens

  --scope diff|staged|file|dir   default: diff (current branch diff)
  --path <path>                  required for --scope file|dir
  --focus gotchas|performance|memory|all   default: all

Examples:
  bjs-review
  bjs-review --scope file --path src/render/RenderSystem.ts
  bjs-review --focus memory
```

## Procedure

1. Resolve the scope: `diff` (git diff against the base branch), `staged` (staged changes), or `file`/`dir` (explicit `--path`).

2. For each changed/reviewed Babylon.js file, check against `../bjs-reference/reference/babylonjs-full/gotchas.md` systematically:
   - Mixed `rotation`/`rotationQuaternion` usage on the same mesh.
   - `mesh`/`material`/`texture` created without a corresponding `dispose()` anywhere reachable (especially in scene-teardown / `GameScene.dispose()` paths, per `../bjs-reference/reference/gamedev/scene-state-machine.md`) — this is the highest-value single check, since leaks here are silent until memory pressure shows up much later.
   - Shared-material mutation (a material assigned to more than one mesh, then having a property changed) without an explicit clone.
   - `InstancedMesh` usage where a different per-instance material is being attempted (not supported — see `../bjs-reference/reference/babylonjs-full/meshes.md`).
   - `mesh.metadata` accessed via `as unknown as X` casts instead of a typed helper (`../bjs-reference/reference/swe-principles/typescript-conventions.md`).
   - Inconsistent import style — mixing `import * as BABYLON from "@babylonjs/core"` with deep tree-shaken imports in the same file.
   - `Observable.add()` calls whose returned `Observer` reference is discarded where an unsubscribe is clearly needed later (scene/feature teardown paths).
   - Physics: any `PhysicsAggregate`/physics-API usage not clearly gated behind the resolved `HavokPhysics()` promise (`../bjs-reference/reference/babylonjs-full/physics.md`).
   - `scene.useRightHandedSystem` mismatches when mixing hand-authored math with imported glTF content.

3. `--focus performance`: narrow to the subset of the above with direct performance impact (instancing misuse, missing disposal under a hot reload/respawn path) rather than running the full `bjs-performance-audit` checklist — for a genuine performance review, point the user at `bjs-performance-audit` instead, this flag is for "is there an obvious Babylon.js perf mistake in this diff," not a full audit.

4. `--focus memory`: narrow to disposal/leak-shaped findings specifically (undisposed meshes/materials/textures, discarded `Observer` references, event listeners added without removal in teardown).

5. **Report format**: one finding per item, each with file/line, a one-sentence description of the concrete failure scenario (not just "this could be a problem" — state what breaks and under what condition, e.g. "revisiting this scene a second time will leak the mesh from the first visit because `dispose()` doesn't call `mesh.dispose()`"), and a suggested fix citing the relevant `reference/` file.

## Notes

- If nothing from the gotchas checklist applies to the reviewed scope, say so plainly rather than inventing lower-confidence findings to fill a report.
