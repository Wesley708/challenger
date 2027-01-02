# Babylon Lite — Getting Started

Source: `BabylonJS/Babylon-Lite` repo docs (`docs/lite/01-getting-started.md`). Verified 2026-08-28.

## Requirements

- A browser/runtime with **WebGPU** support (recent Chrome/Edge, recent Firefox/Safari). There is no fallback — `createEngine()` throws if WebGPU is unavailable. If you need WebGL support, use full Babylon.js instead (see `../babylonjs-lite/feature-comparison.md`).
- A modern ESM bundler — Vite is the recommended/assumed default.

## Install

```bash
npm install @babylonjs/lite
```

Single package — there is no separate `@babylonjs/lite-loaders` / `@babylonjs/lite-gui` split (as of this verification date; re-check `feature-comparison.md` as the surface grows).

## Minimal working example

```ts
import {
    createEngine,
    createSceneContext,
    createArcRotateCamera,
    attachControl,
    createHemisphericLight,
    createSphere,
    createPbrMaterial,
    addToScene,
    registerScene,
    startEngine,
} from "@babylonjs/lite";

const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;

const engine = await createEngine(canvas);
const scene = createSceneContext(engine);

const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.5, 4);
scene.camera = camera;
attachControl(camera, canvas, scene);

addToScene(scene, createHemisphericLight([0, 1, 0], 1.0));

const sphere = createSphere(engine, { segments: 16, diameter: 2 });
sphere.material = createPbrMaterial({ baseColorFactor: [0.9, 0.1, 0.1, 1] });
addToScene(scene, sphere);

await registerScene(scene);
await startEngine(engine);
```

Note the shape of this compared to full Babylon.js: **every object must be explicitly `addToScene`'d** — nothing self-registers on construction. Forgetting this is the single most common Lite mistake (the object exists, has correct data, but never renders).

## TypeScript

No special `tsconfig` beyond a standard modern bundler setup (`moduleResolution: "bundler"`, ES2022+ target) — Lite ships its own types, no `@types/babylonjs-lite` package needed.

## Where this differs from full Babylon.js setup

There's no `new Engine(canvas, antialias, options)` + `engine.runRenderLoop(() => scene.render())` pair. `createEngine`/`startEngine` own the render loop internally — see `../gamedev/game-loop-patterns.md` for how to hook per-frame logic in without fighting that.
