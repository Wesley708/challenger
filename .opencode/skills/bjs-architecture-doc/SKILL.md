---
name: bjs-architecture-doc
description: Generates or synchronizes a Babylon.js project's docs/ARCHITECTURE.md — a machine/AI-readable architecture reference with an annotated repository structure and explicit inter-layer dependency rules, plus optional sections (tech stack, patterns in use, render/game loop, performance strategy, testing, design-decision log) added as the project grows. Use when the user wants to document project architecture, write or update ARCHITECTURE.md, or when architecture documentation has drifted from the actual code. Triggers on "write ARCHITECTURE.md", "update architecture doc", "document this babylon.js project's structure", "architecture doc out of sync", "generate architecture reference". Takes no arguments to print full usage.
---

# bjs-architecture-doc

Creates and maintains `docs/ARCHITECTURE.md` using the toolbox model in `../bjs-reference/reference/project-structure/architecture-doc-template.md`: two mandatory sections (Project Identity, Repository Structure with dependency rules), the rest added progressively. Part of `bjs-skillkit`.

## Usage

No flags → print this block and stop:

```
bjs-architecture-doc — generate or sync docs/ARCHITECTURE.md

  --init                      create a new ARCHITECTURE.md (mandatory sections only, expanded by --level)
  --sync                      update an existing ARCHITECTURE.md from the current repo state
  --level minimal|standard|full   default: standard — controls which optional sections get scaffolded (see below)
  --check                     read-only: report drift between the doc and the repo, write nothing

Exactly one of --init / --sync / --check is expected per invocation.

Examples:
  bjs-architecture-doc --init --level minimal
  bjs-architecture-doc --sync
  bjs-architecture-doc --check
```

## `--level` meaning

- `minimal`: only the two mandatory sections (Project Identity, Repository Structure + dependency rules).
- `standard` (default): mandatory + Technology Stack, Architecture Patterns in use, Testing Architecture — the sections almost every project accumulates early.
- `full`: standard + Render/Game Loop Pipeline, Entity/Domain Model, Input & Camera, Performance Strategy, Configuration Reference, Initialization Sequence, Key Design Decisions log, Future Considerations — the complete set from `../bjs-reference/reference/project-structure/architecture-doc-template.md`.

Never scaffold a section with placeholder/invented prose — an empty or aspirational section is worse than an absent one. For any optional section included by `--level`, either fill it from real, observable repo state (file tree, actual `package.json` deps, actual test files found) or leave it as a one-line "not yet documented — fill in: ..." prompt for the user, clearly marked as such.

## Procedure — `--init`

1. Read `.bjs/config.json` if present (type, engine) — falls back to asking if absent (this skill can run standalone, not only from `bjs-scaffold`).
2. Build **Project Identity**: name (from `package.json`), current scope (ask the user for one sentence — this can't be inferred), target engine, type.
3. Build **Repository Structure**: walk the actual `src/` tree, produce an annotated tree (one-line purpose per folder — infer from folder name + a peek at 1-2 files inside; ask if genuinely ambiguous), and state the dependency rules explicitly next to it. For a project scaffolded by `bjs-scaffold`, the rules from `../bjs-reference/reference/project-structure/app-structure.md`/`game-structure.md` apply directly; for a pre-existing project, infer rules from actual import patterns found (e.g. `grep -r "from ['\"]\.\./\.\./game" src/render` to check for violations) rather than assuming the skillkit's defaults apply.
4. Scaffold whichever additional sections `--level` calls for, per the rules above.
5. Write `docs/ARCHITECTURE.md`.

## Procedure — `--sync`

1. Re-derive §1 (Project Identity) and §2 (Repository Structure) from current repo state exactly as in `--init` steps 2-3, and overwrite those two sections.
2. For every other section present in the existing doc: check whether the repo state it describes has changed (new test files not reflected in a Testing Architecture table, a new config file not in Configuration Reference, a new top-level `src/` folder not in the annotated tree, an import that violates a stated dependency rule). Update what it can verify; for anything requiring judgment (new Architecture Pattern worth naming, a design decision worth logging), report it as a suggested addition rather than writing it in unprompted.
3. Never delete the Key Design Decisions log or Future Considerations section content — those are hand-written and append-only; sync only ever adds to them if the user explicitly asks, never removes.
4. Report a short summary of what changed.

## Procedure — `--check`

Same analysis as `--sync` step 2, but produce a drift report only — do not write to `docs/ARCHITECTURE.md`. Useful before a PR or as a standalone sanity check.

## Notes

- This skill's own dependency-rule-violation check (via `grep`/`Grep`) is the mechanism that makes Repository Structure genuinely hard to let drift — lean on it rather than trusting memory of what the rules were meant to be.
- If `docs/ARCHITECTURE.md` doesn't exist and `--sync`/`--check` was requested, say so and suggest `--init` instead of fabricating one from scratch under the wrong flag.
