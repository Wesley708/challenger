# `ARCHITECTURE.md` Template (Toolbox Model)

Used by `bjs-architecture-doc`. Deliberately loosened from "many mandatory sections" to "2 mandatory + a menu" — a rigid, fully-mandatory template tends to accumulate unmaintained, aspirational sections nobody updates; a small mandatory core that's actually kept honest by tooling (see `--sync` below) beats a large one that quietly rots.

## Mandatory — written at `--init`, any `--level`

### 1. Project Identity
Table: Name, package name, current scope (one line — what does this project do *today*, not the long-term vision), target engine (`full` | `lite`), type (`app` | `game`).

### 2. Repository Structure
Full annotated file tree **with inline dependency rules** — which layer may import which, stated explicitly next to the tree (not in prose elsewhere). This is the section that keeps an AI agent (or a new contributor) from wiring layers together incorrectly as the project grows, and it's the one section `bjs-architecture-doc --sync` can mostly re-derive automatically from the actual repo state, so drift here is structurally hard to accumulate. If the project has a companion backend (`.bjs/config.json`'s `backend: "express"`), the tree includes `server/` with its own dependency-isolation rule — see `../project-structure/server-structure.md` — even at `--level minimal`, since a scaffolded server is a day-one structural fact, not a later addition.

## Optional — add via `--level standard|full`, or manually as the project grows

Each carries an inline note in the generated skeleton: *"Add this section once your project has ___."* None are pre-filled with placeholder prose at `--init minimal` — an empty project doesn't need a Testing Architecture section describing zero tests.

| Section | Add once... |
|---|---|
| 3. Technology Stack | You have more than the scaffold defaults (added dependencies worth documenting) — include immediately, even at `--level minimal`, if `--backend express` was chosen: Node/Express/tsx/concurrently are scaffold defaults in that case, not a later addition |
| 4. Architecture Patterns in use | A named pattern (Factory, Strategy, State Machine, ...) is actually present — list only what's real, not aspirational (see `../swe-principles/architecture-principles.md`) |
| 5. Render/Game Loop Pipeline | More than one system touches the per-frame update — document the exact order, it's load-bearing |
| 6. Entity/Domain Model | You have more than a couple of data classes worth a table |
| 7. Input & Camera | Controls get non-trivial (more than default camera behavior) |
| 8. Performance Strategy | Optimization work has actually started — list what was *done*, not a generic checklist (that belongs in `bjs-performance-audit`, not here) |
| 9. Configuration Reference | More than one config file exists |
| 10. Testing Architecture | Tests exist — table of test directory/file → scope → framework |
| 11. Initialization Sequence | Startup has more than a couple of steps worth tracing |
| 12. Key Design Decisions | **Append to this over time**, never front-load it. One row per non-obvious decision: decision → rationale. This is the project's running ADR log, inline rather than a separate `docs/adr/` folder. |
| 13. Future Considerations | You have concrete, near-term planned additions worth flagging to whoever (human or agent) reads this next |

## `--sync` behavior

Re-derives §1–2 from the actual repo tree every run (file tree, and dependency-rule violations it can detect via import analysis). For everything else, it reports what's missing/stale and asks for the prose — it does not fabricate content for sections it can't verify (an Architecture Patterns section listing a pattern nobody actually implemented is worse than no section at all).

## `--check`

Read-only variant of `--sync` — reports drift, writes nothing. Useful as a pre-PR sanity check or wired into a habit of running before a review.
