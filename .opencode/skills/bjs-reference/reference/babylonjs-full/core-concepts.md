# Core Concepts — Engine, Scene, Camera, Light, Observable

Applies to `@babylonjs/core` (full Babylon.js), v9.x. Use tree-shaken deep imports throughout (see `gotchas.md` for why).

## Engine bootstrap with WebGPU → WebGL2 fallback

Full Babylon.js is the engine to reach for specifically *because* it has a WebGL fallback — always implement one, don't assume WebGPU availability:

```ts
import { Engine } from "@babylonjs/core/Engines/engine";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";

async function createEngine(canvas: HTMLCanvasElement) {
  if (await WebGPUEngine.IsSupportedAsync) {
    const engine = new WebGPUEngine(canvas);
    await engine.initAsync();
    return engine;
  }
  return new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
}
```

## Scene

```ts
import { Scene } from "@babylonjs/core/scene";

const scene = new Scene(engine, { useGeometryUniqueIdsMap: true });
scene.useRightHandedSystem = true; // flip handedness explicitly — see below
```

## Coordinate system

Babylon.js defaults to a **left-handed** coordinate system (matches DirectX conventions), unlike glTF/OpenGL's right-handed convention. Set `scene.useRightHandedSystem = true` explicitly if that matters for your content pipeline (e.g. mixing with right-handed authoring tools) — this is the companion setting that's easy to miss when reading about the left-handed default.

## Cameras

`ArcRotateCamera` (orbit/inspect): `alpha`/`beta`/`radius`/`target` define the orbit; `wheelDeltaPercentage` and `zoomToMouseLocation` tune scroll-zoom feel. Calling `camera.setPosition()` overrides alpha/beta/radius directly — don't mix `setPosition()` calls with alpha/beta tweening in the same control scheme.

`UniversalCamera` (FPS-style free-fly) and `FollowCamera` (`cameraAcceleration`, `maxCameraSpeed` control chase smoothing) cover most other cases.

## Lights & shadows

Four light types: `HemisphericLight`, `DirectionalLight`, `PointLight`, `SpotLight`. Default `maxSimultaneousLights` on a material is **4** — a fifth light on the same material needs either `material.maxSimultaneousLights` raised or, for many-light scenes, Clustered Lighting (v9+, see `../babylonjs-full/whats-new-v9.md`) instead of raising the cap.

```ts
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";

const shadowGenerator = new ShadowGenerator(1024, directionalLight);
shadowGenerator.useBlurExponentialShadowMap = true;
shadowGenerator.getShadowMap()?.renderList?.push(castingMesh);
ground.receiveShadows = true; // must be set on the receiver separately — shadow casting and receiving are independent flags
```

## Observable pattern

Babylon.js uses `Observable` instead of DOM-style event listeners throughout:

```ts
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";

const observer = scene.onPointerObservable.add((pointerInfo) => {
  if (pointerInfo.type === PointerEventTypes.POINTERDOWN) { /* ... */ }
});
// later: scene.onPointerObservable.remove(observer);
```

Always keep the returned observer reference if you'll need to unsubscribe (scene teardown, feature toggle) — this is a common leak source, see `gotchas.md`.

## Scene lifecycle (per frame)

`engine.runRenderLoop(() => scene.render())` drives everything. `scene.render()` internally: evaluates active meshes (frustum culling) → sorts/renders render groups → post-processes → presents. Any custom per-frame logic should hook `scene.onBeforeRenderObservable` / `scene.registerBeforeRender()`, not a separate `requestAnimationFrame` loop competing with the engine's own — see `../gamedev/game-loop-patterns.md` for when a separate loop *is* appropriate (it sometimes is).
