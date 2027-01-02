# What's New in Babylon.js 9.0

Released 2026-03-26. Source: official Windows Developer Blog 3-part announcement series + Babylon.js forum announcement thread. Verified 2026-08-28 — see `reference/freshness/version-matrix.md`. No documented breaking changes for this release.

## Rendering & lighting

- **Clustered Lighting** — groups lights into screen-space tiles and depth slices so scenes with hundreds/thousands of lights stay performant on both WebGPU and WebGL2. Relevant to `performance.md`'s dynamic-lights guidance.
- **Textured Area Lights** — emission textures on rectangular area lights (stained glass, LED displays, physically accurate emissive surfaces).
- **Volumetric Lighting** — atmospheric light scattering for directional lights, WebGPU compute-shader-backed.
- **Dynamic IBL Shadows** — environment shadows that respond to real-time lighting changes (builds on prior IBL Shadow work).
- **Outline Renderer** — stylized mesh outlining (cartoon shading, selection highlighting) as a built-in pipeline feature rather than a manual shader hack.

## Materials

- **OpenPBR (alpha)** — Babylon.js begins implementing OpenPBR, an open, artist-friendly material standard hosted by the Academy Software Foundation (Adobe was a major contributor). Maps OpenPBR parameter groups (Base, Specular, Coat, Thin-film, and more) onto the existing `PBRMaterial` system, aiming for materials that look consistent across any OpenPBR-supporting platform. Alpha status — expect API refinement; see `materials.md`.

## Particles & animation

- **Node Particle Editor** — visual, node-graph-based particle system authoring (same drag-and-connect model as the Node Material Editor).
- **Particle Flow Maps** — screen-aligned textures that steer particle direction/intensity based on screen position.
- **Particle Attractors** — dynamic forces that pull/push particles toward specified positions.
- **Animation Retargeting** — apply an animation authored for one skeleton to a different-shaped character skeleton via automatic bone-transform remapping.

## Geospatial / large-scale rendering

- **Geospatial Camera** — map-like navigation for spherical planets (globe-anchored dragging, scroll zoom, tilt, keyboard/touch support).
- **Large World Rendering** — floating-origin technique: keeps the active camera conceptually at the world origin and offsets all geometry, solving float-precision breakdown in very large scenes.
- **3D Tiles Support** — via NASA/AMMOS `3DTilesRendererJS` integration, for massive real-world geospatial datasets, paired with the Geospatial Camera.
- **Physically Based Atmosphere** — realistic sky rendering using physically accurate Rayleigh and Mie scattering.

## Gaussian Splatting

Multi-format support, **triangle splatting**, shadow casting on splat meshes (previously one of the most requested features), and composite-scene management with global splat sorting across multiple splat objects in one scene.

## Tooling

- **Inspector v2** — ground-up rebuild: service-oriented architecture, full React-based UI, overlay and inline layout modes, light/dark themes, extensible via documented static and dynamic extension APIs.
- **Babylon.js Editor** improvements — full desktop scene-editing app (Windows/macOS/Linux) with scripting, physics, asset management, and project building.
- **Playground** — tabbed multi-file editing, ESM module imports (NPM packages via `esm.sh` with version pinning), local session history/autosave.

## Other

- **Frame Graph** — out of alpha; fine-grained rendering-pipeline control via Directed Acyclic Graphs, reported GPU memory savings of 40%+ in some cases. Relevant to advanced `performance.md` techniques.
- **SDF Text Rendering** — resolution-independent, smooth text at any zoom level, useful for in-world/XR text and signage.
- **Nav Mesh updates** — improved pathfinding accuracy/performance.
- **Audio engine refinements** — expanded spatial-audio features and API cleanup.
- **3MF Exporter** — export scenes for 3D printing.

## Relevance to this skillkit

- `bjs-scaffold --profile performance` on many-dynamic-lights scenes should lean on Clustered Lighting rather than manually capping light count as the first move.
- `bjs-scaffold --engine full` for anything geospatial/large-world should know Large World Rendering + Geospatial Camera exist before hand-rolling floating-origin logic.
- OpenPBR is alpha — don't default new projects onto it; mention it as available, keep `PBRMaterial` (metallic-roughness) the default recommendation in `materials.md` until it stabilizes.
