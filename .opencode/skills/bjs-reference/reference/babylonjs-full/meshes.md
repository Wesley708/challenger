# Meshes — Builders, Transforms, Instances, Thin Instances

Applies to `@babylonjs/core` v9.x.

## Builders

`MeshBuilder.Create*` functions (`CreateSphere`, `CreateGround`, `CreateBox`, `CreatePolygon`, ...) take an options object: `updatable`, `sideOrientation`, `faceUV`, `faceColors` are the common ones. `CreatePolygon` requires the `earcut` package as a peer dependency for triangulation — a common "works in the playground, breaks in my bundler" surprise if it's not installed.

## `TransformNode` vs. empty `Mesh`

Use `TransformNode` for pure hierarchy/pivot nodes that don't render anything (grouping, pivots, attachment points). Don't create an empty `Mesh` for this — it carries rendering-pipeline overhead a `TransformNode` doesn't.

## Instances, thin instances, clones — pick correctly

| Approach | Draw calls | Per-instance material | Per-instance culling | Best for |
|---|---|---|---|---|
| `Mesh.clone()` | 1 per clone | Yes | Yes | Few (<~50) objects needing independent materials/behavior |
| `InstancedMesh` (`mesh.createInstance()`) | 1 (batched) | **No** — inherits source material | Yes | Moderate counts, uniform material, need individual picking/culling |
| Thin instances (`thinInstanceAdd`/`thinInstanceSetBuffer`) | 1 (batched) | No — shared material, but per-instance custom attributes possible | **No** — single shared bounding box, all-or-nothing visibility | Large counts (hundreds–thousands) of visually-identical geometry, e.g. foliage, debris, particle-like meshes |
| `Mesh.MergeMeshes()` | 1 (static) | No — one material for the merged result | No — merged into one mesh | Fully static geometry that never moves independently |

**Instances do not support per-instance materials** — this is the most common mistake: reach for clones instead if instances need different materials, don't fight `InstancedMesh` into supporting it.

## Thin instances in practice

```ts
sourceMesh.thinInstanceSetBuffer("matrix", matrixData, 16); // batch set — preferred over per-instance thinInstanceAdd in a loop
sourceMesh.thinInstanceSetBuffer("color", colorData, 4);
sourceMesh.thinInstanceRegisterAttribute("customData", 1); // custom per-instance shader input
sourceMesh.thinInstanceSetAttributeAt("customData", index, value);
sourceMesh.thinInstanceEnablePicking = true; // opt-in, has a real perf cost — leave off unless you need per-instance picking
```

Limitations to plan around: single shared bounding box for the whole batch (breaks per-instance frustum culling — fine for tight clusters, bad for instances scattered across a huge area), visibility is all-or-nothing for the batch, and cloning a thin-instanced mesh's geometry requires `sourceMesh.makeGeometryUnique()` first or the clone shares (and corrupts) the same instance buffer.

## Picking

`scene.pick(x, y)` for single-point picking; for frequent picking against many meshes, disable pointer-move picking globally (`scene.skipPointerMovePicking = true`) and pick explicitly on click/tap instead — see `../performance/rendering-performance.md`.
