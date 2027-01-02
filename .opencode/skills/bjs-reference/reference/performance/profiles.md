# Performance Profiles — `quality` / `performance` / `balanced`

The concrete meaning of `--profile`, used by `bjs-scaffold` (to seed initial config values) and `bjs-performance-audit` (as the review baseline). Values are starting points to tune from, not hard limits.

| Setting | `quality` | `balanced` (default) | `performance` |
|---|---|---|---|
| Target FPS | 60, no compromise | 60 | 30–60, stable over peak (see note below) |
| Shadow map resolution | 2048 | 1024 | 512 or shadows disabled |
| Shadow technique | Blurred exponential / cascaded | Standard exponential | Disabled or baked |
| Post-processing | Full pipeline (bloom, SSAO, tonemapping) | Bloom + tonemapping only | Minimal/none |
| Material default | `PBRMaterial` | `PBRMaterial` for hero objects, `StandardMaterial` elsewhere | `StandardMaterial` unless a specific object needs PBR |
| Texture max size | 2048–4096 | 1024–2048 | 512–1024, KTX2/Basis compressed |
| `ScenePerformancePriority` | `BackwardCompatible` (no auto-optimization) | `Intermediate` | `Aggressive` |
| Instancing threshold | Clones acceptable below ~50 | Thin instances above ~50 | Thin instances above ~20 |
| Dynamic resolution scaling | Off | On, mild | On, aggressive |
| Snapshot Rendering (static scenes) | Optional | Recommended where applicable | Strongly recommended where applicable |
| Clustered Lighting (v9+, many lights) | Optional (few lights, high fidelity per light) | Recommended above ~8 dynamic lights | Recommended above ~4 dynamic lights |

## "Stable over peak" (performance profile FPS target)

For `--profile performance`, especially on mobile, a **stable** 30fps beats an unstable 45–60fps that dips under load — frame-time consistency matters more to perceived smoothness than peak numbers. `bjs-performance-audit --profile performance` should flag frame-time *variance*, not just average FPS.

## Where these values actually land

`bjs-scaffold` writes the resolved values into the project's `public/config/render-config.json` (or equivalent — see `../project-structure/app-structure.md`), not into code — keeping them config-driven means `bjs-performance-audit` can re-read and re-tune them without a code change, and a project can shift profile later without a rewrite.

## Combining with `--target` (mobile/desktop)

`--profile` and `bjs-mobile-check --target` are independent axes — a desktop `quality` project and a mobile `quality` project both want full fidelity but the mobile one still needs `bjs-mobile-check`'s device-capability detection and touch-input work regardless of profile. Don't conflate "high quality" with "desktop-only" or "performance" with "mobile-only" — both engine-perf profile and platform-targeting checklist apply independently, and a project can validly be `quality` + mobile, or `performance` + desktop (e.g. a competitive game needing high, stable frame rates even on desktop).
