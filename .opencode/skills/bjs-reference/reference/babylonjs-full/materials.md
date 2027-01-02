# Materials — PBR, Standard, OpenPBR, Node Material

Applies to `@babylonjs/core` v9.x.

## Default choice: `PBRMaterial` vs. `StandardMaterial`

`PBRMaterial` (metallic-roughness workflow) is the default recommendation for anything aiming at realistic/consistent lighting response — it's the physically-grounded model and what glTF assets expect. `StandardMaterial` is the **lighter-weight, cheaper-per-pixel** option (simpler shader, no IBL sampling) — reach for it on performance-constrained targets (low-end mobile, huge instance counts) where photorealism isn't the goal. **Do not treat `PBRMaterial` as the "performance" choice** — per-pixel it is more expensive than `StandardMaterial`, not less; the correct trade-off framing is quality-per-pixel-cost vs. raw cheapness, not "PBR is faster." (See `../performance/rendering-performance.md` for how this feeds into `--profile`.)

## PBRMaterial workflows

Metallic-roughness (default, glTF-native) and specular-glossiness (legacy/import-compat) are both supported; use metallic-roughness for anything authored fresh. ORM texture packing convention: **blue = metallic, green = roughness** (glTF convention). Sub-features beyond the base workflow: `clearCoat`, `subSurface`, `anisotropy`, `sheen`, and **`iridescence`** (thin-film color-shift effect — often missed in summaries, it's a real, current `PBRMaterial` sub-object like the others).

## Environment / IBL

Prefer Babylon's proprietary `.env` format (prefiltered, compact, fast to load) over runtime-processed `.hdr` for production — `.hdr` is fine for authoring/iteration. `PBRMaterial` picks up `scene.environmentTexture` automatically when `reflectionTexture` isn't explicitly set — you don't need to manually wire `material.reflectionTexture = scene.environmentTexture` unless you want a *different* environment for that one material.

## `transparencyMode`

`Material.MATERIAL_OPAQUE`, `MATERIAL_ALPHATEST`, `MATERIAL_ALPHABLEND`, `MATERIAL_ALPHATESTANDBLEND` — set explicitly rather than relying on alpha-value inference; alpha-blended objects also need correct `renderingGroupId`/sort order (see `gotchas.md`).

## OpenPBR (v9.0, alpha)

Babylon.js 9.0 began mapping OpenPBR's parameter groups (Base, Specular, Coat, Thin-film, ...) onto the existing `PBRMaterial` system, targeting cross-platform-consistent material authoring. **Alpha status as of this verification date** — don't default new projects onto it; mention it as available for teams already invested in the OpenPBR standard elsewhere in their pipeline. Re-check `../freshness/version-matrix.md` before treating this section as stable guidance.

## Node Material

For custom shading without hand-written GLSL/WGSL: `NodeMaterial.ParseFromSnippetAsync(snippetId, scene)` to load from the Node Material Editor snippet server, `ParseFromFileAsync` for a local export, or build programmatically and call `.build()`. Prefer this over hand-written `ShaderMaterial` when the shader logic is expressible as a node graph — easier to maintain, editable by non-programmers via the visual editor.

## Shader Material (when Node Material isn't enough)

```ts
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Effect } from "@babylonjs/core/Materials/effect";

Effect.ShadersStore["customVertexShader"] = /* glsl */ `...`;
Effect.ShadersStore["customFragmentShader"] = /* glsl */ `...`;
```

If targeting `WebGPUEngine`, note GLSL-via-`Effect.ShadersStore` still works (Babylon transpiles), but a WGSL-native path exists too for WebGPU-specific work — check current docs if writing WebGPU-first shaders rather than assuming the GLSL example above is the only option.
