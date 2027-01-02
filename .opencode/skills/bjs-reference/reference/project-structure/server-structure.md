# Companion Backend Structure — `--backend express`

Optional, orthogonal to `--type`/`--engine`/`--profile`/`--save-system`: any `--type app` or `game` project can add a companion Node.js/Express server — via `bjs-scaffold --backend express` from the start, or `bjs-feature --kind backend` retrofitted onto an existing project. Default is `none` (no server, client-only, exactly what `app-structure.md`/`game-structure.md` already describe).

**Scope**: single-player REST persistence/proxying — server-side session/save storage, hiding an API key or secret, calling a third-party API server-side so credentials never reach the client bundle. **Out of scope**, regardless of `--backend`: multiplayer/networking (live state sync, matchmaking, WebSocket rooms).

## Layout

```
<project>/
├── server/
│   ├── index.ts              # Express app: JSON body parser, dev CORS header, route registration, prod static-serve
│   ├── Logger.ts              # ServerLogger — see ../swe-principles/logging.md's "Server-side variant"
│   ├── routes/                 # one file per resource (e.g. sessions.ts) — only present once a resource needs one
│   ├── storage/                 # one <Name>Storage.ts interface + File<Name>Storage.ts impl per resource
│   └── types/                   # request/response/entity shapes for server routes
├── src/
│   └── services/                 # client-side counterpart: <Name>Service.ts interface + Rest<Name>Service.ts impl
├── tsconfig.server.json          # separate NodeNext/ES2022 tsconfig — see below
├── storage/                       # runtime: server writes JSON files here — git-ignored, created on first save
└── .bjs/config.json               # backend: "none" | "express"
```

## Dependency rules (write these into `ARCHITECTURE.md` §2 alongside the client-side rules)

- `server/` **must never be imported by anything under `src/`** — it's a separate Node process, not part of the client bundle. The only connection between the two trees is the HTTP boundary: `fetch` calls in `src/services/*` against `/api/*`, proxied to the server in dev (see below) and same-origin in production.
- `src/services/*Service.ts` interfaces define their own request/response shapes locally rather than importing from `server/types/*` — a small, deliberate duplication, not an oversight. Client and server have separate `tsconfig.json`/`tsconfig.server.json` roots (see below), so a cross-tree type import either fails to resolve or silently pulls the server's `include` scope into the client's type-check. Don't "simplify" this by importing across the boundary.
- `server/routes/*` → may depend on `server/storage/*`, `server/types/*`, `server/Logger.ts`. Must not import Babylon.js or anything under `src/`.
- `server/storage/*` → pure Node (`fs/promises`, `path`); no Express types leak in here — keeps storage swappable and testable without spinning up the HTTP layer.

## Why a separate `tsconfig.server.json`

The client tsconfig targets the browser (`moduleResolution: "bundler"`, matching Vite — see `../swe-principles/typescript-conventions.md`); the server runs on Node (`module`/`moduleResolution: "NodeNext"`), with its own `outDir` (`dist/server`) and its own `include: ["server/**/*"]`. `tsc` (client, via the `build` script) and `tsc -p tsconfig.server.json` (server, via `build:server`) then type-check and emit independently. Don't force one shared tsconfig across both runtimes — their module systems and target environments are genuinely different.

## Dev vs. production

- **Dev**: `npm run dev:full` (via `concurrently`) runs Vite (client, default port 3000) and `tsx watch server/index.ts` (server, default port 3099) side by side. `vite.config.ts`'s `server.proxy['/api']` forwards API calls from the client dev server to the Express one, so client code always calls same-origin-relative `/api/*` paths and never hardcodes a server port. `npm run dev` alone still works for client-only work that doesn't touch the backend.
- **Production**: `build` (client → `dist/`) and `build:server` (server → `dist/server/`) are separate scripts, but the Express server serves `dist/` statically and falls back to `index.html` for client-side routing — one deployable process, not two.

## Storage backend

File-backed only, for now — one JSON file per entity, named by a server-issued UUID (see `../gamedev/save-load-systems.md`). A DB-backed store is a valid future evolution behind the same storage interface (swap the `<Name>Storage` implementation, no call-site changes) but isn't scaffolded by this skillkit yet — don't reach for one speculatively.

## Path traversal

Any storage implementation keyed by a client-supplied id must validate that id (UUID format is enough) before it touches the filesystem — construct the id server-side (`crypto.randomUUID()`) rather than trusting a client-supplied one for the *initial* create, and reject anything that doesn't match the expected format on every subsequent load/save/delete. This applies to every resource added via `bjs-feature --kind backend`, not just the save-system's sessions.
