---
name: bjs-lite-port
description: Assists migrating a Babylon.js project (or a single feature within one) from full @babylonjs/core to @babylonjs/lite — checks for hard blockers (unported features, WebGL-fallback requirements), then produces a migration checklist covering the class-to-factory-function API shift, explicit scene registration, and math-type conversion. Use when the user wants to reduce their Babylon.js bundle size drastically, port a project to Babylon Lite, or migrate to the WebGPU-only Lite engine. Triggers on "port to babylon lite", "migrate to babylon.js lite", "reduce babylon.js bundle size", "switch to babylon lite". Takes no arguments to print full usage.
---

# bjs-lite-port

Defaults to producing a migration report, not silent code rewrites — this is an API-shape change (classes → factory functions, implicit → explicit scene registration) on a project that may also be dropping WebGL fallback entirely, which is a hard-to-reverse decision deserving explicit review. Uses `../bjs-reference/reference/babylonjs-lite/porting-guide.md`. Part of `bjs-skillkit`.

## Usage

No flags → print this block and stop:

```
bjs-lite-port — Full Babylon.js → Babylon Lite migration helper

Required:
  --scope project|feature

Optional:
  --feature <name>       required if --scope feature
  --dry-run (default)    produce a migration checklist/report only
  --apply                attempt actual code transformation — still surfaced as reviewable diffs, never silent

Examples:
  bjs-lite-port --scope project --dry-run
  bjs-lite-port --scope feature --feature StarField --apply
```

## Procedure

1. **Hard-blocker check first, always** — before anything else, check the scope (whole project or named feature) against `../bjs-reference/reference/babylonjs-lite/feature-comparison.md`'s "what Lite does not yet have" list (Havok physics, WebXR, `@babylonjs/gui`, node editors as of this skillkit's verification date — re-check current Lite docs, this list moves). If a hard blocker is found, report it and stop — do not proceed to produce a partial migration plan for something that can't currently complete.

2. **WebGL-fallback check** — ask explicitly whether the project needs to support non-WebGPU devices/browsers. If yes, this is a project-level decision to confirm (accept dropping those users, or don't proceed) before any code-level migration planning — Lite has no fallback path by design (`../bjs-reference/reference/babylonjs-lite/overview.md`).

3. **Class → factory function inventory** — find every mesh/light/camera/material construction site in the target scope; for each, note the Lite factory-function equivalent per `../bjs-reference/reference/babylonjs-lite/porting-guide.md`'s table.

4. **Auto-register → explicit `addToScene` audit** — for every construction site found in step 3, confirm a paired `addToScene` call will be needed; this is called out in the porting guide as the most common silent-failure point, so treat it as mandatory in the checklist, not optional.

5. **Math-type conversion** — find `Vector3`/`Color3`/`Matrix` usages at API boundaries that will need conversion to plain objects/arrays.

6. **Opt-in feature audit** — check for usage of mirrored meshes or `StandardMaterial` vertex colors, which are explicit opt-ins in Lite (`enableMirroredMeshes`/`enableStandardVertexColors`) and easy to silently drop during a port.

7. **`--dry-run` (default)**: output the full checklist from steps 3-6 as a report, file-by-file, without editing anything.

8. **`--apply`**: for a `--scope feature` migration specifically (recommended over whole-project `--apply` — migrate a vertical slice first per the porting guide's recommended `core` → `lite-compat` → `lite` path), make the actual code changes but present them as a reviewable diff per file rather than writing silently; confirm before applying to more than one file at a time on a first-ever migration in a project.

## Notes

- `--scope project --apply` on a large codebase in one pass is explicitly discouraged by the porting guide's own recommended path — steer the user toward `--scope feature` first even if they asked for the whole project, and explain why.
