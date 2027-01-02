# Animation & Asset Loading

Applies to `@babylonjs/core` + `@babylonjs/loaders` v9.x.

## Animation basics

```ts
import { Animation } from "@babylonjs/core/Animations/animation";

const anim = new Animation("spin", "rotation.y", 30, Animation.ANIMATIONTYPE_FLOAT, Animation.ANIMATIONLOOPMODE_CYCLE);
anim.setKeys([{ frame: 0, value: 0 }, { frame: 30, value: Math.PI * 2 }]);
mesh.animations.push(anim);
const animatable = scene.beginAnimation(mesh, 0, 30, true); // returns an Animatable — keep the reference to stop/pause it
```

## `AnimationGroup` — the right tool for anything beyond one property

```ts
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";

const group = new AnimationGroup("walk");
group.addTargetedAnimation(anim, mesh);
group.normalize(0, 30); // align frame ranges across mixed-length source animations before blending
group.play(true);
group.setWeightForAllAnimatables(0.5); // for cross-fading against another playing group
```

## Loading — use the modern async functional API, not the old callback API

```ts
import { LoadAssetContainerAsync, ImportMeshAsync, AppendSceneAsync } from "@babylonjs/core/Loading/sceneLoader";
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic"; // tree-shakeable dynamic loader registration

registerBuiltInLoaders(); // or register only the specific format loader you need

const container = await LoadAssetContainerAsync("model.glb", scene);
container.addAllToScene();
// or:
const { meshes, animationGroups } = await ImportMeshAsync("model.glb", scene);
```

Prefer this functional API (`LoadAssetContainerAsync` / `ImportMeshAsync` / `AppendSceneAsync`) over the legacy `SceneLoader.ImportMesh(...)` callback style — the async API is the current recommended path and composes better with `async`/`await` code. `AssetContainer` specifically is the right tool when you need to load-then-selectively-add (or hold a pool of pre-loaded, not-yet-visible assets) rather than dumping everything straight into the scene.

## glTF handedness

glTF is right-handed; Babylon.js defaults left-handed. The glTF loader converts automatically on import — don't manually re-flip a loaded glTF mesh's coordinates, and don't be surprised if a hand-authored right-handed asset needs `scene.useRightHandedSystem = true` (see `core-concepts.md`) instead of per-mesh hacks.

## Supported formats

Import: glTF/glb (primary, best-supported), .obj, .stl, Babylon's native `.babylon` JSON, Gaussian Splat formats (`.ply`, compressed `.ply`, `.splat`, `.spz` — see `whats-new-v9.md` for v9 splat feature additions). Export: glTF, USDZ, `.babylon`, and (new in 9.0) `.3mf` for 3D printing.

## Serialization

Full scenes can be serialized/deserialized via `@babylonjs/serializers` for save/restore of authored content — distinct from a game's own save-game state (see `../gamedev/save-load-systems.md`), which almost always should **not** round-trip through full scene serialization.
