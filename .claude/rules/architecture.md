---
description: Package layering, where new code goes, and the game-pack boundary
---

# Architecture

Full design: `docs/architecture-v3.md`. This file is the short "where does it go" guide.

## Layers

| Path | What lives there | May depend on |
|---|---|---|
| `packages/sdk` | Pure TS + zod: `GameState` v2, `Condition` + evaluator, `Catalogue`/`GamePack` types, map types. No I/O, no DOM, no Node APIs. | zod, debug |
| `packages/sources` | Ways to obtain state: `/proc` memory reader, seqlock sampling, ELF/PE build ids, launch-wrapper protocol | sdk |
| `packages/daemon` | Generic server: WebSocket, static files, registry, local-assets, LLM proxy, CLI | sdk, sources (plugins are loaded at runtime from `dist/plugins/`) |
| `packages/web` | React app: shell, panels, generic widgets | sdk only: pack data from `/api/packs/<id>`, computed views from `pack:views` |
| `games/<id>` | Everything game-specific: decoder, source config and offsets, catalogue, AI chips, asset tools, fixtures | sdk, sources |
| `tools/` | Generic CLIs: registry build driver, deploy, UI checks | anything |

(`packages/sources` today holds ELF/PE parsing, the `/proc` reader, `seqlockSample` and the
`GamePlugin` contract; `plugin-api.ts` is the Node-free part plugin code may use. Every game's
memory source lives in `games/<id>/source.ts`. A plugin (`games/plugins/<id>/`, one per future
plugin repo) has `live.ts` (packs and sources, bundled as `live.js` and run in the daemon's
QuickJS sandbox, `packages/daemon/src/sandbox.ts`), optionally `assets.ts` (asset extractors,
run by sandboxed extraction jobs in a worker, `packages/daemon/src/assets/`), optionally
`extract.ts` (after-assets steps such as OoT's check notes, still unsandboxed), and `manifest.json`. `yarn build` bundles them into
`dist/plugins/<id>/`; the daemon loads them at runtime and never imports `games/`. The two Zelda
ports share `games/zelda/live.ts`.)

## The boundary

- **Shared code never branches on a game id.** If the UI or daemon needs to behave differently
  for a game, express the difference as pack data (catalogue, widget config, conditions) or as a
  function the pack exports. ESLint `no-restricted-syntax` flags game-id string literals outside
  `games/`, tests and tools.
- **Adding a game adds a folder.** If adding a game forces an edit to `packages/web` or
  `packages/daemon`, the contract is missing something. Extend the sdk contract (with a test)
  rather than special-casing.
- **Status is computed by conditions.** "Done", "collected", "revealed" and "available" all come
  from `evaluate(condition, state)` in the sdk. Don't hand-write per-item status checks in UI code.

## Where new things go

- A new kind of UI block that several games could use → a widget in `packages/web/src/widgets/`
  driven by a catalogue type in the sdk.
- Data for one game (songs, masks, schedules, item names) → `games/<id>/catalogue/`.
- A new way of reading state (console, mod socket, save file) → `packages/sources/`.
- A one-off script → `tools/` (TypeScript or `.mjs`; no new Python).
