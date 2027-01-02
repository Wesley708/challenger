# Save / Load Systems

## What belongs in a save file

Player-caused state that cannot be re-derived: current position/progress, inventory contents, quest state, unlocked/discovered flags, and — critically — the **seed** for any procedural content plus a compact list of deltas the player caused against the generated baseline (destroyed an asteroid, looted a container, completed a station upgrade). See `procedural-generation.md` for why the bulk generated data itself should never be serialized directly.

## What does not belong in a save file

- Anything deterministically re-derivable from (seed + deltas) — regenerate it on load instead of storing it.
- Babylon.js scene state itself (meshes, materials) — a save file describes game state, not render state; rebuild the scene from game state on load, don't attempt to serialize/deserialize live Babylon objects as part of a save (see `../babylonjs-full/animation-loading.md` on scene serialization being a different, unrelated concern — authored-content round-tripping, not game saves).

## Autosave

A periodic `setInterval`-driven autosave (not `registerBeforeRender` — see `game-loop-patterns.md`) is the standard approach; debounce/coalesce so a burst of state changes doesn't trigger a save-write storm.

## Storage backends

For a browser-only app: `localStorage`/`IndexedDB` directly. For a project with a companion server (`--backend express`, see `../project-structure/server-structure.md`): a file-backed session store behind a small REST surface is enough for most single-player games — don't reach for a full backend framework's session/auth machinery for what's fundamentally "load this JSON blob by id," and don't reach for a DB-backed store speculatively either; that's a valid future evolution behind the same storage interface, not something to scaffold now. If building a file-backed store, guard against path traversal on any user-supplied save/session id (validate as a UUID or similarly constrained format before touching the filesystem).

## Versioning

Save files outlive code. Include a schema/version field from the very first save format, even before you have a second version to migrate from — retrofitting versioning onto an already-shipped unversioned save format is much more painful than starting with a `version: 1` field that costs nothing initially.
