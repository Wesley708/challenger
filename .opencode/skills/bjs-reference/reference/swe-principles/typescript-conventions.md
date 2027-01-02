# TypeScript Conventions

## `tsconfig.json` baseline

`strict: true`, modern target (`ES2022`+), `moduleResolution: "bundler"` (matches Vite), `noUnusedLocals`/`noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`. `noEmit: true` when Vite/esbuild handles transpilation and `tsc` is used purely as a type-checking gate in the build script (`"build": "tsc && vite build"`) — don't run two separate transpilation paths.

## Naming

Simple, modern, descriptive TypeScript naming — `PascalCase` for types/interfaces/classes/enums, `camelCase` for variables/functions/methods, `SCREAMING_SNAKE_CASE` reserved for true module-level constants, not every `const`. Name for what something *is* or *does*; avoid unnecessary abbreviations. No Hungarian-notation-style type prefixes/suffixes (`strName`, `dataObj`) — TypeScript's type system already tells the reader the type, the name should carry the meaning instead.

The concrete case worth calling out explicitly: **no `I`-prefix on interfaces** — `SessionService`, not `ISessionService`. This reflects current, widely-held TypeScript community convention (the `I`-prefix is a C#/Java holdover the TypeScript team itself has moved away from) — the interface/class distinction is an implementation detail that shouldn't leak into the name callers use.

## Path aliases

`@/*` → `src/*` is the conventional alias (configured in both `tsconfig.json` `paths` and the bundler's `resolve.alias`) — keep them in sync; a mismatch between the two is a common "works in editor, fails at build" bug.

## Typed `mesh.metadata` instead of unsafe casts

See `../babylonjs-full/gotchas.md` #9 — this is the one Babylon.js-specific TypeScript pattern worth calling out on its own: `AbstractMesh.metadata` is untyped (`any`), so attaching custom app/game data to a mesh should go through a small typed helper module (`setMeshMeta`/`getMeshMeta`) rather than `as unknown as X` casts scattered across call sites. Cheap to set up, meaningfully safer.

## Test colocation

`*.test.ts` next to the source file it tests, not a parallel `tests/` tree — keeps a test's relevance to its source obvious and reduces the chance a moved/renamed source file leaves an orphaned test behind unnoticed. This is a style choice, not an objective correctness rule — stated here as this skillkit's default because it scales well from a solo prototype to a large codebase without restructuring, not because a central `tests/` tree is wrong.

## Avoid unsafe casts generally

`as unknown as X` anywhere is worth a second look — it's usually either a sign the type actually needs to be modeled properly (a discriminated union, a proper interface) or, for genuine third-party-API gaps (like Babylon's `metadata: any`), should be isolated behind one typed boundary (as above) rather than repeated inline.
