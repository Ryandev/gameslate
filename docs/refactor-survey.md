# Core refactor: a survey

Status: proposal for the maintainer, 2026-12-07, approved 2026-12-08. Ranked by value; done items say so.

## Where the core stands

- **Lint is clean.** Every area's cap in `lint-caps.json` is 0 errors and 0 warnings, so the
  limits (complexity 15, 80 lines a function, 400 a file) already hold everywhere. The ratchet has
  nothing left to lower; this survey is about structure, not lint.
- **Size** (source files, tests excluded): web 101 files and 16.0k lines (plus `styles.css`, 3420
  lines); daemon 80 files and 14.1k; sdk 43 files and 7.2k; sources 11 files and 1.6k.
- **Churn, last 14 days** (commits touching the file): `daemon/server.ts` 18, `plugins/control.ts`
  15, `cli.ts` 14, `views.ts` 13, `web/hooks/useAppModel.ts` 11, `plugins/loader.ts` 11,
  `web/App.tsx` 10, `sdk/catalogue.ts` 10. The daemon's server, plugin control and CLI change
  together most often.
- **Largest files** sit just under the 400-line limit: `drive/bizhawk-run.ts` 519 and
  `sdk/catalogue.ts` 508 (both counted without comments and blank lines), `web/reply-actions.ts`
  455, `daemon/llm-proxy.ts` 452, `server.ts` 450, `drive/drive.ts` 449.

## Proposed work

1. **Finish contract 4** (`docs/plugin-architecture.md`, "The path there", step 2, decided
   2026-11-29). *In progress 2026-12-08 on the core's and plugins' `contract4` branches (sdk
   0.4.0); the sequence is in that step.* The deprecated `stats` bag is still read: `sdk/condition.ts:96`
   falls back to `state.stats`, and `web/llm.ts`, `web/widgets/pins.ts` and `web/checkNotes.ts`
   decode Zelda's `chestFlag` / `gsFlag` pin fields from it (also in `sdk/registry.ts` and
   `game-support/game-support.ts`). These become ordinary pin rules (`collectedBy` bit conditions on declared
   flag sets), check notes are keyed by pin id, and `stats` goes. The registry has moved into the
   plugin repos (2026-12-05), which was the precondition. It's the one place the core still knows
   one game's state: the boundary rule's last exception.
2. **The daemon's request routing.** Done 2026-12-08. `server.ts` had already lost its routes to
   `http/http-routes.ts` (`1332a21`), but that was an if/else chain, and `plugins/control.ts`,
   `install/install-routes.ts` and `network/host-names.ts` each matched their own paths behind a
   `handle(): boolean`. Now every route is a `Route` (method, path or prefix, handler;
   `routes.ts`, with `findRoute`, first match wins) and `http/http-routes.ts` `routesFor` lists them
   in one table: `packRoutes` (`http/pack-routes.ts`), `PluginControl.routes` (with the install
   routes), `hostRoutes`, `/healthz`, `llmRoutes` (`llm-routes.ts`) and `fileRoutes`
   (`http/file-routes.ts`: local assets and registry; the web app answers whatever no route takes).
   A module's routes are tested alone through `testing/route-server.ts`; `http-routes.test.ts`
   pins every route's status, caching headers, pairing checks, traversal 404s and methods. A new
   route is an entry in its module, plus its module in `routesFor` if it's a new one. One change:
   `/healthz?…` now answers like `/healthz` (it was matched on the raw URL, so a query made it 404).
3. **The web app's folders.** `packages/web/src` has 91 entries at the top level: map code
   (`Map*`, `map-*`, `mesh-draw`, `floorplan`), chat (`llm*`, `chat-chips`, `reply-actions`,
   `system-prompt`), banners and session state side by side. Folders by feature (`map/`,
   `chat/`, `session/` exists already, `panels/`, `widgets/`) with no behaviour change, moved
   with `git mv` so history follows.
4. **`styles.css`, 3420 lines in one file.** Split it by feature beside the components (or CSS
   modules), which also makes the UI polish work cheaper to
   review.
5. **`sdk/catalogue.ts`** (the largest sdk file, 10 commits in 14 days): the catalogue schema, its
   checks and its helpers in one module. Split the zod schemas from `checkCatalogue` and the
   lookups; plugin authors read this file most.
6. **`drive/` in the daemon.** Done 2026-12-08: emulator driving is its own package,
   `packages/drive` (`@gameslate/drive`, moved with `git mv`; it depends on sdk and sources). The
   daemon's server never imported it: only `cli.ts` did, for the `drive` subcommand, and it still
   does, so `node dist/gameslate.mjs drive …` and the skills' `gameslate drive …` are unchanged.
   It stays in the one bundle because the published sdk's `gameslate-plugin verify` runs a spec's
   steps as `<spec.gameslate> drive …`, `spec.gameslate` being that same `dist/gameslate.mjs`
   (`sdk/src/host/verify.ts`, `sdk/build/verify-effects.mjs`); a dev-only entry would need an sdk
   release and every plugin's `verify.json` changed. Nothing on the PC uses it (`drive peek` there
   can't attach: ptrace scope admits only the launch wrapper), so the bundle still carries about
   177 KB of drive code (of 988 KB). The PNG encoder both used moved to
   `packages/sources/src/png.ts`, and drive's test helpers (`testing/snapshots.ts`, `zip.ts`) to
   `packages/drive/src/testing/`.
7. **Enemies partly tracked** (contract, from the 2026-12-07 review of Castlevania: Legacy of
   Darkness's enemy dots). A pack shows only the enemy types it has checked against the screen
   (eight in LoD, 26 in Bomberman Hero); the others are left out, so a room with only unchecked
   enemies looks clear. The sdk can say enemies are shown as dots or not at all
   (`types.ts:71`, `game-support.ts:65`), not "some types". A `partial` support level with the
   untracked types named would let the map say so (`fail-loud.md`: unknown is not false).
8. **Objects on the map aren't people** (contract, from the 2026-12-08 review of Mario Tennis's
   court map). The sdk's actors are `enemies` and `npcs` only (`types.ts:42-54`), so a pack showing
   a ball, a puck or a kart item sends it as an NPC, and the web offers it to the AI as a character
   (`reply-actions.ts:114-127`, `addNpcTargets`). An optional `kind: 'object'` on the actor schemas,
   skipped by the reply-target builder, would say what it is. An sdk release first; plugins using
   it then require that sdk.
9. **"No map panel" is spelled `puzzle_panel`** (contract, from the 2026-12-08 review of Pokémon
   Stadium). The sdk's map statuses are `done | partial | puzzle_panel | open`
   (`game-support.ts:43`), and the plugin test requires every `panels: { map: false }` pack to be
   `puzzle_panel`, so the support matrix would call a battle game a puzzle. A `no_map_panel`
   status (or a rename), with the support-table label and the puzzle packs moved onto it, would
   say what it means. An sdk release first, as for item 8.

## Suggested order

Contract 4 first: it's a correctness and boundary item with a recorded decision. Then the web
folders and `styles.css` together, ahead of the UI polish. The daemon's routes next. Each step
lands alone, through check and `ui:demo`, with no change in behaviour except contract 4's.

## Open questions for the maintainer

- Is this the refactor you had in mind, or something else (performance, the plugin sandbox, the
  build)? `docs/` records no refactor plan beyond contract 4 and splitting `MapPanel` (done: it is
  136 lines now).
- Contract 4 bumps the plugin contract: plugin releases (gameslate-shipofharkinian first) go out
  with it. OK to do that?
