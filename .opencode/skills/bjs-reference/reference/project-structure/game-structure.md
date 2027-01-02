# Baseline Project Structure — `--type game`

Extends `app-structure.md` — everything there still applies. This file covers what `--type game` adds on top.

```
<project>/src/
├── GameApp.ts                 # replaces app.ts as the composition root: engine, GameState, UIManager,
│                               # SceneTransitionManager, timers (autosave/play-time)
├── core/
│   └── SceneTransitionManager.ts   # see ../gamedev/scene-state-machine.md
├── game/                       # pure-TS domain layer — NO Babylon.js imports, ever (see dependency rules below)
│   ├── GameState.ts             # central GameState interface + SceneId string-literal union
│   ├── GameConfig.ts            # tunable gameplay constants
│   └── ...                      # domain modules added via `bjs-feature --kind system|mechanic`
├── procedural/                  # only if the project uses procedural generation — see ../gamedev/procedural-generation.md
│   └── PRNG.ts
├── scenes/                      # one file per GameScene implementation, see ../gamedev/scene-state-machine.md
│   └── GameScene.ts              # the interface + SceneContext/SceneParams types
├── render/                      # (from app-structure.md) — MeshMetadata typed-helper pattern lives here,
│   │                             # see ../babylonjs-full/gotchas.md #9
├── ui/                          # if using HTML-overlay UI (see ../babylonjs-full/gui.md) — components + styles
└── utils/                       # (from app-structure.md)
```

## Dependency rules (game-specific additions to `app-structure.md`'s table)

- `game/` → may depend on `utils`. **Must not** import anything from `@babylonjs/*`, `scenes/`, `render/`, or `ui/` — this is the layer that stays engine-agnostic, UI-agnostic, and cheaply unit-testable (see `../swe-principles/testing-strategy.md`). This is the single most important rule to enforce as the project grows; violating it is what turns "pure game logic" into "logic tangled with rendering (or with one specific UI's shape) that can't be tested without a scene and can't be reused by a different UI." See `../swe-principles/architecture-principles.md`'s "Game state/logic decoupled from UI" for the rationale and the failure modes this rule prevents. The reverse direction is expected and fine: `ui/`/`scenes/` read from `game/` and call its methods — they just never get called back into.
- `scenes/` → may depend on `game/`, `render/`, `ui/`, `core/`, `utils/`, `procedural/`.
- `procedural/` → may depend on `utils/` only — kept pure/deterministic (see `../gamedev/procedural-generation.md`).

## Sub-module folders for large scenes

Once a single `GameScene` implementation exceeds roughly 400–500 lines or accumulates more than ~2 distinct sub-views, extract a same-named sibling folder for its delegate controllers rather than letting the scene file keep growing:

```
scenes/
├── StationScene.ts        # retains only lifecycle glue + top-level composition
└── station/
    ├── StationInventoryPanel.ts
    └── StationTradeController.ts
```

This is a refactor signal, not something to pre-emptively scaffold empty — `bjs-feature --kind scene` starts with a flat `scenes/<Name>Scene.ts` and only suggests the sub-folder split once the file has grown large (see `../swe-principles/architecture-principles.md`'s general "when to split" guidance).

## Adding a new scene — the recipe

See `../gamedev/scene-state-machine.md`: implement `GameScene`, register it, add its id to the `SceneId` union. `bjs-feature --kind scene` automates exactly this.
