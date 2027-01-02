---
name: bjs-scaffold
description: Scaffolds a new Babylon.js application or game project from scratch (Vite + TypeScript, engine bootstrap, testing, structured logging, config-driven behavior, and an initial ARCHITECTURE.md). Accepts either explicit flags or a free-text description of the idea (--idea "...") that gets inferred into flags and confirmed before anything is written. Use when the user wants to start a new Babylon.js project, set up Babylon.js with Vite and TypeScript, create a new 3D web app or WebGL/WebGPU game, scaffold a Babylon.js or Babylon Lite project, or describes a game/app idea they want built. Triggers on phrases like "new babylon.js project", "scaffold a babylon game", "set up babylon.js with vite", "start a babylon lite app", "create a new 3d web app with babylon", or a described idea like "build me a cozy space trading game". Takes no arguments to print full usage.
---

# bjs-scaffold

Creates a new Babylon.js project: package.json, tsconfig, Vite config, testing setup, base `src/` structure, and an initial `docs/ARCHITECTURE.md`. Part of the `bjs-skillkit` (see the repo root `README.md` for the full skill list and `bjs` for lifecycle guidance).

## Usage

Called with no flags and nothing descriptive to go on (a bare "scaffold a new babylon.js project" and nothing else), print exactly this usage block and stop — do not guess required flags. Called with a free-text description of what to build — whether passed explicitly as `--idea "..."` or simply written as the request itself (e.g. "scaffold a cozy idle space-mining game for mobile with cloud saves") — treat the whole description as `--idea`'s input and follow step 1 below instead of printing usage.

```
bjs-scaffold — create a new Babylon.js app or game

  --idea "<free text>"       describe what you want to build in your own words instead of passing flags directly —
                              inferred into the flags below per
                              bjs-reference/reference/project-structure/idea-to-flags.md, then confirmed with you
                              as one batch before anything is written. Any flag also passed explicitly wins over
                              what's inferred from --idea.

Required (unless inferred from --idea and confirmed):
  --name <string>            project name (used for package.json name + directory name)
  --type app|game            project type — see bjs-reference/reference/project-structure/{app,game}-structure.md
  --engine full|lite         Babylon.js (full, v9) or Babylon Lite — see bjs-reference/reference/babylonjs-lite/feature-comparison.md
                              No default — always ask if omitted or ambiguous in --idea; the choice has real
                              consequences (WebGL fallback, feature availability) that shouldn't be silently defaulted.

Optional:
  --profile quality|performance|balanced   default: balanced — see bjs-reference/reference/performance/profiles.md
  --physics none|havok                     default: none (full engine only; Lite has no physics integration yet)
  --backend none|express                   default: none — companion Node/Express server + `npm run dev:full` to
                                              run client and server together, see
                                              bjs-reference/reference/project-structure/server-structure.md.
                                              Single-player REST persistence/proxying only — not multiplayer
                                              networking (live sync, matchmaking), which stays out of scope.
  --xr                                     add WebXR bootstrap (full engine only)
  --assets                                 project loads external 3D assets (glTF) at runtime, not just
                                            primitive/procedural geometry — if omitted, asked once (any --type)
  --scenes single|multi                    (--type game only) one screen to start, or several from day one —
                                            if omitted, asked once; decides whether the scene-transition
                                            machinery is scaffolded now or left for bjs-feature to add later
  --procedural                             (--type game only) uses procedurally-generated content — if omitted, asked once
  --save-system                            (--type game only) needs save/load persistence — if omitted, asked once
  --template default|orbit-viewer|topdown|isometric-perspective|first-person|third-person|
             dataviz-globe|dataviz-plane|physics-playground
                                            default: default — starter scene shape, see
                                              bjs-reference/reference/project-structure/scene-templates.md.
                                              first-person and physics-playground are full engine only.
  --no-debug-tools                         skip the dev-only Inspector-toggle + FPS overlay (on by default,
                                              never shipped in a production build) — see
                                              bjs-reference/reference/babylonjs-full/debug-tooling.md
  --no-testing                             skip Vitest + NullEngine setup (on by default)
  --dir <path>                             default: ./<name>
  --dry-run                                print the file tree that would be created, write nothing

Examples:
  bjs-scaffold --idea "a cozy idle space-mining game for mobile, needs to save progress across devices"
  bjs-scaffold --name solar-explorer --type app --engine full --profile quality --assets --template orbit-viewer
  bjs-scaffold --name idle-miner --type game --engine lite --profile performance --scenes single
  bjs-scaffold --name station-manager --type game --engine full --physics havok --scenes multi --procedural --save-system
  bjs-scaffold --name orbit-outpost --type game --engine full --save-system --backend express
```

## Procedure

1. **If `--idea` was given** (explicitly or as the request itself — see Usage above): apply `../bjs-reference/reference/project-structure/idea-to-flags.md` (which includes `--template` inference via `scene-templates.md`'s own section) to infer as many of the flags below as the description supports. Present the full inferred set in one batch, each with a one-sentence rationale tied to the specific phrase that triggered it, and let the user confirm or correct before proceeding — never silently treat an inferred flag as final. Any flag the user also passed explicitly overrides the corresponding inference. `--type` and `--engine` still can't be silently guessed per that file's rule — if the description leaves either genuinely ambiguous, ask directly rather than including a guess in the batch. Once confirmed, proceed to step 2 using the resulting flag set exactly as if it had been passed directly.

2. **Parse core flags** from the user's request/args string (post step 1, if it ran). If `--name`, `--type`, or `--engine` is still missing, ask for it directly (don't print the full usage block again once the user has clearly started providing flags — just ask for the specific missing one). For `--engine`, if the user seems unsure, summarize the decision guidance from `../bjs-reference/reference/babylonjs-lite/feature-comparison.md` in 2-3 sentences before asking.

3. **Asset-loading check (any `--type`)**: if `--assets` wasn't passed either way, ask one line — will this project load external 3D assets (glTF models) at runtime, or is the scene built from primitives/procedural code only? This decides whether the modern async loader pattern (`../bjs-reference/reference/babylonjs-full/animation-loading.md`) gets wired into the generated bootstrap; read that file only if the answer is yes — skip it entirely otherwise.

4. **Backend check (any `--type`)**: if `--backend` wasn't passed, ask one line — does this project need a companion Node.js/Express server (e.g. server-side persistence beyond `localStorage`, hiding an API key/secret, proxying an external API), started together with the client via `npm run dev:full`? If yes (`--backend express`), read `../bjs-reference/reference/project-structure/server-structure.md` for the folder layout and dependency rules, and `./templates/backend.notes.md` for the concrete file/script/dependency changes this makes to steps 8-11 below. Multiplayer/networking (live state sync, matchmaking) is out of scope for this flag — say so explicitly if that's what the user actually wants, rather than scaffolding something that only looks like it.

5. **If `--type game`**, and any of `--scenes`/`--procedural`/`--save-system` weren't passed, ask the missing ones together as one short batch (don't spread this across multiple turns):
   - Roughly how many simultaneously-simulated objects / interacting systems is this expected to have? Use the answer, per `../bjs-reference/reference/swe-principles/architecture-principles.md`'s ECS threshold guidance, to recommend whether to set up a systems/entities split from the start or keep it simpler. State the recommendation and reasoning, let the user confirm or override — never silently pick one.
   - One screen to start, or several from day one (`--scenes single|multi`)? Per `../bjs-reference/reference/gamedev/scene-state-machine.md`'s own guidance (worth adopting once a game has more than a couple of screens), `single` skips scaffolding `SceneTransitionManager`/`GameScene` machinery now — `bjs-feature --kind scene` can introduce it later, the first time a second screen is actually added. `multi` scaffolds it immediately.
   - Procedurally-generated content (`--procedural`)? If yes, read `../bjs-reference/reference/gamedev/procedural-generation.md` and scaffold a seeded `procedural/PRNG.ts`. If no, skip the file and the folder entirely.
   - Save/load persistence (`--save-system`)? If yes, read `../bjs-reference/reference/gamedev/save-load-systems.md` and scaffold a minimal versioned `game/SaveManager.ts` stub. If no, skip the file entirely. If `--backend express` was also selected (step 4), the save/load path goes through a server-backed `SessionService`/`RestSessionService` instead of talking to `localStorage` directly — see `./templates/backend.notes.md`.

6. **Resolve `--profile`** (default `balanced` if unspecified) against `../bjs-reference/reference/performance/profiles.md` — this determines the concrete values written into the generated render/quality config.

7. **Create the directory** (`--dir` or `./<name>`). If it exists and is non-empty, stop and ask before writing anything into it — never overwrite existing files silently.

8. **Write root config files** using the templates in `./templates/` (`package.json.template`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html.template`, `gitignore`) — substitute `{{PROJECT_NAME}}` and adjust the `package.json` dependency block per `--engine`. Read `./templates/package.json.notes.md` for the full adjustment rules (engine/physics/testing dependency swaps, and a reminder to confirm current package versions rather than trusting the pinned ones verbatim) — the summary:
   - `--engine full`: `@babylonjs/core`, `@babylonjs/loaders`, `@babylonjs/gui`. Add `@babylonjs/havok` if `--physics havok`.
   - `--engine lite`: `@babylonjs/lite` only.
   - Unless `--no-testing`: add `vitest`, `@vitest/coverage-v8`, `jsdom`.
   - `--engine full` and not `--no-debug-tools`: add `@babylonjs/inspector` as a devDependency (lazy-imported at runtime, never in the eager bundle — see `../bjs-reference/reference/babylonjs-full/debug-tooling.md`). `--engine lite` needs no extra dependency for its FPS-overlay-only half.
   - `--backend express` (from step 4): apply every adjustment in `./templates/backend.notes.md` — `package.json` scripts/deps, `vite.config.ts` proxy block, `./templates/tsconfig.server.json` copied to the project root, `.gitignore` addition.

9. **Write `src/`** following `../bjs-reference/reference/project-structure/app-structure.md` (both types) plus `../bjs-reference/reference/project-structure/game-structure.md` (game only). Generate real, working file contents — not stubs with `// TODO` — for at minimum: `main.ts`, the composition root (`app.ts` or `GameApp.ts`), `core/EngineManager.ts` (engine-appropriate: WebGPU→WebGL2 fallback for full, `createEngine`/`startEngine` for Lite — see `../bjs-reference/reference/babylonjs-full/core-concepts.md` and `../bjs-reference/reference/babylonjs-lite/getting-started.md`), `core/ConfigLoader.ts`, `core/Logger.ts` (per `../bjs-reference/reference/swe-principles/logging.md`), and a starter scene built per `--template` (from step 1 inference or direct flag; default `default` — one mesh, one light, one camera) per `../bjs-reference/reference/project-structure/scene-templates.md`, so `npm run dev` shows something relevant to the idea immediately rather than an arbitrary placeholder. Also unless `--no-testing`: write one `NullEngine`-backed smoke test (per `../bjs-reference/reference/swe-principles/testing-strategy.md`) asserting the scene builds without throwing and has the expected mesh count — "testing on by default" means a real passing test exists after scaffold, not just installed tooling.
   - `--type game`: always generate `game/GameState.ts` and `scenes/GameScene.ts` (the interface, per `../bjs-reference/reference/gamedev/scene-state-machine.md`). Generate `core/SceneTransitionManager.ts` and register one real starter scene through it **only if `--scenes multi`**; for `--scenes single`, generate the one starter scene directly without the transition-manager machinery.
   - `--template first-person` with `--engine lite`: per `scene-templates.md`, explain the gap (no verified Lite camera/collision support for this template) and fall back to `orbit-viewer` rather than guessing at an unverified API.
   - `--template physics-playground` with `--engine lite`: per `scene-templates.md`, explain the gap (Havok physics integration isn't in Lite's shipped feature set) and fall back to `orbit-viewer`, same handling as the `first-person` case above.
   - Unless `--no-debug-tools`: write `core/DebugOverlay.ts` (`installFpsOverlay()` always; `installInspectorToggle()` too if `--engine full`) per `../bjs-reference/reference/babylonjs-full/debug-tooling.md`, and call it from the composition root guarded by `if (import.meta.env.DEV) { ... }` so none of it reaches a production build.
   - `--assets` (from step 3): wire the async loader bootstrap (`LoadAssetContainerAsync`/`registerBuiltInLoaders`) per `../bjs-reference/reference/babylonjs-full/animation-loading.md` into the composition root.
   - `--backend express` (from step 4): write `server/` using `./templates/server/*` — always `index.ts` and `Logger.ts`; also `routes/sessions.ts`, `storage/{SessionStorage,FileSessionStorage}.ts` (+ co-located test unless `--no-testing`), and `types/SessionTypes.ts` only if `--save-system` is also set. If `--save-system` is set, also write `src/services/` from `./templates/client-services/*` (`SessionService.ts`, `RestSessionService.ts` + co-located test unless `--no-testing`) and wire `RestSessionService` into the composition root exactly like `--assets`/`--xr` wire into it, per `./templates/backend.notes.md`.
   - `--procedural`/`--save-system` (from step 5): scaffold `procedural/PRNG.ts` and/or `game/SaveManager.ts` respectively, per the reference files read in step 5.
   - `--xr`: add the `createDefaultXRExperienceAsync` bootstrap per `../bjs-reference/reference/babylonjs-full/xr.md` (full engine only — if `--engine lite` and `--xr` were both given, explain XR isn't yet available in Lite and drop the flag rather than silently doing nothing).
   - `--physics havok`: wire the async Havok init per `../bjs-reference/reference/babylonjs-full/physics.md`, including correct ordering (physics-object creation gated behind the resolved plugin). **Full engine only** — if `--engine lite` and `--physics havok` were both given, explain Havok physics isn't available in Lite yet (see `../bjs-reference/reference/babylonjs-lite/feature-comparison.md`) and drop the flag rather than silently doing nothing (same handling as the `--xr`/Lite case above).

10. **Write `.bjs/config.json`**: `{ "type": "...", "engine": "...", "profile": "...", "backend": "none|express", "createdWith": "bjs-skillkit" }`. Every other `bjs-*` skill reads this to avoid re-asking.

11. **Generate `docs/ARCHITECTURE.md`**: follow the same procedure as `bjs-architecture-doc --init --level minimal` (mandatory sections only — Project Identity + Repository Structure with dependency rules, per `../bjs-reference/reference/project-structure/architecture-doc-template.md`). Don't invoke that skill as a separate step if generating inline is simpler — just apply the same template. If `--backend express`, Repository Structure includes `server/` with its dependency-isolation rule, and include the Technology Stack section's Backend row (Node/Express/tsx/concurrently) even at `--level minimal` — the companion server is a scaffold default here, not a later addition.

12. **Write `README.md`** (short: what it is, dev/build/test commands, link to `docs/ARCHITECTURE.md`; if `--backend express`, list `npm run dev:full` as the way to run client+server together, alongside plain `npm run dev` for client-only; always include a short "Deploy" section — `npm run build` outputs a static site to `dist/`, deployable to any static host, e.g. `npx gh-pages -d dist` for a quick one-off — this is documentation, not scaffolded CI/CD infrastructure, which stays out of scope) and **`CLAUDE.md`** (2 lines max: "Babylon.js `<type>` project (`<engine>` engine). See `docs/ARCHITECTURE.md`." — explicitly **not** a forced "read this first" rule-loading directive; each `bjs-*` skill's own frontmatter triggers on relevant requests instead). If `--idea` was used (step 1), also write `docs/IDEA.md`: the original idea text verbatim, the inferred-flags table with each rationale from step 1, and any flags that were resolved by direct question because the idea left them ambiguous — a scaffold-time snapshot of the creative brief, not a living doc `--sync` ever re-derives or overwrites.

13. **`--dry-run`**: perform steps 1-6 (idea inference if applicable, parse, interviews, resolve profile) and then print the full file tree with a one-line purpose per file — write nothing to disk.

14. **After scaffolding**, tell the user the actual commands to run — `cd <dir> && npm install && npm run dev:full` if `--backend express`, otherwise `cd <dir> && npm install && npm run dev` — mention that pressing `i` toggles the Inspector (full engine) and the FPS counter is always on in dev unless `--no-debug-tools`, point out the generic `/run` skill as the fastest way to actually see the running result rather than reading the generated code, and suggest the natural next step: `bjs-feature` to add the first real feature, or `bjs` if they want lifecycle guidance.

## Notes

- All generated code follows the baseline in `../bjs-reference/reference/README.md` (TypeScript conventions, structured logging) regardless of flags — see that file for why this differs from the contextual, ask-first treatment everything else in this procedure gets.
- Never silently default `--engine` — see `../bjs-reference/reference/babylonjs-lite/feature-comparison.md`: choosing wrong has real consequences (no WebGL fallback in Lite; missing physics/XR/GUI as of this skillkit's verification date).
- The step 3/4/5 questions are genuinely skippable via their flags for non-interactive use — they only turn into prompts when the relevant flag is omitted, same pattern as `--engine`.
- `--backend` defaults to `none` and is never silently upgraded — same ask-first pattern as `--engine`. Only `express` is supported for now (see `../bjs-reference/reference/project-structure/server-structure.md`); a second backend framework would widen this to a richer enum, not add a new boolean flag.
- `--idea` is a convenience on top of the same flags, not a separate code path — once step 1 confirms the inferred set, steps 2 onward behave identically to a fully-flagged invocation. It never skips the `--type`/`--engine` ask-if-ambiguous rule, and it never skips presenting the batch for confirmation, even if every flag was confidently inferred.
- `--template` only changes what the starter scene contains (`scene-templates.md`) — it doesn't change file structure, dependencies, or any other flag's behavior. `default` needs no separate call-out since it's just today's baseline scene under a name.
- `--no-debug-tools` is the one opt-out flag in this skill that defaults to *on*, matching `--no-testing`'s pattern — the Inspector/FPS overlay costs nothing in production (see `debug-tooling.md`'s `import.meta.env.DEV` gating) and pays for itself the first time anyone actually looks at the running scene, so there's no reason to make it opt-in.
- Keep `CLAUDE.md` minimal — this skillkit deliberately does not use an "always read `.ai/rules/RULES.md` first" forced bootstrap pattern; important guidance lives in `/reference` and is reached via each skill's own trigger keywords instead.
