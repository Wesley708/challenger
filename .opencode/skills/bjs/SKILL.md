---
name: bjs
description: Orchestrator and lifecycle guide for the bjs-skillkit — explains the full set of bjs-* skills, recommends which one(s) to run and with which flags for a described goal, and runs a freshness check that verifies the skillkit's reference material against the live Babylon.js and Babylon Lite repositories. Use when the user has a Babylon.js project idea and isn't sure where to start, asks what Babylon.js skills are available, wants a recommendation for how to build something in Babylon.js, or asks whether the skillkit's guidance is still current. Triggers on "babylonjs skillkit", "what babylon.js skills do I have", "help me build a babylon.js game/app idea", "is this babylon.js advice still current", "check babylon.js skillkit freshness". Takes no arguments to print the full skill overview.
---

# bjs

The entry point into `bjs-skillkit`. Doesn't scaffold or edit project files itself (beyond what `--check-freshness` writes to its own report) — it routes to the other `bjs-*` skills and keeps the reference material honest over time.

## Usage

No flags → print the full overview below.

```
bjs — bjs-skillkit orchestrator

  (no flags)                  full skill overview + lifecycle guidance (below)
  --list                      just the skill list, one line each
  --suggest "<goal>"          recommend which skill(s) to run, in what order, with which flags, for a described goal
  --check-freshness           verify reference/ claims against the live Babylon.js / Babylon Lite repos

Examples:
  bjs --suggest "small idle clicker game for mobile, want it fast to load"
  bjs --check-freshness
```

## Baseline

Two kinds of guidance apply across every operative skill, differently — see `../bjs-reference/reference/README.md`: architectural trade-offs (`swe-principles/architecture-principles.md`, `gamedev/`) are contextual, asked rather than dictated; code-level baseline (TypeScript conventions, logging, Babylon.js correctness) applies unconditionally regardless of flags.

## Skill overview (print this for a bare invocation)

| Skill | Kind | Purpose |
|---|---|---|
| `bjs-sketch` | operative | Zero-build, single-HTML-file Babylon.js prototype — before there's a project at all |
| `bjs-scaffold` | operative | Create a new Babylon.js app or game project |
| `bjs-feature` | operative | Add a scene/system/mechanic/UI-panel/shader to an existing project |
| `bjs-architecture-doc` | operative | Generate/sync `docs/ARCHITECTURE.md` |
| `bjs-performance-audit` | operative | Review rendering/runtime performance against a `--profile` |
| `bjs-mobile-check` | operative | Platform/device targeting checklist (input, viewport, packaging) |
| `bjs-lite-port` | operative | Migration helper: full Babylon.js → Babylon Lite |
| `bjs-review` | operative | Babylon.js-specific code review lens (gotchas, GPU-resource discipline) |
| `bjs-reference` | read-only | On-demand Babylon.js/Lite API and pattern lookup |

## Typical lifecycle

```
idea
 ├─ bjs-sketch --idea "<idea>"                         (optional — zero-build single file, "does this even work")
 ├─ bjs-scaffold --idea "<idea, in your own words>"   (direct — infers + confirms flags, then scaffolds)
 └─ bjs --suggest "<goal>"                             (indirect — just the recommendation, no commitment yet)
     └─ bjs-scaffold --type ... --engine ... --profile ... --template ...
         └─ /run                                       (see it actually running, not just the code)
         └─ bjs-feature --kind scene|system|... (repeat as the project grows)
             ├─ bjs-architecture-doc --sync       (keep the doc honest as structure changes)
             ├─ bjs-review                        (before a PR / merge)
             ├─ bjs-performance-audit             (once there's something to measure)
             └─ bjs-mobile-check                  (once mobile/desktop packaging is a real question)
         └─ bjs-lite-port                          (only if bundle size/perf later forces a full→lite move)
```

`bjs-sketch` is the lowest-ceremony rung — no project, no npm, just one HTML file to validate an idea before deciding it's worth `bjs-scaffold` at all; see `bjs-sketch/SKILL.md`'s promotion path for moving from one to the other. `/run` is a generic (non-`bjs-*`) skill that launches and drives whatever app is in the working directory — worth reaching for right after scaffolding to actually look at the result instead of reading the generated code. `bjs-reference` sits outside this flow entirely — it's meant to auto-trigger on ordinary Babylon.js API questions at any point, not to be invoked as a lifecycle step.

## `--suggest "<goal>"` procedure

1. Apply `../bjs-reference/reference/project-structure/idea-to-flags.md` to the described goal to infer a full flag set — this is the same heuristic `bjs-scaffold --idea "<free text>"` uses, so the two stay consistent rather than drifting apart.
2. Recommend a concrete `bjs-scaffold` invocation with all flags filled in, plus a one-sentence rationale per flag choice (cite the relevant `reference/` file, e.g. "`--engine lite` — no physics/XR mentioned, bundle size matters for mobile, see bjs-reference/reference/babylonjs-lite/feature-comparison.md").
3. If the goal implies features `bjs-scaffold` doesn't cover directly (e.g. "with a save system", "procedurally generated"), name the follow-up `bjs-feature`/reference material to reach for (`bjs-reference/reference/gamedev/save-load-systems.md`, `bjs-reference/reference/gamedev/procedural-generation.md`).
4. If the goal is ambiguous on a consequential axis (engine choice, app vs. game), ask rather than guessing — same rule `idea-to-flags.md` states and `bjs-scaffold` itself follows.
5. Mention the shortcut: `bjs-scaffold --idea "<the same goal text>"` runs this exact inference inline and, once confirmed, scaffolds immediately — `--suggest` is for wanting the recommendation without committing yet; passing the idea straight to `bjs-scaffold` is for wanting to build now.

## `--check-freshness` procedure

1. Read `../bjs-reference/reference/freshness/version-matrix.md` for the last-verified versions/dates.
2. Check the current project's installed `@babylonjs/core` or `@babylonjs/lite` version (`package.json`) if run inside a scaffolded project; otherwise check the latest published versions directly (`gh api repos/BabylonJS/Babylon.js/releases/latest`, and note Babylon Lite has no stable versioning scheme — check repo activity/docs changes instead).
3. If the installed/latest version is newer than what's recorded as verified, fetch the relevant release notes/changelog and summarize what's new, flagging anything that looks like it could invalidate or extend current `bjs-reference/reference/babylonjs-full/*` or `bjs-reference/reference/babylonjs-lite/*` content — cross-reference against the "Known volatility points" list in `version-matrix.md` first, since those are the files most likely to actually need a change.
4. Report findings to the user. Do **not** silently rewrite `reference/` content during a freshness check — this is a detection pass; propose the specific file(s) and specific claim(s) that need review, and let the user (or a follow-up edit) decide the update.
5. If everything checks out, update the "Verified date" in `version-matrix.md` to today and say so — a confirmed-current pass is worth recording, not just a silent no-op.
