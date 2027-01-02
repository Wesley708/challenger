# Starter Scene Templates — `--template`

Used by `bjs-scaffold --template <name>` and `bjs-sketch --template <name>` (both default to `default`) to pick what the generated starter scene actually contains, instead of always producing the same generic "one mesh, one light, one camera." Aimed squarely at the "try an idea for a visualization or game and actually see something relevant immediately" goal — a product-viewer idea and a top-down strategy idea shouldn't scaffold to the identical placeholder scene.

Every template still follows the baseline rule from `app-structure.md`/`game-structure.md`: real, working content, not a `// TODO` stub — the difference between templates is *which* camera/lights/starter content are real, not whether they are.

## `default`

The existing baseline: one primitive mesh, one `HemisphericLight`, one camera (implementer's choice — `ArcRotateCamera` is the safe default for both engines). No opinion beyond "something visible renders." Use when the idea doesn't clearly match one of the templates below, or the user just wants a blank slate.

## `orbit-viewer`

Product/asset visualization — the single most common "visualization" idea shape. `ArcRotateCamera` with orbit controls already attached, a `HemisphericLight` plus one `DirectionalLight` angled for form definition (rim/key lighting, not flat ambient-only), a ground/pedestal plane, and one hero mesh (a primitive placeholder, or the loaded glTF asset if `--assets` was also selected — see `../babylonjs-full/animation-loading.md`). Both engines: this is Lite's own canonical getting-started shape (see `../babylonjs-lite/getting-started.md`), so it needs no engine-specific fallback.

## `topdown`

Strategy/idle/management game framing. `ArcRotateCamera` with `beta` locked near-vertical (or clamped to a narrow range via `lowerBetaLimit`/`upperBetaLimit`) rather than free orbit, a flat ground/grid mesh sized for the expected play area, ambient-only lighting (no shadows by default — matches `--profile performance`'s usual fit for this genre, see `../performance/profiles.md`). Both engines.

## `isometric-perspective`

Classic isometric-look game framing (RPGs, tactics, city-builders, diorama-style adventures) — deliberately built with a **perspective** camera locked to a fixed isometric-ish angle, not true (orthographic) parallel projection. `ArcRotateCamera` with both `lowerBetaLimit`/`upperBetaLimit` set to the same value (~35.264° for "true isometric" angle math, or the common 45° approximation — pick one and document which), so `beta` can't drift at all, and **no free `alpha` orbit** — instead a documented `rotateCameraStep(direction)` helper that snaps `alpha` by ±90° via an eased `Animation` (not an instant jump), letting occluded geometry be revealed without breaking the isometric read. Flat ground plane sized for the play area, one placeholder mesh, ambient + one `DirectionalLight` for shape/form definition (unlike `topdown`'s ambient-only default — an isometric look needs visible shading to read as 3D, not a flat map). Both engines. Distinct from `topdown`: `topdown` clamps only `beta` and still allows free `alpha` orbit; this clamps both axes to fixed values and only allows discrete 90° snaps. The name is deliberately explicit about the projection choice — true orthographic isometric is a different (currently undocumented) variant, not what this template produces.

## `first-person`

Walkthrough/exploration framing. `UniversalCamera` with WASD + pointer-lock mouse-look attached, an enclosed room or bounded ground plane for immediate spatial reference, optional collision/gravity (`scene.collisionsEnabled`, `camera.applyGravity`, ellipsoid sizing). **Full engine only** — Lite's documented camera surface is "`ArcRotateCamera` equivalent" only (see `../babylonjs-lite/feature-comparison.md`); if `--engine lite` and `--template first-person` are both given, explain the gap and fall back to `orbit-viewer` rather than silently guessing at an unverified Lite API, same handling as the `--xr`/Lite and `--physics havok`/Lite cases in `bjs-scaffold/SKILL.md`.

## `third-person`

Follow/chase-camera framing for a controllable character or vehicle (platformers, adventure games, driving games, RPG exploration) — external to the controlled object, unlike `first-person`'s head-attached camera. `ArcRotateCamera` with its target kept on the controllable mesh's position every frame (a simple lerp toward the target's position for a slight smoothed lag, or `camera.lockedTarget` set directly for zero-effort rigid following — document both, implementer's choice), `radius`/`beta` typically held fixed for a consistent behind-and-above framing. One controllable mesh (WASD or drag-to-move) plus a ground/terrain plane sized for movement, ambient + one `DirectionalLight` (the controlled object needs visible shading to read its facing direction). Both engines.

## `dataviz-globe`

Data-on-a-sphere visualization — also the right template for a "geoscape" ask (a textured planet Earth carrying a large, real-world marker dataset, e.g. cities), not just abstract data spheres; scale up the same shape rather than treating "geoscape" as a separate template.

**Camera — two variants, pick based on the idea:** default is `ArcRotateCamera` orbiting the sphere (the standard data-sphere case). For a "geoscape"/planet-feel ask ("spin the globe", "rotate the earth"), keep the camera fixed instead and rotate the *sphere mesh itself* via quaternions on pointer drag (`sphere.rotationQuaternion`, updated by left-multiplying a delta quaternion built from drag-pixel deltas — never Euler angles here, to avoid gimbal lock), parenting markers to that mesh so they inherit its rotation for free. This needs click-vs-drag disambiguation on the same pointer events (a small pixel-movement threshold on pointerup decides "click" vs. "drag") — see `../babylonjs-full/gotchas.md`'s sphere-mapping gotcha for the coordinate side of this, and `../gamedev/game-loop-patterns.md` for pointer-driven interaction generally.

**The lat/lon → 3D placement helper — do not use the "obvious" spherical-to-Cartesian formula without deriving it against the actual `CreateSphere` UV convention and the target texture's own U-direction convention; see `../babylonjs-full/gotchas.md`'s sphere-mapping gotcha for why a formula that looks right can still be silently mirrored.** For `BABYLON.MeshBuilder.CreateSphere` with a standard equirectangular texture (U=0.5 → real longitude 0°), this is the verified-correct pairing:

```ts
function latLonToVector3(lat: number, lon: number, radius: number): Vector3 {
  const latR = (lat * Math.PI) / 180;
  const lonR = (-lon * Math.PI) / 180; // negated — must pair with texture.uScale = -1 below
  return new Vector3(
    -radius * Math.cos(latR) * Math.cos(lonR),
    radius * Math.sin(latR),
    radius * Math.cos(latR) * Math.sin(lonR)
  );
}
// on the sphere's material:
diffuseTexture.uScale = -1; // required pair to the negated longitude above
```

On `--engine full`, use thin instances for the markers once the point count is non-trivial (see `../performance/profiles.md`'s instancing-threshold guidance) — verified to comfortably handle real-world-scale datasets (100k+ points, 85+ fps on typical hardware); the actual bottleneck at that scale is picking (set `scene.skipPointerMovePicking = true` and pick only on explicit click, per `../babylonjs-full/meshes.md`'s Picking section) and any per-point text labels (cap to a top-N-by-relevance subset drawn on one plain 2D canvas overlay via `Vector3.Project` each frame — never one GUI control or DOM element per data point, which doesn't scale past a few hundred). On `--engine lite`, use individual meshes instead and cap the starter example to a small point count — thin-instance support isn't in Lite's documented feature set as of this skillkit's verification date (see `../babylonjs-lite/feature-comparison.md`), so don't assume it without re-checking.

## `dataviz-plane`

Data-in-a-flat-space visualization — the Cartesian counterpart to `dataviz-globe` (bar charts, scatter plots, heightmap-style data), and the more commonly needed of the two for generic "visualize this data" ideas. `ArcRotateCamera` orbiting over a flat reference plane, plus a documented `valueToPosition(x, z, value)` helper mapping a data row to a position (and/or bar height) on that plane, a reference floor/grid mesh for scale, and a small set of sample bars/points built via that helper. Same engine split as `dataviz-globe`: thin instances on `--engine full` once the sample count is non-trivial, individual meshes with a capped count on `--engine lite`. Both engines.

## `physics-playground`

Physics-first sandbox framing (physics puzzles, destruction demos, ball/marble games, Rube-Goldberg-style toys) — the only template defined primarily by an engine subsystem rather than a camera style. `ArcRotateCamera` (orbit-viewer-style) by default; a locked angle is an implementer's choice if the idea calls for it. A ground plane with Havok physics enabled (`scene.enablePhysics()`, a `PhysicsAggregate` on the ground), plus a documented spawn-on-click helper that drops a small dynamic rigid body (box or sphere `PhysicsAggregate`) at a raycast-determined point above the ground. **Full engine only** — Havok physics integration isn't in Lite's shipped feature set as of this skillkit's verification date (see `../babylonjs-lite/feature-comparison.md`); if `--engine lite` and `--template physics-playground` are both given, explain the gap and fall back to `orbit-viewer`, same handling as `first-person`/Lite above.

## Reuse in `bjs-sketch`

The same scene composition (camera/lights/starter content) applies unchanged in a `bjs-sketch`-generated single HTML file — only the import style differs: `bjs-scaffold` uses tree-shaken deep ESM imports (`import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera"`, see `../babylonjs-full/gotchas.md`), `bjs-sketch` uses the global `BABYLON.*` namespace from the CDN UMD bundle (`BABYLON.ArcRotateCamera`, no import statements at all). Don't re-derive the scene composition separately for each skill — translate the same template's shape into whichever import style the target uses.

## Inferring `--template` from a described idea

Extends `idea-to-flags.md`: "product viewer", "showcase", "look at from all angles" → `orbit-viewer`. "Strategy", "base builder", "idle", "manage a colony/station" → `topdown`. "Isometric", "classic RPG/tactics look", "diorama-style" → `isometric-perspective`. "Walk around", "explore", "first-person" → `first-person` (full engine only — see above). "Follow/chase camera", "control a character/vehicle from behind", "third-person" → `third-person`. "Globe", "world map", "visualize data across regions", "geoscape", "spin/rotate the planet or earth" → `dataviz-globe`. "Bar chart", "scatter plot", "compare values across categories" → `dataviz-plane`. "Physics sandbox", "drop/stack objects", "destruction", "ragdoll playground" → `physics-playground` (full engine only — see above). No match → `default`, no separate call-out needed since it's already the flag's default.
