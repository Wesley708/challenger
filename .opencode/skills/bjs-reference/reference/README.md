# `bjs-reference/reference/` — Shared Baseline

Physically nested inside the `bjs-reference` skill (see `../SKILL.md`) so a plain `cp -r skills/. .claude/skills/` installs it along with everything else — but every `bjs-*` skill reads from here instead of restating, not just `bjs-reference` itself. This is why the whole kit must be installed as one set (see the repo root `README.md`). A skill's procedure citing one of these files for one specific step is a pointer to *where the detail lives*, not the only place it applies — when no explicit citation covers the situation at hand, the applicable file below still governs.

Two kinds of guidance live here, and they're applied differently — this is deliberate, not inconsistent:

- **Architectural/structural trade-offs** — the ECS threshold, layering, config-externalization, UI/game-logic decoupling shape (`swe-principles/architecture-principles.md`, `gamedev/`). Genuinely conditional: the right answer depends on project size/shape, so skills *ask and advise*, never dictate.
- **Code-level baseline** — TypeScript conventions, structured logging, Babylon.js correctness gotchas (`swe-principles/typescript-conventions.md`, `swe-principles/logging.md`, `babylonjs-full/gotchas.md`). Applied *unconditionally* by every operative skill's generated code, because there's no real trade-off here to weigh — strict typing and a structured logger are never the wrong call.

| Directory | Baseline it sets |
|---|---|
| `swe-principles/` | Software engineering + TypeScript: architecture principles (layering, ECS threshold, UI/game-logic decoupling, config-driven behavior), TypeScript conventions (strict config, naming, typed metadata), testing strategy, structured logging |
| `gamedev/` | Game development patterns: scene state machines, game-loop ticker choice, procedural generation/determinism, save/load design |
| `babylonjs-full/` | Babylon.js (full engine, v9.x) API correctness and gotchas, plus the Inspector/FPS dev-tooling pattern |
| `babylonjs-lite/` | Babylon Lite API, feature coverage, and migration |
| `performance/` | Cross-engine rendering performance strategy, profile definitions (`quality`/`performance`/`balanced`), mobile/desktop targeting |
| `project-structure/` | Baseline `src/` layout for `--type app`/`game`, the optional companion-backend (`--backend express`) layout, the `ARCHITECTURE.md` template, the starter scene template catalog (`--template`), and the free-text-idea-to-flags heuristic used by `--idea`/`--suggest` |
| `freshness/` | What's verified, against which version, and when — see `bjs --check-freshness` |

If a decision genuinely isn't covered by any file here, that's a gap worth filing, not license to freelance a one-off pattern — see `swe-principles/architecture-principles.md`'s closing note on preferring an existing, consistent pattern over introducing a new one.
