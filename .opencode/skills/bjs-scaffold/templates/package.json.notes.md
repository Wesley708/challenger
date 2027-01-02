# `package.json.template` — adjustments `bjs-scaffold` makes

This template's `dependencies` block is the **`--engine full`, `--physics none`** baseline. `bjs-scaffold` adjusts it per flags before writing:

- `--engine lite`: replace the entire `dependencies` block with just `"@babylonjs/lite": "<latest>"`. Drop `@babylonjs/loaders` and `@babylonjs/gui` — Lite ships as a single package (see `../../bjs-reference/reference/babylonjs-lite/getting-started.md`).
- `--physics havok` (full engine only): add `"@babylonjs/havok": "^<latest>"`.
- `--no-testing`: remove `vitest`, `@vitest/coverage-v8`, `@vitest/ui`, `jsdom` from `devDependencies` and the `test*` scripts.
- `--engine full` and not `--no-debug-tools` (on by default — see `../SKILL.md` step 9): add `"@babylonjs/inspector": "^<latest>"` to `devDependencies` — see `../../bjs-reference/reference/babylonjs-full/debug-tooling.md`. `--engine lite` needs nothing extra for its FPS-overlay-only half.
- `--backend express` (any `--type`, default `none` — see `../SKILL.md` step 4): see `./backend.notes.md` for the full dependency/script/config changes this makes. Don't add this speculatively — only when `--backend` is actually `express`.
- Always confirm actual latest published versions rather than trusting the pinned versions above verbatim if enough time has passed since this skillkit's last freshness check (`../../bjs-reference/reference/freshness/version-matrix.md`).
