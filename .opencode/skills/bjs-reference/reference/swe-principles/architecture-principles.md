# Architecture Principles (Contextual, Not Absolute)

These are stated as **conditions under which a pattern earns its complexity**, not as blanket rules. It's common to see something like "always use ECS" stated as an absolute rule in a codebase that doesn't actually use ECS itself — a rule nobody follows isn't a rule, it's aspirational noise. `bjs-scaffold`/`bjs-feature` should *ask and advise* using the conditions below, not dictate.

## Layering (engine / rendering / gameplay / simulation / UI)

Keep these separated **once a project has more than one of them meaningfully entangled** — for a small app-type project with a handful of files, one flat `src/` with clear file names can be entirely appropriate; forcing a 5-layer folder structure on a 300-line prototype is over-engineering. The trigger condition: you're spending time working out "which layer does this belong in" more than once — that's the signal to introduce the split, not before.

## Game state/logic decoupled from UI

Once a domain layer (`game/`) exists, keep the dependency arrow one-directional: UI/scenes read game state and call into game logic; game logic never imports, references, or calls back into UI/scene types. Two failure modes to watch for: (a) game-rule computation creeping into a UI panel or scene file because it was convenient to inline it there — the rule becomes untestable without a scene and can't be reused if a second UI (a different platform, a headless server, an automated test) needs it; (b) game code holding a reference into a specific UI component to "just update the label" — couples the domain layer to one concrete UI implementation and turns swapping UI approaches (see `../babylonjs-full/gui.md`'s HTML-overlay vs. `@babylonjs/gui` choice) into a rewrite of game logic instead of just the UI layer. Notify the UI of state changes via a mechanism the UI layer itself owns (an Observable/event emitter it subscribes to, or simply re-reading state after calling a game-logic method) — never by handing the domain layer a UI object to mutate directly.

This is the principle behind the `game/` dependency rule in `../project-structure/game-structure.md` ("must not import ... `ui/`") — that rule is this principle's concrete, checkable form, and `bjs-review`/`bjs-architecture-doc --sync` can catch violations of it via import analysis.

## ECS / systems-based architecture

Consider an entities+systems split **once you have either**: (a) more than roughly a dozen similar simulated objects whose per-frame update logic is identical in shape (orbit bodies, enemies, particles-with-behavior), or (b) more than a couple of cross-cutting systems that each need to iterate the same object set (physics, AI, rendering-sync all touching "every enemy"). Below that threshold, a plain class hierarchy per object type, updated by a straightforward `for` loop, is simpler and not worse — don't introduce a full ECS framework/library for a project that has three enemy types and one system.

Note: "ECS-inspired" (data-holding entity classes + separate stateless system classes iterating them) is a lighter, often-sufficient middle ground — it gets most of the separation-of-concerns benefit without adopting a full ECS library's query/archetype machinery, and is a reasonable default before reaching for a real ECS.

## Config-driven behavior

Externalize a value into a JSON config file once it's something a non-programmer (or you, tuning by feel) would plausibly want to change without touching code — scaling factors, difficulty tuning, feature flags. Don't externalize genuinely structural constants (a coordinate-system handedness, an internal buffer size) just for the sake of "everything configurable."

## Structured logging over `console.log`

Always worth it, at any project size — the cost (one small static `Logger` class, see `logging.md`) is low and the payback (toggleable verbosity, module filtering, a debuggable history buffer) starts paying off immediately, even in a solo prototype. This is one of the few near-unconditional recommendations in this file.

## General SWE principles (SRP, separation of concerns, loose coupling)

These remain broadly true regardless of project size, but apply them as *guardrails against actual pain observed*, not as an upfront design exercise — refactor a file that's grown unwieldy (a rough signal: you're scrolling past 400–500 lines to find the part you need, or a change here keeps requiring an unrelated change over there) rather than pre-splitting everything into small files before any of them have proven they need it.

## When adding a new pattern to an existing project

Prefer extending the project's existing pattern (even if it's not your first choice) over introducing a second, competing pattern for the same concern — two ways of doing state management/scene transitions/config loading in one codebase is worse than either one applied consistently. Ask before introducing a genuinely new architectural pattern into an established project.
