# A plugin's games, each in a file of its own (#1249, #1083)

Built in part: a criterion in italics with "(not built)" after its id is design only, as
[README.md](README.md) asks; building it makes it bold, with its test, in the same pull request. Ids
are `GAMECODE-01` onward (take the next with `yarn spec:next-id GAMECODE`). The first bold one also
puts `GAMECODE` into `SPEC_PREFIXES`.

**Decided (the lead, 2026-12-31),** after the security lens read the design ("build with these
changes": one high, three medium and three low findings, all below).

## Why

Every game of a plugin is one `live.js`. Mabel runs the whole file as it starts, asks it to describe
every game, and checks and keeps all of it. The PlayStation plugin has fifteen games and about
twenty more are wanted.

Measured on 2026-12-31 with those fifteen games, and with copies of them. Median milliseconds, the
gaming PC / a quiet laptop:

| | 15 games, 2.2 M letters | 30, 4.4 M | 45, 6.6 M | 60, 8.8 M | limit |
|---|---|---|---|---|---|
| Run the file | 265 / 454 | 521 / 899 | 854 / 1328 | 1188 / 1818 | 3000 |
| `describe` | 42 / 66 | 85 / 128 | 128 / 193 | 170 / 248 | 3000 (250 in 2.5.0) |
| The core checks the answer | 151 / 256 | 298 / 468 | 445 / 698 | 603 / 914 | none: Mabel answers nobody meanwhile |
| Sandbox memory needed | 10 MB | 17 MB | 25 MB | 32.4 MB | 32 MB |

- **Past 3 s (of Mabel's own work since PLUGINLOAD-34) the plugin is refused with every game.** Fifteen games still loaded on a machine 11 times
  slower than the gaming PC, and were refused at 14; thirty loaded at 4 times and never at 8.
- **At about 8.5 M letters it is refused on any machine:** the text no longer fits the sandbox and
  comes back empty.
- **Describing one game at a time from the same file would not help:** running the file is the larger
  part, and would go on growing.

A trial of the design below, checks included: a start with 60 games took 15 / 34 ms, and opening one
game 53 to 128 ms on the gaming PC and up to 352 on the laptop. One game needs 2.5 to 4.5 MB.

## Who needs what

| Who | Needs |
|---|---|
| The plugin list, permissions, titles, whether a game has a pack, the last session's check | the manifest |
| Finding the running game, wrong-version notices, the disc search | each source's facts: builds, program names, what a wrapper may leave out (5 thousand letters for 15 games) |
| Building maps | that game's pin categories |
| `/api/packs/<id>`, live views, objectives | the whole pack of one game |
| The install check, `mabel-plugin validate`, the support table, a plugin's own tests | every pack, one after another |

## Words

- **One-file plugin:** a manifest with `code`, as today.
- **Plugin by game:** a manifest whose every game has `live`, and no `code`.
- **Facts:** what the manifest says of a game's sources, so that the core can find the running game
  without running the plugin's code.
- **To open a game:** read its file, check it, run it in a sandbox and check what it describes.

## The manifest

- **GAMECODE-01** A manifest has either `code`, or a `live` for every one of its games: never
  both, never neither, never `live` for some. `live` is `{ file, sha256, sources, pinCategories }`,
  strict, and written by `mabel-plugin build`, never by hand. Held by: a table over the manifest's
  schema, one row for each mix, each refused with a reason that names the game
  (`manifest-live.test.ts`), and `live-file-games.test.ts` (a game with a `live` runs it). The key is
  accepted from sdk 0.63.0, and the loader opens such a plugin's games on demand (`by-game-load.test.ts`).
- **GAMECODE-02** Wherever reviewed or pinned code is checked for a game, what is checked is
  the file that runs for that game, found by one function that takes the manifest and the game
  (`liveFileFor`: a game's own `live` file, else the plugin's `code`). The
  Windows list of PC games (WINGAME-02, WINGAME-03) is one such place: it compares `liveCodeSha256` with
  that function's answer, so a manifest with an old reviewed `code` beside new `live` files could not
  pass on a file nobody runs. Held by: `windows-programs.test.ts` ("GAMECODE-02: a game whose file
  differs from the reviewed one is reported"), `live-file.test.ts` (the function), and
  `tests/live-file-scan.test.ts`, a scan that fails on `manifest.code` read anywhere but in that
  function (and `host/inspect.ts`, which loads the plugin's one file for no one game).
- **GAMECODE-03** `live.file` keeps the manifest's plain file name rule, and two games never
  name one file, letter case ignored, nor the asset code's or a WebAssembly module's. Held by: rows in
  `manifest-live.test.ts` (`A.js` beside `a.js`, `../a.js`, `assets.js`, a `.wasm`).
- **GAMECODE-04** A manifest with `live` and no `minSdk`, or one older than the sdk that first
  opens such files, is refused by the core (the build's side waits for step 7). A core from before says "This plugin needs
  a newer Mabel" (SETTINGS-66, SETTINGS-147) and keeps the version it has. Held by: `manifest-live.test.ts`
  (the schema, and `minSdkProblemOfRaw` asked as the sdk before about a built plugin by game) and
  `live-files-sdk.test.ts` (`LIVE_FILES_SDK` is the version the change ships in).
- _GAMECODE-05 (not built: the most are in the schema, `SourceFactsSchema` and `PluginFactsSchema`, held
  by `packages/sdk/src/host/source-facts.test.ts`; the test that every pinned manifest passes waits for
  the manifest's facts) The facts are plugin text and have a most, in the schema: 100 games a plugin;
  for a game 20 sources; for a source 20 `unsupportedExecutables` and 50 `executableHints`; a program
  name of 100 characters and a reason of 300. Checked on 2026-12-31 against the 14 pinned plugins
  (`tests/pinned-plugin-facts.test.ts` loads each built one and prints the most found): 28 games a plugin
  (n64), 2 sources a game, 2 refusals a source (idtech1), 5 hints a source (perfect-dark), a program name
  of 18 characters, a reason of 118 (idtech1); none is near its most. Held by: a row at each most and one
  past it, and that test, which fails when a pinned plugin is refused or passes a most (it skips, saying
  so, when `yarn build` hasn't fetched the plugins)._
- **GAMECODE-06** A plugin's `unsupportedExecutables` entry is ignored for a program another
  loaded plugin reads: one of its sources names the program in `executableHints` and that same source
  has at least one build in `supportedBuildIds`. A source with builds can truly say "this build isn't one
  I know", which is better than another plugin's "unsupported"; a source with none can never read the
  program, so it has nothing to protect, and its refusal stands. For the same reason a source with no
  builds is not credited with the program in "buildId not in verified offset table" (ELF and PE). A
  plugin's own refusal of a program it also names stands. This holds for one-file plugins too. The
  readers of a running game take a source's facts from one type (`SourceFacts`), which needs no sandbox
  and is filled from `describe` for now; every source carries the id of its plugin (`PinnedSource.pluginId`
  is required, so a load path without one doesn't compile). **Accepted weakness** (the lead, 2026-12-31): a
  plugin can make up a build to hide another plugin's reason; the player then gets the plainer sentence,
  and nothing is read or sent. Held by: `source-facts-readers.test.ts` ("GAMECODE-06: …"): a program named
  with a build (the refusal is ignored) and without one (the refusal stands), both in both orders,
  through `knownUnsupported` and `matchElfProgram`; the same plugin naming and refusing a program;
  and the ELF and PE fallbacks of a plugin with no builds.

## At start

- **GAMECODE-07** Starting Mabel, and reloading its plugins, runs no live code of a plugin by
  game. The core checks the manifest, checks the facts' builds against the builds the game lists
  (SETTINGS-47), and hashes each file. Held by: a plugin with one game whose file throws as it is run:
  it loads, its other games open, and the sandboxes made at the start are counted, and none was. The
  games listed are the same with one game and with sixty (`by-game.test.ts`, `inspectPlugin`;
  `by-game-load.test.ts`, `loadPlugins`).
- _GAMECODE-08 (not built) A one-file plugin loads, is refused and runs just as it did. Held by: today's
  loader, sandbox and problem tests, unchanged (`packages/sdk/src/host/live-sandbox.test.ts`,
  `sandbox-bounds.test.ts`, `problem-records.test.ts`, `restart-budget.test.ts`,
  `read-budget.test.ts`, and `packages/daemon/src/plugins/*.test.ts`)._

## Opening a game

- _GAMECODE-09 (not built: only the call is built, `PackSource` in `packages/daemon/src/pack/pack-source.ts`,
  which `PackCatalog` asks and `packSourceOf` hands out for the loaded plugins; whether a game has a pack and
  which plugin gives it ask nothing, held by the test "whether a game has a pack, and which plugin gives it, open
  nothing" in `pack-source.test.ts`, and a reload keeps a running game's plugin, held by "a reload keeps the plugin
  a game runs on" in `loader.test.ts`. The open is built (step 6): a game is opened by its pack being asked for, or by a reader that found it, and the load runs none (GAMECODE-07); what is left is the test that names every caller and counts opens for the disc search and the map jobs) A game is opened when it is found running, or when its pack is asked for, and
  at no other time. The core decides when; the plugin can't. Held by: a test that names each caller that
  opens and counts the opens while the plugin list, permissions, disc search and map jobs are asked._
- **GAMECODE-10** The bytes that are hashed at the open are the bytes that run: a file changed
  since the start is refused, and never read a second time. Held by: a file replaced between the start and
  the open, and one replaced during the open's read (`open-game.test.ts`, `openGame`).
- **GAMECODE-11** What an opened file describes must be that plugin, that one game, and sources
  equal in every fact to the manifest's, pin categories included. Otherwise that game is refused, with
  the reason in the log, and the plugin's other games go on. Held by: a table with each fact changed in
  turn, another game's pack, two packs, and none (`open-game.test.ts`). The log line and the other games
  going on are the caller's, in the next change.
- **GAMECODE-12** A game's file is opened, and every fact compared, before the core opens the
  game's memory for that plugin (`openMemory`), in every reader: the launch wrapper, the direct attach,
  the emulator and program readers on Windows, and RetroArch's network commands; the gate is asked again
  after the open. The core's own look at an emulator, to learn which game it runs, comes before and hands
  the plugin nothing. Held by: `open-first.test.ts`: the helper every reader calls records the calls in
  order, with a file that facts refuse (no memory is opened, the reason said once) and a switch turned off
  during the open; and a check that each reader's call comes before its opening of memory. The readers'
  own scans are not driven by a test of their own: they need a running game (see the pull request).
- **GAMECODE-13** A plugin updated while a launch wrapper runs is a reload, not a failure. The
  wrapper holds the manifest it started with; when a file no longer matches and the plugin's folder holds
  another version, the wrapper reads the folder again and goes on with it (at its next tick). No problem is
  recorded and no restart is spent. With the same manifest and other bytes, GAMECODE-10 refuses it. Held by:
  both cases, with real plugin folders swapped under a held load (`by-game-load.test.ts`, `reloadPlugin`
  and the wrapper's `openedOrReloaded`); a whole wrapper process is not started by a test.
- **GAMECODE-25** Any error from running or describing a game's file (no `__gs`, a `describe` that returns
  no text, bad JSON, a description that fails the schema, a throw as it loads) is that game's refusal:
  `open` answers it, never throws it out of a reader's tick or a page's request. Its cause is logged on
  the PC and is in no answer, no page and no report. Held by: the four files, and one that throws, through
  `OpenGames` (`open-games-refusals.test.ts`), through `PackCatalog.viewsMessage` (`by-game-load.test.ts`)
  and through `WrappedGame.tick` (`launch-wrapper-refused.test.ts`).
- **GAMECODE-26** A game that failed to open is remembered by game and file hash, and not run again
  for 30 seconds (`OPEN_RETRY_MS`), whoever asks: a reader looks at every tick. A launch wrapper says the
  refusal once, as `bridge:unsupported`, and takes it back when the game opens. Held by: ten asks, one run, and
  a second after the wait on an injected clock (`open-games-refusals.test.ts`); a wrapper's ten ticks with each
  bad file send one notice and open no memory (`launch-wrapper-refused.test.ts`).
- _GAMECODE-29 (not built) The daemon's own readers (the direct attach, RetroArch's network commands and the
  emulator and program readers) say a refusal on screen once, as the wrapper does. Today they log it once, and
  the 30 second wait of GAMECODE-26 stops them running the file at every look._
- **GAMECODE-27** A refusal that may pass is a kind of its own (`passing`), kept by neither the plugin's
  pack answers nor the catalogue: two games of the plugin being read, and an open that ran over its time (or
  met a plugin switched off). The same game asked for again, after both games stopped, opens. (The open that ran over its
  time is still left alone for the 30 seconds of GAMECODE-26.) Held by: a third game asked for through a
  `PackCatalog` while two are held, then again after both are let go (`by-game-load.test.ts`), and the marks
  on each kind of refusal (`open-games-refusals.test.ts`).
- **GAMECODE-28** A wrapper that takes an updated plugin makes the checks a load makes and reports as a
  load does: a game another plugin provides, or a folder no plugin may read, refuses the update; a failure of
  the new version's code reaches the problem log as before. An update that won't load is tried and said once,
  until the folder holds another manifest. Held by: `by-game-load.test.ts`, the four cases (`reloadPlugin`, and
  `wrapperReload` with the first load's `onProblem`).

## Asking for a pack

- _GAMECODE-14 (not built: only the asking is built, a game asked of its source once while a catalogue lives, held
  by "forty games asked for in turn, three times over, are forty asks" in `pack-source.test.ts`; an ask opens the game once and keeps the answer, held by "forty games asked for in turn, three times over, are forty opens" in `by-game-load.test.ts`; the keeping
  compressed waits) A game's checked pack is kept, compressed, until the plugin is reloaded: at
  most one open a game for each load to answer requests, whoever asks and in whatever order. A game
  that starts is opened to be read, and that open fills the kept pack too. A page can have the PC asked
  by a picture's address, from any website open on the PC, since a GET from the PC itself has no
  own-page check. Held by: forty games asked for in turn, three times over and at the same moment: forty
  opens._
- _GAMECODE-15 (not built: a pack request of today touches no sandbox, held by "asking for packs closes no
  sandbox" in `loader.test.ts`; the broken packs asked for while a fourth game is read need a second open game,
  step 6) A request for a pack never spends a restart, and never closes the sandbox of a
  game being read. Held by: three games with broken packs asked for while a fourth is read: its session
  goes on, and it may still restart as often as before._
- _GAMECODE-16 (not built: built for a game, in `PackCatalog` and `/api/packs/<id>`: an unreadable answer is
  remembered and logged once, and the page gets a 503 naming no reason, held by the tests under "a game whose pack could not be read says so, once" in
  `pack-source.test.ts`; a plugin by game's failed open is remembered for the load, held by "a game that failed is remembered" in `by-game-load.test.ts`; the file hash, the 30 seconds and the page's own words wait) A failed open is remembered by game and file hash, for as long as the plugin is
  loaded, and is answered from memory. One that failed by time alone is tried once more, 30 seconds
  later or after. The page says the game's pack couldn't be read, and never waits without a word. Held by: each
  kind of failure asked for ten times, on an injected clock, and the page's test with each answer._
- _GAMECODE-17 (not built: `last-session.test.ts` "is sent, with its views, when the build that saved it is loaded"
  holds the opposite today, so building this changes that test's decision; left for the lead) With no game running, Mabel runs no views for the last game: the page shows
  none of it (SHELL-23). Its pack may still be asked for, once (GAMECODE-14). Held by: a welcome with a
  saved session and no running game, which opens nothing._

## Budgets

- **GAMECODE-18** The restart budget (REPORTS-55), the memory read budget, the remembered
  failures and whether the plugin is switched off (why, and since when) belong to the plugin and
  live outside its sandboxes (`PluginLimits`, handed to each sandbox): closing a game and opening it
  again, or opening another, renews none of them except that a restart renews the reads. A sandbox
  opened during a wait opens no session and answers `switchedOff` with the time left; one opened
  after it spends a restart. A breach in one sandbox switches the plugin off, so its other open
  sandbox answers `switchedOff` too and its sessions stop reading: the limits are the plugin's, and
  one runaway plugin is one fault. A restart (by whichever sandbox) ends the switch-off for all. A
  session left on a runtime a restart replaced says it is over (`retryInMs: 0`, so its game is
  reopened at once) and records no problem: it has no fault of its own.
  Held by: `packages/sdk/src/host/plugin-limits.test.ts`, the read budget, the restart budget and
  the remembered failure each run with the sandbox closed and another opened between two calls; the
  reads shared by two sandboxes open at once; a sandbox opened at the same clock after a breach
  starts no session, and one opened past the wait starts one and spends a restart; a breach in one
  of two open sandboxes switches the other off; the old session of a healthy sandbox whose runtime
  another's breach had it replace answers `switchedOff`, and polls and closes with no problem record.
  The daemon's opener holds it too, through the games' files (`engine-opener-by-game.test.ts`: "a breach in one game switches the whole plugin off, the other game too").
- **GAMECODE-19** A plugin's open games together get what one plugin gets today: at most two
  open, 16 MB of memory each (32 MB in all). The one used longest ago is closed for a third, never one
  being read; with two being read, a third isn't opened, and the log says why. Held by: the third open in
  each case, and a guest that fills its memory at 16 MB (`by-game.test.ts`, `OpenGames`), and through the daemon's opener
  (`engine-opener-by-game.test.ts`: two working games read at once, a third closing the one used longest ago, a third
  refused while two are read, with the log line).
- _GAMECODE-20 (not built: only the cap's place is built, in `PluginLimits`, held by the test
  "the WebAssembly cap: a sandbox caps its WebAssembly memory at what the plugin limits say" in
  `packages/sdk/src/host/plugin-limits.test.ts`; the cap is still each module's own, and a sum over
  two sandboxes would change what one sandbox with several modules gets today) The memory of
  WebAssembly modules is capped for the plugin, not for each sandbox: two open games together get no
  more than one plugin gets today. Held by: two games whose modules together pass the cap, each under
  it alone._
- **GAMECODE-21** A problem record names the game by its manifest id, in the field it has already,
  and a line of the code by game and line number, never by the plugin's file name. Held by: a fault in the second of two
  games, and a report whose text holds no `live.file` (`by-game.test.ts`).

## Installing and checking

- _GAMECODE-22 (not built: the loop is built and wired into the installer, for the manifest's games of
  today, each answered from the plugin's one file, which is loaded once. Built in
  `packages/sdk/src/host/game-check.ts` and `packages/daemon/src/plugins/install-check.ts`, held by the
  tests "the install check, game by game" in `packages/sdk/src/host/game-check.test.ts`,
  `packages/daemon/src/plugins/loader.test.ts` and `packages/daemon/src/install/install-settle.test.ts`.
  A game with a file of its own is opened in turn too, held by "stops at the second game that is broken" in `by-game-load.test.ts`. Left: the lead's decision on the 60 seconds)_
  The install check opens every game, one at a time, and stops at the first it
  refuses, saying which. One time limit holds for the whole check (proposed: 60 seconds), not one for
  each game, and Mabel answers its pages between two games. Held by: on an injected clock, 100 games that
  each take the whole load budget: refused at the limit, with a page's request answered meanwhile; and
  a second game that is broken, after which no third is opened.
- _GAMECODE-23 (not built: the build makes the files and facts, GAMECODE-30 to 36, in
  `packages/sdk/src/host/by-game-build.test.ts`; what is left is that `mabel-plugin validate`, the support table and
  `yarn ui:demo` read every game as they do now, the comparison of one plugin built both ways, and the template's own tests)
  `mabel-plugin build` makes the files and facts from the plugin's games, by
  running them, and `mabel-plugin validate`, the support table and `yarn ui:demo` read every game as they
  do now. A built plugin by game describes, game for game, the same packs as the same games in one file. Held by: one
  plugin built both ways and compared, and the template's own tests._
- **GAMECODE-30** A plugin says it is by game with a `live/` folder beside its manifest, holding
  `<gameId>.ts` for each game the manifest lists (each a default export like `live.ts`'s, with that one
  game's pack and sources), and no `live.ts`. The build writes `live-<gameId>.js` for each and leaves
  `code` out of the built manifest. A folder with both `live.ts` and `live/`, or a `live/` that lacks a listed
  game's file or holds one for a game the manifest doesn't list, fails the build, naming the games, and so
  does a plugin manifest with no `minSdk`, or one older than the sdk that opens the files (GAMECODE-04). (Chosen by
  the build, since this spec named no entry: a folder of files is the smallest thing the template holds, and
  the game's id is its file's name, so the two can't disagree.) Held by: `by-game-build.test.ts`.
- **GAMECODE-31** A game's file bundles only what that game imports, and is complete by itself: code two
  games share is in each of their files, and no file loads another (every game runs in a sandbox of its
  own). Held by: a string in one game's own code appears in its file alone, and a module both import is in
  both (`by-game-build.test.ts`).
- **GAMECODE-32** A game's file holds the small guest, not zod. Held by: a made-up game's file is under
  40,000 bytes and names no zod (`by-game-build.test.ts`).
- **GAMECODE-33** A plugin with no `live/` folder builds as it did: the same `live.js` and a manifest with
  `code`, no `live` on a game, and nothing else written for the games. Held by: `by-game-build.test.ts`
  (the files, the manifest, and the `live.js` of the old build code, checked once by hand in the pull request).
- **GAMECODE-34** Each game's `live` is written from its file run in a sandbox as the core opens it: the file
  name, its sha256, and the sources and pin categories it describes. A file that describes another plugin,
  another game or more than one pack fails the build, naming the game. Held by: each hash is that of the file's
  bytes, the facts are those the file describes (two sources and two pin categories in one game, none in the
  other), and a file that describes another game fails (`by-game-build.test.ts`).
- **GAMECODE-35** Building an unchanged plugin again writes the same files and the same manifest. Held by:
  two builds compared byte for byte (`by-game-build.test.ts`).
- **GAMECODE-36** What the build writes loads: the manifest passes the schema, and the real `openGame` opens one
  game from it, describing that game's pack and no other. Held by: `by-game-build.test.ts` (the real
  `PluginSandbox`, through `openGame`).
- _GAMECODE-24 (not built) A plugin's work and letters at a load are limited for one game, not for the sum
  of its games. Held by: the plugin template's load test, which fails on one game past the limit and not
  on many below it._

## What crosses the boundary

Nothing new leaves the PC. As [security-design.md](../../.claude/rules/security-design.md) asks:

| Field | Who controls it | Who receives it |
|---|---|---|
| `live.file`, `live.sha256` | the plugin (a plain name; the core hashes the bytes) | the core; never a page or a report |
| the facts | the plugin, held to the agreed builds | the core's search for the running game |
| an `unsupportedExecutables` reason | the plugin, cleaned and cut by the core (SHELL-43) | the player's paired screens, as today |
| a problem's game and line | the core (the id is the manifest's) | the PC's problem log, and a report the player sends |

A plugin still chooses when its code fails. It learns that its game was opened, as it learns today that it
was started, and it has nowhere to send that.

## Build order

Each step lands alone and leaves `main` fit to ship. The key `live` is refused until step 6, so no
plugin can use half of this.

1. **One function for the file that runs a game** (GAMECODE-02), with `code` its only answer. The PC
   games' list asks it. Nothing changes for a player.
2. **Budgets, failures and the WebAssembly cap out of the sandbox** (GAMECODE-18, 20), into an object of
   the plugin's that a sandbox is handed. One-file plugins behave as before (GAMECODE-08).
3. **Packs by asking** (GAMECODE-09, 14 to 17): `LoadedPlugins` and `PackCatalog` hand out a pack through
   one call, which for a one-file plugin answers at once from what it loaded. This is the largest step,
   and where a mistake would stop live reading: a reload must go on keeping a running game's plugin.
4. **Facts apart from code** (GAMECODE-05, 06): the readers take a source's facts from one type that
   needs no sandbox, filled from `describe` for now.
5. **The install check's limits** (GAMECODE-22), for the plugins of today.
6. **The manifest's `live`, and opening on demand** (GAMECODE-01, 03, 04, 07, 10 to 13, 19, 21), in one
   sdk version with the core that acts on it. Reviewed with every lens.
7. **The build and the checks** (GAMECODE-23, 24), with the template.
8. **PlayStation moves,** in its own repo: its packs the same to the letter before and after. Then
   GameCube.
9. **Ship of Harkinian moves last,** and never before steps 1 and 6 have shipped: its PC games are on
   the Windows list, and its entries need the new files reviewed.

## What could go wrong

- **A game's first moment is slower,** by up to 0.35 s on a laptop, on Mabel's one thread. It is opened
  as it is found, not at its first reading.
- **A broken game shows as it starts,** not as Mabel does. The install check has opened it once by then.
- **The unpacked code grows,** from 2.4 to 7.8 MB for fifteen games, since every file carries the sdk.
- **A fix to shared code changes every game's hash.** `mapsSince` goes by version, so nobody is asked to
  build maps again for that.
- **A player on an older Mabel stays at the plugin version they have** until they update it.

Until step 8 the PlayStation plugin holds itself to 3.3 million letters and 200 of the sandbox's steps, room for
about six more games, and does not raise either again.
