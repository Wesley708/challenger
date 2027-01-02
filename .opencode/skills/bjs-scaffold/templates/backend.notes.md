# `--backend express` — adjustments `bjs-scaffold` makes

Applied only when `--backend express` was chosen (default `none` — see `../SKILL.md` step 4). Covers every root-config change needed on top of the file trees in `./server/` and `./client-services/`. See `../../bjs-reference/reference/project-structure/server-structure.md` for the architecture this implements.

## `package.json`

Add to `dependencies`: `express`.
Add to `devDependencies`: `@types/express`, `tsx`, `concurrently`.
Add scripts (keep exact names — least surprise for anyone who already knows this pattern):

```json
"scripts": {
  "dev": "vite",
  "preserver": "lsof -ti :3099 | xargs kill -9 2>/dev/null || true",
  "server": "tsx watch server/index.ts",
  "dev:full": "concurrently -n client,server -c cyan,yellow \"npm run dev\" \"npm run server\"",
  "build": "tsc && vite build",
  "build:server": "tsc -p tsconfig.server.json",
  "preview": "vite preview"
}
```

`preserver` is a `predev:full`-style guard against a stale process left bound to the server port from a previous crashed/killed run — cheap insurance, not speculative (`npm` runs `pre<script>` automatically before `<script>`, so naming it `preserver` is enough; no explicit wiring needed).

## `vite.config.ts`

Add a `server.proxy` block so client code can call same-origin-relative `/api/*` paths in both dev and production:

```ts
server: {
  port: 3000,
  proxy: {
    '/api': {
      target: 'http://localhost:3099',
      changeOrigin: true,
    },
  },
},
```

## `tsconfig.server.json`

Copy `./tsconfig.server.json` to the project root as-is — no substitution needed.

## `.gitignore`

Append `storage/` — the directory `FileSessionStorage` writes session JSON files into at runtime (only relevant when `--save-system` is also selected; harmless to add unconditionally otherwise since the directory is simply never created).

## `.bjs/config.json`

Set `"backend": "express"` (see `../SKILL.md` step 9).

## `server/` and `src/services/` file trees

Always write (any `--save-system` value): `./server/index.ts`, `./server/Logger.ts`.

Only if `--save-system` is **also** set: `./server/routes/sessions.ts`, `./server/storage/SessionStorage.ts`, `./server/storage/FileSessionStorage.ts`, `./server/storage/FileSessionStorage.test.ts`, `./server/types/SessionTypes.ts`, `./client-services/SessionService.ts` → `src/services/SessionService.ts`, `./client-services/RestSessionService.ts` → `src/services/RestSessionService.ts`, `./client-services/RestSessionService.test.ts` → `src/services/RestSessionService.test.ts` — and wire them in:

- `server/index.ts`: import `createSessionRouter` and `FileSessionStorage`, construct storage against a `storage/` dir resolved next to the server (`join(__dirname, '..', 'storage')`), and add `app.use('/api/sessions', createSessionRouter(storage))` before the production static-serve block.
- Composition root (`app.ts`/`GameApp.ts`): construct `new RestSessionService()`, hold it as `sessionService: SessionService`. If `--save-system` scaffolded a `SaveManager`, call `SaveManager.serialize(state)` before `sessionService.saveSession(...)` and `SaveManager.deserialize(data)` after `sessionService.loadSession(...)` — `SessionService`'s boundary is deliberately a generic `Record<string, unknown>`, not the project's `GameState` shape, so this serialize/deserialize step lives in the composition root, not inside the service.

## Confirm versions

As with the engine/physics dependency block in `./package.json.notes.md`, confirm current published versions of `express`, `@types/express`, `tsx`, and `concurrently` rather than trusting pinned examples verbatim if enough time has passed since this skillkit's last freshness check (`../../bjs-reference/reference/freshness/version-matrix.md`).
