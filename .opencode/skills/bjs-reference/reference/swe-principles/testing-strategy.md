# Testing Strategy

## Framework: Vitest

Default for both `--type app` and `--type game`: Vitest (+ `@vitest/coverage-v8`, `@vitest/ui` optionally). `jsdom` environment for anything touching DOM/UI code; plain `node` environment for pure-logic modules (procedural generation, game rules, math utilities) — split via `environmentMatchGlobs` in `vitest.config.ts` rather than forcing everything through `jsdom` (`node` is faster and pure logic doesn't need a DOM).

## Testing Babylon.js scene code: `NullEngine`

```ts
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";

const engine = new NullEngine();
const scene = new Scene(engine);
// exercise real Babylon.js APIs (mesh creation, transforms, scene graph) with no actual GPU/canvas required
```

`NullEngine` runs the real Babylon.js scene graph and math without a rendering backend — prefer it over hand-mocking Babylon's API surface for anything that genuinely exercises Babylon objects (mesh creation, parenting, bounding info). Reserve hand-written mocks for isolating a unit that merely *receives* a Babylon object as a parameter and shouldn't need a real engine to test its own logic.

## What to prioritize testing

Pure-TS domain/game logic (procedural generation determinism, save/load round-trips, skill-check/combat formulas, config parsing) is the highest-value, lowest-friction target — no Babylon.js coupling needed at all if the domain layer is kept Babylon-import-free (see `../project-structure/game-structure.md`'s dependency rules). Scene/rendering code is lower-value to unit-test exhaustively (visual correctness isn't unit-testable anyway) — a handful of `NullEngine`-backed smoke tests (scene builds without throwing, expected mesh count after a factory call) is usually enough there.

## Injectable randomness

Any function using the seeded PRNG (see `../gamedev/procedural-generation.md`) should accept it as a parameter rather than reaching for a module-level singleton — makes deterministic test assertions straightforward (`performSkillCheck(character, dc, fixedRng)`).

## Colocation

`*.test.ts` next to source — see `typescript-conventions.md`.
