# Scene State Machine Pattern

A pattern worth adopting once a game has more than a couple of distinct screens. Used by `bjs-scaffold --type game` and `bjs-feature --kind scene`.

## The problem it solves

A game with more than a couple of screens (menu, world map, level, inventory, ...) needs disciplined lifecycle management per screen — otherwise scene teardown leaks GPU resources (see `../babylonjs-full/gotchas.md` #3) and screen transitions accumulate bugs one at a time.

## The pattern

A strict 4-method interface every screen implements:

```ts
interface GameScene {
  readonly sceneId: SceneId; // string-literal union of all valid scene ids
  initialize(context: SceneContext): Promise<void>; // once, lazily, on first transition into it
  enter(params?: SceneParams): Promise<void>;         // every activation (including re-entry)
  exit(): Promise<void>;                               // before leaving — pause, not destroy
  dispose(): void;                                      // full cleanup — actually dispose meshes/materials/observers
}
```

A `SceneTransitionManager` holds a registry of `GameScene` instances keyed by `SceneId`, guards against concurrent transitions (a boolean `isTransitioning` flag is enough), and on `transitionTo(id)`: calls `exit()` on the current scene, lazily calls `initialize()` once per scene instance (tracked in an `initializedSet`), then `enter()`.

## Why `initialize`/`enter` are separate (not just one `enter`)

`initialize` is the expensive one-time setup (mesh creation, asset loading) — runs once ever, regardless of how many times the player revisits the scene. `enter` is cheap, re-run-safe activation logic (reset UI state, resume audio, re-attach input) — runs every time. Collapsing these into one method either re-does expensive setup on every visit, or requires ad hoc "have I initialized yet" checks scattered through one method instead of the framework handling it.

## Adding a new scene (the recipe)

1. Implement `GameScene` for the new screen.
2. Register it with the transition manager (`registerScenes()`/equivalent).
3. Add its id to the `SceneId` union type.

That's the whole surface — `bjs-feature --kind scene` should produce exactly these three edits, not more.

## Two legitimate exceptions

Pre-game screens that run **before any `GameScene`-worthy state exists** (a main menu, a character-creation wizard before there's a save file) can reasonably live *outside* this FSM as plain classes with a simpler `mount()/show()/hide()/dispose()` surface — forcing them through the full `GameScene` lifecycle (which assumes a `SceneContext` with engine/scene/gameState) adds ceremony without benefit when there's no game state yet.

## When a "hot-swap" is needed

For state changes that invalidate several scenes at once (e.g. jumping to a freshly-generated new game world), a `replaceScene(id, freshInstance)` operation on the manager — swapping a registered scene for a new instance atomically — avoids any of the swapped scenes holding a stale reference to old generator/state objects.

## Scope note

This is a **conditional recommendation for `--type game` projects with more than ~2–3 distinct screens**, not a mandate — see `../swe-principles/architecture-principles.md` for why `bjs-scaffold` asks rather than assumes.
