---
name: bjs-reference
description: "On-demand, verified Babylon.js and Babylon Lite API reference and pattern lookup — engine/scene setup, cameras, lights, meshes and instancing strategy, materials (PBR/Standard/OpenPBR), 2D and 3D GUI, animation and asset loading, Havok physics, WebXR, performance flags, what's new in v9, and curated non-obvious gotchas. Read-only — never writes or edits project files. Use for any Babylon.js or Babylon Lite API question: how to set up thin instances, PBR material configuration, the Observable event pattern, Havok physics setup, WebXR session bootstrap, or \"what changed in Babylon.js 9\". Triggers broadly on Babylon.js API/how-to questions even without the word \"babylon.js skillkit\" — e.g. \"how do I use thin instances in babylon.js\", \"babylon.js PBR material setup\", \"babylon.js observable pattern\", \"havok physics babylon.js\", \"babylon.js webxr setup\", \"what's new in babylon.js 9\". Takes no arguments to print the topic index."
---

# bjs-reference

The read-only counterpart to the other, file-writing `bjs-*` skills — this one only reads from `./reference/` and answers. Part of `bjs-skillkit`. Designed to be the skill Claude Code auto-triggers for ordinary Babylon.js API questions, not something the user needs to invoke by name.

## Usage

No flags / no specific topic in the question → print the topic index:

```
bjs-reference — Babylon.js / Babylon Lite reference lookup

Full engine (@babylonjs/core, v9.x):
  core-concepts         Engine/Scene/Camera/Light bootstrap, coordinate system, Observable pattern
  meshes                Builders, TransformNode, instances vs. thin instances vs. clones, picking
  materials             PBRMaterial, StandardMaterial, OpenPBR, Node Material, Shader Material
  gui                   2D (AdvancedDynamicTexture) and 3D GUI, HTML-overlay vs. in-world UI guidance
  animation-loading     AnimationGroup, modern async asset loading, AssetContainer, serialization
  physics               Havok setup, PhysicsAggregate, async init ordering
  xr                    WebXR session setup, controllers, AR vs. VR, performance notes
  performance           Scene/mesh/material optimization flags, monitoring, memory
  whats-new-v9          Clustered Lighting, OpenPBR, Frame Graph, Inspector v2, geospatial features, etc.
  gotchas               Curated non-obvious pitfalls (also the primary source for bjs-review)

Babylon Lite (@babylonjs/lite):
  lite-overview         What Lite is, WebGPU-only design, factory-function model
  lite-getting-started  Install, minimal example, TypeScript setup
  lite-comparison       Feature/bundle-size/performance comparison vs. full Babylon.js
  lite-porting          Migration guide (also the primary source for bjs-lite-port)

  --topic <name>        load a specific topic file directly
```

## Procedure

1. If the user's question maps clearly to one topic, read that file from `./reference/babylonjs-full/` or `./reference/babylonjs-lite/` (see the filename mapping in the index above — `lite-overview` → `overview.md` inside `babylonjs-lite/`, etc.) and answer directly from its content, citing the file.
2. If the question spans multiple topics (e.g. "how do I make a physics-driven car with a HUD" touches `physics.md`, `gui.md`, and possibly `meshes.md`), read all relevant files and synthesize — don't force a single-topic answer onto a multi-topic question.
3. If the question is about Babylon Lite specifically and the answer isn't fully covered by the current reference files (Lite's feature set is actively growing, see `./reference/babylonjs-lite/feature-comparison.md`), say so explicitly rather than answering from general full-Babylon.js knowledge as if it applied to Lite — the two have genuinely different APIs (classes vs. factory functions).
4. If the question is about something outside this skillkit's curated reference (a niche API not covered in any topic file), say the topic isn't in the curated reference and offer to look it up live (WebFetch/WebSearch against `doc.babylonjs.com` or the `BabylonJS/Babylon.js` GitHub repo) rather than guessing from general training knowledge — flag the answer as unverified-against-this-skillkit if you do.
5. Never propose writing or editing project files from this skill — if the user's question turns into "so add that to my project," hand off to `bjs-feature` rather than doing it here.

## Notes

- This reference uses a progressive-disclosure shape deliberately: thin index → topic files → live-fetch fallback for anything not covered. It's versioned against v9, with physics/XR/3D-GUI fully covered, and states material cost trade-offs correctly rather than repeating the common "PBR is faster" misconception — see `./reference/babylonjs-full/materials.md` and `./reference/babylonjs-full/performance.md`.
- **`./reference/` is not just this skill's own lookup material — it's the shared library every other `bjs-*` skill reads from** (via `../bjs-reference/reference/...`). Don't skip installing this skill even if you personally only want the operative skills (scaffold/feature/...) — they depend on this folder being present. See the repo root `README.md`'s Install section.
