# Porting from Full Babylon.js to Babylon Lite

Source: `BabylonJS/Babylon-Lite` repo docs (`docs/lite/03-porting-guide.md`). Verified 2026-08-28. Used by the `bjs-lite-port` skill.

Recommended migration path: `@babylonjs/core` → `@babylonjs/lite-compat` (compatibility shim, eases the transition) → `@babylonjs/lite` (native API, full benefit). Don't skip straight to native Lite on a large codebase in one pass — migrate a vertical slice first (see `bjs-lite-port --scope feature`).

## Core mental-model shifts

| Full Babylon.js | Babylon Lite |
|---|---|
| `new HemisphericLight(...)` (class, auto-registers) | `createHemisphericLight(...)` (factory, plain object) |
| Auto-registers with scene on construction | Explicit `addToScene(scene, entity)` required for everything (exception: `loadEnvironment()`, which adds its own renderables internally) |
| `Vector3`, `Color3`, `Matrix` classes with methods | Plain objects (`{ x, y, z }`) or arrays (`[r, g, b]`) — no methods, just data |
| `new WebGPUEngine(canvas); await engine.initAsync(); engine.runRenderLoop(() => scene.render())` | `const engine = await createEngine(canvas); await startEngine(engine)` |
| Materials activate all texture slots by default | Materials require explicit opt-in per feature via setter functions (e.g. `setStandardBumpTexture()`) so unused shader code stays tree-shaken out |
| `new ShadowGenerator(mapSize, light)` | Assign directly to the light: `light.shadowGenerator = createEsmDirectionalShadowGenerator(engine, light, opts)` |

## Opt-in features to watch for

Some full-Babylon.js-default behaviors are explicit opt-ins in Lite and are easy to silently miss during a port:

- Mirrored meshes: `await enableMirroredMeshes(scene)` before registration.
- Standard-material vertex colors: `enableStandardVertexColors()` before `registerScene()`.

If a ported scene renders but a mesh looks unlit/flat/mirrored-wrong, check for a missing opt-in call before assuming a bug elsewhere.

## What `bjs-lite-port` actually checks for, in order

1. **Hard blockers first**: does the project/feature use anything not yet in Lite (Havok physics, WebXR, `@babylonjs/gui`, node editors — cross-check current Lite docs, this list drifts)? If yes, port is not currently possible for that scope; report and stop.
2. **WebGPU-only constraint**: does the project need to run anywhere WebGPU isn't guaranteed? If yes, either port is a non-starter or the project needs to accept dropping WebGL-only users.
3. **Class → factory rewrite**: mesh/light/camera/material construction sites.
4. **Auto-register → explicit `addToScene`**: every construction site needs a paired registration call; this is the most common silent-failure point.
5. **Math type conversion**: `Vector3`/`Color3` usages → plain objects/arrays at Lite API boundaries.
6. **Opt-in feature audit**: mirrored meshes, vertex colors, and anything else flagged opt-in in current Lite docs.

Default output is a migration report/checklist (`--dry-run`, the default), not silent rewrites — this is an API-shape change, not a mechanical find-replace, and deserves human review per changed file.
