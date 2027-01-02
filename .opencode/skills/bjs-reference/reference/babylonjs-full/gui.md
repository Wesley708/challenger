# GUI — 2D (AdvancedDynamicTexture) and 3D

Applies to `@babylonjs/gui` v9.x.

## When to use `@babylonjs/gui` at all

For data-heavy, tabbed, list-driven UI (menus, inventories, dashboards), a plain HTML/CSS overlay `<div>` positioned above the canvas is often the better choice than `@babylonjs/gui` — easier styling/accessibility/text-input handling than reimplementing that in Babylon's UI toolkit. Reserve `@babylonjs/gui` for UI that must live **in world-space** or **in XR** (in-scene labels, VR menus, HUDs that need to follow 3D objects) — that's the case HTML-overlay can't cover. `bjs-scaffold` should ask which kind of UI dominates the project before defaulting to one or the other.

## 2D: `AdvancedDynamicTexture`

```ts
import { AdvancedDynamicTexture } from "@babylonjs/gui/2D/advancedDynamicTexture";

const ui = AdvancedDynamicTexture.CreateFullscreenUI("UI", true, scene); // screen-space overlay
// or: AdvancedDynamicTexture.CreateForMesh(mesh, width, height, supportPointerMove) — in-world panel
```

`idealWidth`/`idealHeight` on the texture give adaptive scaling across resolutions. Grid layout: `grid.addColumnDefinition(0.5)` (fraction) vs. `grid.addColumnDefinition(200, true)` (fixed pixels, note the trailing `true`). `StackPanel` needs explicit sizes on the cross-axis for children — it won't auto-size that dimension.

## Performance

- `ui.useBitmapCache = true` for mostly-static UI — caches the rendered texture instead of redrawing every frame.
- `ui.useInvalidateRectOptimization = true` limits redraws to changed regions.
- `ScrollViewer.freezeControls = true` once scroll content stops changing.
- Pass `false` as the 4th argument to `CreateForMesh(mesh, w, h, false)` to disable pointer-move support on in-world panels you don't need hover feedback on — cuts picking overhead.

## 3D GUI

`@babylonjs/gui` also ships a `3D` namespace for true in-world/VR controls: `GUI3DManager`, `HolographicButton`, `StackPanel3D`. Use these (not `AdvancedDynamicTexture.CreateForMesh`) when building an actual VR/XR menu system that needs 3D layout and depth, not a flat panel stuck to a mesh.

## Events

Controls expose `.onPointerClickObservable`, `.onPointerEnterObservable`, etc. — same `Observable` pattern as the rest of Babylon.js (see `core-concepts.md`), keep the observer reference if you need to unsubscribe.
