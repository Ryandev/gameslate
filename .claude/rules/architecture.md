---
description: Package layering, where new code goes, and the game-pack boundary
---

# Architecture

Full design: `docs/architecture-v3.md`. This file is the short "where does it go" guide.

## Layers

| Path | What lives there | May depend on |
|---|---|---|
| `packages/sdk` | Pure TS + zod: `GameState` v2, `Condition` + evaluator, `Catalogue`/`GamePack` types, map types. No I/O, no DOM, no Node APIs. | zod, debug |
| `packages/sources` | Ways to obtain state: the OS layer (`src/os/<os>/`: Linux's `/proc` reader, Windows' kernel32 reader, behind `Os`), seqlock sampling, ELF/PE build ids, Unity games by class and field name (`src/mono/`), launch-wrapper protocol, the consoles read inside emulators (`src/platforms/`: N64, PS1, and what they share in `common/`), PNG encoding | sdk |
| `packages/drive` | Developer tooling: driving emulators for verification (`gameslate drive …`: TAS replays, attract demos, peek, press, find, codes). The daemon's CLI dispatches to it; the server never imports it (an ESLint error outside `cli.ts`). Split like `platforms/`: `src/<console>/` per console, `common/` shared, commands in `src/*.ts` | sdk, sources |
| `packages/daemon` | Generic server: WebSocket, static files, registry, local-assets, CLI (no AI relay: chat runs in the browser) | sdk, sources, drive (only `cli.ts`, for the `drive` subcommand; plugins are loaded at runtime from `dist/plugins/`) |
| `packages/web` | React app: shell, panels, generic widgets | sdk only: pack data from `/api/packs/<id>`, computed views from `pack:views` |
| plugin repos | Everything game-specific: decoder, source and offsets, catalogue, AI chips, asset extractors, registry data, fixtures (`../gameslate-n64`, `-idtech1`, `-perfectdark`, `-timesplitters2`, `-shipofharkinian`, `-ps1`, `-ps3`, `-xbox360`) | `@gameslate/sdk` from npm |
| `tools/` | Generic CLIs: deploy, UI checks, release packing | anything |

(`packages/sources` holds ELF/PE parsing, the `/proc` reader, `seqlockSample` and the
`GamePlugin` contract. A plugin repo builds `dist/<id>/`: `live.js` (packs and sources, run in the
daemon's QuickJS sandbox), optionally `assets.js` (extractors, run by sandboxed extraction jobs,
`packages/daemon/src/assets/`), `manifest.json` (with any `downloads` its asset code reads), and `registry/games/<gameId>/`
(the map data the daemon serves at `/registry/games/<gameId>/`). `yarn build` fetches the
releases pinned in `plugins.lock.json` into `dist/plugins/<id>/`, plus any built folders named in
`GAMESLATE_LOCAL_PLUGINS`; the daemon loads them at runtime. The core has no game code.)

## Folders by concern

`sdk`, `daemon` and `web` group their files by folder, one concern each, and each folder's
`README.md` is one line naming where to start reading. Don't group by filename prefix: a new
`catalogue-x.ts` goes in `catalogue/`. Import the leaf module, not a barrel; the sdk's public
entry (`src/index.ts`, the `exports` map) is the one barrel and stays as it is.

| Package | Folder | Concern |
|---|---|---|
| sdk | `catalogue/` | the `Catalogue` schema and its cross-checks |
| sdk | `plugin-package/` | a plugin's `manifest.json` and what it declares (credits, permissions, files, grants, minimum sdk) |
| sdk | `game-support/` | the support table's schema, YAML and icons |
| sdk | `pack/` | the `GamePack` contract and its icon rules |
| sdk | `map/` | pins, levels, cells, categories, notes, actor names |
| sdk | `theme/`, `state/` | a pack's theme and colours; state diffs and limits |
| sdk | `plugin/`, `host/` | the sandbox guest contract (`@gameslate/sdk/plugin`); the Node host: sandboxes, assets, verification |
| daemon | `tray/` | the Windows tray icon: worker thread, menu, window, user32 calls |
| daemon | `pairing/` | pairing codes, the paired-device store, `gameslate pair` |
| daemon | `plugins/` | loading and running installed plugins, their settings and notices |
| daemon | `cli/` | the `gameslate` command (the bundle's entry) and its subcommands |
| daemon | `attach/` | finding the running game and attaching a reader (process, direct, netcmd, launch wrapper) |
| daemon | `game-folders/` | which folders a game's files may be read from, and finding them; `windows-*.ts` is the Windows rule that moves behind `Os` (docs/os.md, follow-up 4) |
| daemon | `problems/` | the problem log, its routes, crash records |
| daemon | `http/` | the request handler, the `Route` type, per-concern routes, the WebSocket session |
| daemon | `network/` | who may connect: access checks, host allowlist, listeners, mDNS |
| daemon | `player/` | the player's saved state, pins and progress |
| daemon | `pack/` | a pack's computed views, mission labels, objectives |
| daemon | `config/` | the daemon's settings, paths and boundary checks |
| daemon | `assets/`, `guides/`, `install/`, `tls/`, `updates/` | asset jobs, guides, plugin install, HTTPS, self-update (folders already) |
| daemon | `testing/` | fakes and a route server the daemon's tests share |
| web | `map/` | the map tab: panel, layers, pins, floors, 3D mesh, wayfinding |
| web | `ai/` | the player's AI: settings (the key's one door), protocols, prices, streaming, replies |
| web | `prompt/` | what the AI is told: the system prompt and its parts |
| web | `spoilers/` | spoiler scope and preferences |
| web | `banners/` | the shell's banners and toast |
| web | `chat/` | the chat turn and the map's one-tap hint |
| web | `notes/` | the player's notes (checklist, actors) and their editor |
| web | `connection/` | pairing, the network the device is on, the version, problem reports |
| web | `settings/` | the device's saved preferences and the app's configuration |
| web | `panels/`, `widgets/`, `hooks/`, `session/`, `guides/`, `nav/`, `demo/` | panels, generic widgets, hooks, the live session, guides, navigation, the demo (folders already) |
| web | `testing/` | the render helpers and fakes the web's tests share |

## The boundary

- **Shared code never branches on a game id.** If the UI or daemon needs to behave differently
  for a game, express the difference as pack data (catalogue, widget config, conditions) or as a
  function the pack exports. ESLint `no-restricted-syntax` flags game-id string literals outside
  tests and tools.
- **Adding a game touches only its plugin repo.** If adding a game forces an edit to `packages/web` or
  `packages/daemon`, the contract is missing something. Extend the sdk contract (with a test)
  rather than special-casing.
- **Status is computed by conditions.** "Done", "collected", "revealed" and "available" all come
  from `evaluate(condition, state)` in the sdk. Don't hand-write per-item status checks in UI code.

## Where new things go

- A new kind of UI block that several games could use → a widget in `packages/web/src/widgets/`
  driven by a catalogue type in the sdk.
- Data for one game (songs, masks, schedules, item names) → its plugin repo's catalogue.
- A new way of reading state (console, mod socket, save file) → `packages/sources/`.
- A new console → its own `packages/sources/src/platforms/<id>/` behind the `Platform` interface;
  it never edits another console's folder, and what two consoles share goes to `platforms/common/`
  first (`docs/platforms.md`, decided 2026-12-11). The daemon loops over `PLATFORMS`; ESLint stops a
  platform importing another's folder and the daemon naming a console.
- Anything that differs per operating system (listing or reading a process, `/proc`, a runtime
  folder, an IPC endpoint) → a member of `Os` (`packages/sources/src/os/os.ts`) and one folder per OS
  (`os/linux/`, `os/windows/`; Linux and Windows only, macOS ruled out 2026-12-18); an OS's folder never edits or imports another's
  (`docs/os.md`, #28). The daemon asks `currentOs()` and never names an OS; ESLint refuses an OS
  folder's import, `/proc` outside `os/linux/`, and `process.platform` or `'win32'` in the daemon
  (but for the files on `OS_NAME_DEBT`, which only shrinks). "Platform" always means a console.
- A new daemon HTTP route → an entry in its module's `Route[]` (`packages/daemon/src/http/routes.ts`),
  listed in `routesFor` (`http/http-routes.ts`); never a branch in the request handler.
- An answer that needs the disk for every game or folder → looked at off the event loop, one look
  shared by all who ask, each path asked once (`plugins/listing-looks.ts`, SETTINGS-851). A cache
  shorter than the page's polling period saves nothing: count the disk calls an answer makes. Why:
  on 2026-12-29 the plugin list's 71,000 calls held the live game for up to 21.8 s.
- A one-off script → `tools/` (TypeScript or `.mjs`; no new Python).
