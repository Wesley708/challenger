# Baseline Project Structure — `--type app`

The shared foundation used by both `--type app` and `--type game` (see `game-structure.md` for what's added on top). Used by `bjs-scaffold`.

```
<project>/
├── package.json / tsconfig.json / vite.config.ts / vitest.config.ts
├── index.html
├── .bjs/config.json          # { type, engine, profile, backend } — read by other bjs-* skills
├── docs/ARCHITECTURE.md      # see ../project-structure/architecture-doc-template.md
├── docs/IDEA.md              # only if scaffolded via --idea — original brief + inferred-flags snapshot, never re-derived
├── README.md
├── CLAUDE.md                 # 2 lines: what this is + pointer to docs/ARCHITECTURE.md. No forced rule-loading.
└── src/
    ├── main.ts                # entry point: get canvas, construct App, initialize(), dispose-on-unload
    ├── app.ts                 # composition root: wires every system, owns the render loop
    ├── config/
    │   └── AppConfig.ts        # TS interfaces for config JSON shapes — types only, no runtime data
    ├── core/                   # pure infrastructure, zero app/domain logic, zero dependency on other src/ folders
    │   ├── EngineManager.ts     # engine creation (WebGPU→WebGL2 fallback for --engine full; createEngine() for --engine lite)
    │   ├── SceneManager.ts      # scene creation/lifecycle + render() call (full engine only — Lite's engine owns this)
    │   ├── ConfigLoader.ts      # generic async fetch<T>(path) + in-memory Map cache
    │   ├── Logger.ts            # see ../swe-principles/logging.md
    │   └── DebugOverlay.ts      # unless --no-debug-tools — see ../babylonjs-full/debug-tooling.md
    ├── render/                  # visual subsystems — meshes, materials, effects. No simulation/game state.
    └── utils/                   # pure functions, no Babylon.js imports, no state
```

## Dependency rules (write these into `ARCHITECTURE.md` §2, not just this file)

- `utils` → no local dependencies.
- `core` → no local dependencies (infrastructure only).
- `config` → types only, no dependencies.
- `render` → may depend on `core`, `config`, `utils`. Must not depend on domain/game-logic layers (see `game-structure.md` for those).
- `app.ts` → the only file allowed to import from every layer (it's the composition root).

## Config-driven behavior

Any runtime-tunable value (feature flags, quality thresholds, tuning constants) belongs in a JSON file under `public/config/`, loaded via `ConfigLoader`, typed via `config/AppConfig.ts` — not hardcoded, and not over-engineered into a full settings-UI system unless the project actually needs one. See `../swe-principles/architecture-principles.md` for the "when to externalize" threshold.

## What `--profile` changes at scaffold time

`--profile quality|performance|balanced` seeds initial values in the generated config JSON (shadow quality, post-processing defaults, target FPS) per `../performance/profiles.md` — it does not change the file *structure* above, only the values written into it.
