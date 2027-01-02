# Version Matrix

Tracks which Babylon.js / Babylon Lite versions the `/reference` content in this skillkit was last verified against. `bjs --check-freshness` reads this file first.

| Engine | Verified version | Verified date | Verified against |
|---|---|---|---|
| `@babylonjs/core` (full) | 9.x (9.0 released 2026-03-26) | 2026-08-28 | Official 9.0 announcement (Windows Developer Blog, 3 parts), Babylon.js forum 9.0 thread, GitHub releases |
| `@babylonjs/lite` | pre-1.0 / actively evolving | 2026-08-28 | `BabylonJS/Babylon-Lite` repo docs (`docs/lite/*`), project README |

## How to re-verify

1. Check the latest release tag: `gh api repos/BabylonJS/Babylon.js/releases/latest` (or the [releases page](https://github.com/BabylonJS/Babylon.js/releases)).
2. Check `BabylonJS/Babylon-Lite` for repo activity / new docs under `docs/lite/` — Lite has no stable versioning scheme yet, so "verified date" matters more than a version number for it.
3. Diff the release notes since the "Verified date" above against the claims in `reference/babylonjs-full/whats-new-v9.md` and `reference/babylonjs-lite/*`.
4. Update this table's dates once you've re-read the affected files, even if nothing changed — a checked-and-still-accurate pass is worth recording too.

## Known volatility points (check these first)

- **Babylon Lite feature parity** — explicitly the project's top stated priority, so `reference/babylonjs-lite/feature-comparison.md` is the file most likely to go stale fastest.
- **OpenPBR** — shipped as alpha in 9.0; parameter mapping in `reference/babylonjs-full/materials.md` may change as it stabilizes.
- **Inspector v2** — new in 9.0, still under active extension-API iteration.
- Anything under `reference/babylonjs-full/whats-new-v9.md` should be folded into the *evergreen* topic files (`core-concepts.md`, `materials.md`, etc.) once a 10.0 exists, and a new `whats-new-v10.md` started — don't let "what's new" files accumulate indefinitely.
