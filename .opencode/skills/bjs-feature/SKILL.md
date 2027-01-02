---
name: bjs-feature
description: Adds a new scene, system, UI panel, shader, mechanic, service, or companion backend to an existing Babylon.js project scaffolded with bjs-skillkit conventions, following that project's own established patterns, and keeps docs/ARCHITECTURE.md in sync. Use when the user wants to add a feature, scene, mechanic, system, or Node/Express server to an existing Babylon.js app or game. Triggers on "add a scene to my babylon.js game", "new feature for my babylon.js project", "add a system/mechanic", "create a new babylon.js UI panel", "add a backend/server to my babylon.js project", "add server-side persistence". Takes no arguments to print full usage.
---

# bjs-feature

Extends an existing project rather than creating one — reads the project's own conventions (via `.bjs/config.json` and the existing `src/` tree) instead of re-deciding architecture from scratch each time. Part of `bjs-skillkit`.

## Usage

No flags → print this block and stop:

```
bjs-feature — add a feature to an existing Babylon.js project

Required:
  --name <string>                        feature name
  --kind scene|system|ui-panel|shader|mechanic|service|backend

Optional:
  --type app|game                        auto-read from .bjs/config.json if present, else asked
  --sync-arch (default) | --no-sync-arch  update docs/ARCHITECTURE.md after generating files
  --dry-run

Examples:
  bjs-feature --name Station --kind scene --type game
  bjs-feature --name InventoryPanel --kind ui-panel
  bjs-feature --name AtmosphereShader --kind shader
  bjs-feature --name Leaderboard --kind backend
```

## Procedure

1. **Parse flags.** `--name` and `--kind` are required — ask if missing. Read `.bjs/config.json` for `type`/`engine`/`profile` if present; if absent, this isn't a project this skillkit scaffolded — ask for `--type` and inspect the existing `src/` tree before proceeding rather than assuming conventions that aren't there.

2. **Read the project's actual existing patterns before generating anything** — this is the core difference from `bjs-scaffold`. Specifically:
   - For `--kind scene`: find the existing `GameScene` interface (or equivalent scene abstraction) and at least one existing implementation; match its exact shape (see `../bjs-reference/reference/gamedev/scene-state-machine.md` for what a compliant implementation looks like if the project has none yet). If the project was scaffolded with `--scenes single` and has no transition-manager machinery yet, this — the first *additional* scene — is exactly the trigger point `scene-state-machine.md` describes for introducing it; set it up now rather than bolting on a second, ad hoc way of switching scenes. If the new scene loads an external 3D asset (glTF), read `../bjs-reference/reference/babylonjs-full/animation-loading.md` for the modern async loader pattern; skip that file entirely if the scene is primitive/procedural-only.
   - For `--kind system`/`mechanic`: check `../bjs-reference/reference/swe-principles/architecture-principles.md`'s ECS threshold guidance against what's actually in the project already — if the project already has a systems/entities split, follow it; if it doesn't and this single addition doesn't cross the threshold either, add it as a plain class instead of introducing systems-architecture machinery for one feature. If the system needs a recurring per-frame or timed update (not just one-off logic called from elsewhere), read `../bjs-reference/reference/gamedev/game-loop-patterns.md` to pick the right ticker (`registerBeforeRender` vs. `setInterval` vs. a separate `requestAnimationFrame` loop) instead of defaulting to `registerBeforeRender` for everything; skip that file if the addition has no ticking concern at all.
   - For `--kind ui-panel`: check whether the project uses HTML-overlay UI or `@babylonjs/gui` (see `../bjs-reference/reference/babylonjs-full/gui.md`) and match whichever is already in use — don't introduce the second approach into a project that picked one. Keep game-rule computation out of the panel itself — it should read state from and call methods on `game/`, never reimplement logic inline (see `../bjs-reference/reference/swe-principles/architecture-principles.md`'s "Game state/logic decoupled from UI"). If the requested feature needs new game-rule logic, add it to `game/` first, then have the panel consume it.
   - For `--kind shader`: check engine (`--engine full` → GLSL via `Effect.ShadersStore` or Node Material per `../bjs-reference/reference/babylonjs-full/materials.md`; `--engine lite` — shaders are a Lite feature-gap as of this skillkit's verification date, flag this to the user rather than proceeding blind, see `../bjs-reference/reference/babylonjs-lite/feature-comparison.md`).
   - For `--kind service`: check for an existing service/DI pattern in the project (constructor injection is the recommended default — see `../bjs-reference/reference/swe-principles/architecture-principles.md`) and match it; if none exists yet, introduce constructor injection rather than a new pattern.
   - For `--kind backend`: read `.bjs/config.json`'s `backend` field first — the procedure branches on what's already there (see `../bjs-reference/reference/project-structure/server-structure.md` for the target architecture either way):
     - **`none` (no companion server yet)** — this is a one-time bootstrap, not a single resource. Write the base `server/` tree from `../bjs-scaffold/templates/server/index.ts` and `Logger.ts`, copy `../bjs-scaffold/templates/tsconfig.server.json` to the project root, and apply every `package.json`/`vite.config.ts`/`.gitignore` change in `../bjs-scaffold/templates/backend.notes.md`. Flip `.bjs/config.json`'s `backend` to `express` when done. Refuse and ask first if `backend` is already `express` — never silently re-scaffold over an existing server.
     - **`express` (server already exists)** — this is adding one new resource, not bootstrapping. Add a route (`server/routes/<name>.ts`), and — if the resource needs persistence — a storage pair (`server/storage/<Name>Storage.ts` interface + `File<Name>Storage.ts` impl, file-backed only, per `../bjs-reference/reference/gamedev/save-load-systems.md`) plus a client-side pair (`src/services/<Name>Service.ts` interface + `Rest<Name>Service.ts` impl). Match whatever shape the project's existing `server/routes/*`, `server/storage/*`, `src/services/*` already use (the `sessions` resource, if `--save-system` was scaffolded, is the pattern to follow) rather than inventing a new one. Register the new route in `server/index.ts`.

3. **Generate real, working files** (not stubs) implementing the requested feature, following the matched pattern from step 2. Add the co-located test file per `../bjs-reference/reference/swe-principles/testing-strategy.md` unless the project has no test setup at all (don't introduce testing infrastructure as a side effect of one feature — flag it and suggest re-running `bjs-scaffold`-equivalent test setup separately if the user wants it).

4. **Register the feature** where the project's pattern requires it (e.g. for a scene: add to the `SceneId` union + register with the transition manager, per the 3-step recipe in `../bjs-reference/reference/gamedev/scene-state-machine.md`; for `--kind backend`'s bootstrap branch: flip `.bjs/config.json`'s `backend` field as described in step 2 above).

5. **`--sync-arch` (default on)**: after writing files, apply the same update logic as `bjs-architecture-doc --sync` (re-derive Repository Structure; note the addition in any existing Architecture Patterns / Key Design Decisions sections if it's a decision worth logging — ask before adding a Key Design Decisions row, since that section is meant to capture genuine judgment calls, not every routine addition).

6. **`--dry-run`**: perform steps 1-2 (parse, read existing patterns) and describe what would be generated and where — write nothing.

## Notes

- Generated code follows `../bjs-reference/reference/swe-principles/typescript-conventions.md` by default (strict typing, no `I`-prefix interfaces, typed `mesh.metadata` helpers), whether or not the matched pattern in step 2 already made that explicit — see `../bjs-reference/reference/README.md`.
- This skill's entire value proposition is *matching what's already there* over introducing a "better" pattern — see `../bjs-reference/reference/swe-principles/architecture-principles.md`'s closing note on preferring the existing pattern over a competing new one. If the existing pattern genuinely seems wrong for this addition, say so explicitly and ask before deviating — don't deviate silently.
- If `--kind` doesn't fit any of the six listed categories, ask rather than forcing a mismatched category.
- `--kind backend` is the retrofit counterpart to `bjs-scaffold --backend express` — same target architecture, same templates, different entry point. Use whichever one matches whether the project already exists.
