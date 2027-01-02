# Mapping a Described Idea to Scaffold Flags

Used by `bjs-scaffold --idea "<free text>"` and `bjs --suggest "<goal>"` — the same free-text-to-flags heuristic backs both a direct scaffold shortcut and a stand-alone recommendation, so it lives in one place rather than being duplicated across both `SKILL.md`s.

## Signals

- **`--type app|game`**: progression, score, win/lose framing, "player", "level" → `game`. A single visualization/tool/no-player-agency framing → `app`. If neither signal is clear, don't guess — this decides which structure template (`app-structure.md` vs. `game-structure.md`) applies wholesale.
- **`--engine full|lite`**: "mobile", "fast load", "tiny bundle", "lightweight" → leans `lite` (see `../babylonjs-lite/feature-comparison.md`). "Photorealistic", "high fidelity", "cinematic" → leans `full` + `quality` profile. Any of these explicit hard requirements rules out `lite` outright, regardless of the size/perf signal:
  - non-trivial physics simulation
  - WebXR/VR
  - complex `@babylonjs/gui` UI
  - multiplayer/networking
  Never silently resolve `--engine` even when a signal leans clearly one way — state the inferred choice and the reasoning, then let the user confirm or override. Choosing wrong has real consequences (no WebGL fallback in Lite, missing features) — see `../babylonjs-lite/feature-comparison.md`.
- **`--profile quality|performance|balanced`**: mirrors the engine signal above — mobile/fast-load leans `performance`, photorealistic/fidelity leans `quality`. Absent a clear signal, `balanced` (the scaffold default) needs no separate call-out.
- **`--physics none|havok`**: explicit mention of physics, gravity, collisions-with-response, ragdoll, vehicles → `havok` (full engine only).
- **`--xr`**: explicit VR/AR/WebXR mention.
- **`--backend none|express`**: "save across devices", "leaderboard", "accounts", "server", "backend", "hide my API key", "call an external API" → `express`. A purely local/offline framing, or no mention at all → `none` (the default) — don't infer a backend from an unrelated feature just because one could technically be bolted on. See `../project-structure/server-structure.md`.
- **`--scenes single|multi`** (game only): "menu", "multiple levels/areas/stations", "hub" → `multi`. A single continuous scene/world → `single`.
- **`--procedural`** (game only): "procedurally generated", "infinite", "randomized", "seed" → set.
- **`--save-system`** (game only): "save my progress", "continue where I left off", "persistent" → set. Combine with the `--backend` signal above — "save across devices"/"cloud save" implies `--save-system` **and** `--backend express` together, not `--save-system` alone.
- **`--name`**: derive a kebab-case candidate from the idea's subject (e.g. "a cozy idle space mining game" → `idle-space-miner`) and propose it — a naming choice is low-stakes enough to propose-and-confirm in the same batch as everything else, rather than a separate blocking question.
- **`--template`**: see `scene-templates.md`'s own "Inferring `--template` from a described idea" section — the signal words live there since they're stated alongside the templates themselves, not duplicated here.

## What never gets silently inferred

`--type` and `--engine` are consequential enough that an ambiguous or absent signal means **ask**, not guess — same rule as a bare `bjs-scaffold` invocation with no `--idea` at all. Everything else above degrades gracefully to its documented default when the idea text doesn't mention it.

## Presenting the result

State every inferred flag with a one-sentence rationale citing the specific phrase that triggered it (e.g. "`--engine lite` — you said 'needs to load fast on mobile', see feature-comparison.md"), as one batch, then let the user confirm or correct before treating any of it as final — never proceed on an inferred flag the user hasn't seen. This is the same "state the recommendation, let the user confirm or override" pattern used elsewhere in this skillkit (e.g. `bjs-scaffold`'s ECS-threshold question).
