# WebXR

Applies to `@babylonjs/core` v9.x.

## Baseline setup

```ts
const xr = await scene.createDefaultXRExperienceAsync({
  floorMeshes: [ground], // meshes used for teleportation targeting / floor detection
});
```

`createDefaultXRExperienceAsync` sets up a reasonable default experience (session management, controllers, teleportation, pointer selection) in one call — start here rather than hand-assembling `WebXRSessionManager` + feature managers unless you have a specific reason to diverge from the defaults.

## Controllers & input

`xr.input.onControllerAddedObservable` fires per connected controller; each controller exposes `motionController` with named components (`trigger`, `thumbstick`, `squeeze`, ...) you can subscribe to via their own observables. Don't assume two controllers — some XR setups are single-controller or controller-less (hand tracking).

## Teleportation vs. smooth locomotion

The default experience wires teleportation (point-and-teleport via `floorMeshes`) — for smooth locomotion instead, disable the teleportation feature and drive camera movement from thumbstick input manually. Mixing both without a clear mode switch tends to disorient users; pick one as the primary locomotion method per project.

## AR vs. VR

`createDefaultXRExperienceAsync({ uiOptions: { sessionMode: "immersive-ar" } })` for AR (passthrough, hit-testing against real-world surfaces via the `WebXRHitTest` feature) vs. the VR default (`immersive-vr`). Hit-testing and plane detection are AR-specific features that need explicit enabling — they're not part of the base default experience.

## Fallback behavior

Always feature-detect before offering an XR entry point: `await scene.createDefaultXRExperienceAsync` will resolve with a non-functional experience object on unsupported devices rather than throwing — check `navigator.xr` availability (or the resolved experience's `baseExperience` state) before showing an "Enter VR" button, rather than assuming the call itself guards this for you.

## Performance note

XR rendering is stereo (two views per frame) — everything in `../performance/rendering-performance.md` matters roughly twice as much in XR. Foveated-rendering-adjacent techniques (dynamic resolution, aggressive LOD) are not optional polish for standalone-headset targets (e.g. Quest-class devices) — they're close to required for a stable frame rate.
