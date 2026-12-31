# Only the game being played stays loaded (#339, part of #1249)

Design only: nothing here is built. Each criterion is in italics with "(not built)" after its id, as
[README.md](README.md) asks; building it makes it bold, with its test, in the same pull request. Ids
are `PLUGINLOAD-01` onward (take the next with `yarn spec:next-id PLUGINLOAD`). The first bold one also
puts `PLUGINLOAD` into `SPEC_PREFIXES` (`packages/sdk/src/game-support/support-text.ts`): not done now,
since SUPPORT-27 reads bold ids only and fails on a listed prefix that has none (as
[plugin-games.md](plugin-games.md) did for `GAMECODE`).

**Why a file of its own, not a section of plugin-games.md.** GAMECODE is about a plugin's games in
files of their own (step 6), and the largest part of this lands before it, on plugins of one file:
that is where the 248 MB is today. Both meet in one place, "an open sandbox", and GAMECODE-09, 14, 19
and 20 are named below where they decide something. Written here, the order of work can ship without
waiting for step 6.

**Who decides what.** The 30 seconds of PLUGINLOAD-11 and the figure of PLUGINLOAD-17 are the lead's
proposals; the maintainer chooses them. **Reviewed by the lead (2026-12-31, on `ec36bbb08`):** nothing
opens for a page, a close asks for a collection, and the opener is a step of each reader; those are
decided here, not proposals.

## Why

Measured by the lead on the gaming PC, 2026-12-31, no game running: the released daemon with its 14
plugins is 469 to 676 MB resident, 248 MB of it plugin sandboxes in one WebAssembly memory that only
grows, and about 90 MB of JavaScript in the packs of games nobody plays; the first 150 MB is Node, our
code and a second, empty copy of the sandbox engine. **Corrected by the lead the same day:** that engine has 16 MB set aside and about 2 MB used, so opening it late saves about 2 MB; Mabel with no plugin is 78 MB of its own memory (new objects 32, our code on V8's heap 26, Node's own heap 8, the rest stacks). **The maintainer's target (2026-12-31): 100 MB, with one game loaded, not one plugin** (the process's own memory is what counts). The maintainer: "430mb of ram usage is too
much". Only one game is played at a time.

## What I read (the three questions)

**1. What finding a running game needs from a plugin's code: none of it, but one call.**

- The readers match a program to a game through a `PinnedSource` (`packages/daemon/src/config/build-pins.ts:18`),
  which is a `GamePlugin` (`packages/sdk/src/plugin/contract.ts:80`) plus its manifest pins. Matching
  (`attach/process-match.ts`, lines 41, 47, 153, 173, 209, 272) reads `unsupportedExecutables`,
  `supportedBuildIds` (and its `ramAnchor`), `executableHints`, `pluginId` and `pins`; the gate
  (`attach/source-gate.ts:63`) reads `gameId` and the manifest; the launch wrapper reads `wrapperMayOmit`.
  All of these are plain values: `SourceFactsSchema` (`packages/sdk/src/sandbox-protocol.ts:84`) already
  holds them as one type needing no sandbox, "filled from `describe` for now" (GAMECODE-06, built).
- The only call into plugin code is `createSession` (`contract.ts:98`), made after a program matched:
  `attach/direct-attach.ts:389` (`openPluginSession`, after `matchPluginForPid` at 378 and `openMemory`
  at 385), `sources/src/memory.ts:158` and 183 (`sessionOn`, which asks again after a switch-off), and
  the launch wrapper, emulator and Windows readers that end in `sessionOn`. In the sandbox it is
  `PluginSandbox.createSession` (`packages/sdk/src/host/live-sandbox-core.ts:284`).
- Nothing else of a source is code: the sandbox's `source()` (`live-sandbox-core.ts:263`) spreads the
  facts and adds `createSession` and `switchedOff` (the latter asks the plugin's `PluginLimits`, which
  lives outside the sandbox: GAMECODE-18, built).
- So the facts can be data today for every plugin; what is missing is an open that happens before the
  reader holds the game's memory (PLUGINLOAD-04). Not read: the Windows readers' own files
  (`windows-program-gate.ts` and neighbours), which I took to end in the same `sessionOn`.

**2. What the pages need from a loaded plugin with no game running: data, never code.**

- The plugin list, Settings and the games list read the manifest and `loaded.sources` for
  availability and folders (`plugins/plugin-view.ts:141, 196, 215`, `plugins/listing-looks.ts`,
  `attach/permission-host.ts:72`): data.
- Packs: `PackSource.lists/ask` (`pack/pack-source.ts:16`) answers from `GamePack` objects the load
  described (`loader.ts:240`, `packsSource`, `loader.ts:273`). `/api/packs/<id>` (`http/http-routes.ts:183`)
  and the Map's catalogue (`server.ts:108`, `findCatalogue`) read the pack's data. A pack is data plus
  three accessors, `describeState`, `ui.statusStrip` and `ui.timelines` (`live-sandbox-core.ts:271`),
  which are the only parts calling the sandbox: `views()` (line 433), run when a state exists, from
  `pack/views.ts:69` and `http/ws-session.ts:249, 360`. A state exists only while a game is attached,
  or for the last session's welcome (`ws-session.ts:222`: GAMECODE-17 proposes ending that).
- Map jobs need `pinCategories` (`GameAssets`, `loader.ts:49`, `declaredPinCategories(live.packs)` at
  `loader.ts:259`): data computed from the packs at the load. Asset code itself runs in workers with
  an engine of their own (`assets/job-worker.ts:67`, `assets/builder-worker.ts:49`), never the live
  sandbox, so it is outside this design except that its memory is another process-wide cost to measure.
- The 90 MB of packs is JavaScript in the daemon's own heap, **not** the sandbox's WebAssembly memory:
  closing a sandbox does not free it. The description must hold a pack as bytes, not objects
  (PLUGINLOAD-03).

**3. What runs in the sandbox with side effects or state.**

- Per runtime (`QuickJsGuest`, `quickjs-guest-core.ts:117`): the plugin's module-level state, each
  session's objects (`sessionGames`, `memories`, handles, `live-sandbox-core.ts:76-89`), the last-log
  and Mono-lookup memory of each session, and the views cache. All of it dies with the runtime
  (`replaceGuest`, line 168, already does that for a restart).
- Outside it already: the restart budget, read budget, remembered failures, the switched-off state
  and the WebAssembly cap (`PluginLimits`, GAMECODE-18, built), but only per sandbox: the load path
  hands no `PluginLimits` on (`inspect.ts:150`), so a reopen would renew them (PLUGINLOAD-21).
- Side effects: memory reads on a game the core gave a handle to, and the log. No timers, no network,
  no files. There are no background loops in a sandbox: every call is the core's (`call`, line 215), on
  the daemon's thread. A closed sandbox therefore does nothing a player could miss, except that **a
  session's state is lost on a close**, which is why closing never happens while one is attached.
- The WebAssembly modules a plugin carries (`wasm-host.ts`, `wasm-core.ts`) are run by V8 on the
  daemon's thread, under the sandbox's cap; they are freed with the sandbox.
- Asset jobs and extraction run elsewhere (above); the install check opens a plugin once and frees it
  (`loader.ts:338`, `inspected.dispose()`).

## Words

- **Description:** what the core keeps of a plugin after describing it: its manifest, each source's
  facts, each game's pack as bytes, and each game's pin categories. Data only, no handle to a sandbox.
- **Open:** a sandbox exists for the plugin (today one a plugin; after GAMECODE-01, one a game) and has
  its own WebAssembly memory.
- **Attached:** a reader holds a session of that plugin on a running game.

## The states (1)

- _PLUGINLOAD-01 (not built) A plugin is in one of three states: **described** (a description, no
  sandbox), **open** (a sandbox that answers calls) and **closing** (a sandbox being freed, which
  answers nothing). The moves, and only these: described to open when the core opens it for a reason of
  PLUGINLOAD-05; open to closing 30 seconds after its session ends (PLUGINLOAD-11), or when the plugin is
  reloaded or removed; closing to described when the sandbox is freed; open to described never skips
  closing. With no game running, no plugin is open. A plugin the player hid or one refused has no state:
  it is not loaded. Held by: a table over the state machine with an injected clock, one row per move
  and one per move that must be refused (opening a closing one asks it to finish first, closing an
  attached one is refused)._
- _PLUGINLOAD-02 (not built) At the start, and on a reload, each plugin is described once, one after
  another, and its sandbox is closed at once; a plugin whose folder and manifest are unchanged keeps
  its description and, if it is open for an attached game, its sandbox (the rule `reusable` has today,
  `loader.ts:179`, and GAMECODE-09's test "a reload keeps the plugin a game runs on"). Held by:
  `loader.test.ts`: after a load of three plugins no sandbox is open (counted through the opener of
  PLUGINLOAD-04), a reload after one plugin's install leaves another's open sandbox the same object._
- _PLUGINLOAD-03 (not built) A description holds a game's pack as bytes (compressed JSON), not as
  objects, and the daemon decompresses it for a request (GAMECODE-14's "kept compressed", which this
  builds for plugins of one file too). A request for a pack of a described plugin never opens it. What
  the compression costs is measured by the first build (Unknowns). Held by: the 14 pinned plugins
  described, the heap in use after a collection against the same load with the packs as objects (a gated
  test, as `tests/pinned-plugin-facts.test.ts` is), and a request for each pack answered with the
  sandbox count staying at 0._

## Opening (2, 4)

- **PLUGINLOAD-04** Every reader reaches a plugin's code only through one opener, which takes
  the plugin and returns its open sandbox, or the reason it can't (`PluginOpener`,
  `plugins/plugin-opener.ts`; today's `LoadedPluginOpener` returns the sandbox the load made, so nothing
  changes for a player). A described plugin's source has its
  facts as data; its `createSession` opens nothing and calls only the sandbox already open. **The open
  is a step of its own in each reader, in this order:** match the program by the facts and ask the gate
  (`source-gate.ts`); await the open, one in flight; ask the gate again and check the process id and its
  start time are still the ones matched; only then open the game's memory, and make a `createSession`
  that opens nothing (`openStep`, `attach/open-step.ts`). It cannot be a call inside `createSession`: every reader already holds the game's
  memory before it calls it (`launch-wrapper.ts:394`, `direct-attach.ts:385`, `process-attach.ts:317`,
  `program-attach.ts:270`, `netcmd-memory.ts:198`), `sessionOn` calls it again on memory it holds
  (`sources/src/memory.ts:158` and 183), and it is synchronous while an engine's load is not. Never for
  a program that only matched the facts. The network-command reader's step comes once RetroArch has
  handed over the game, before its session is made (its memory is a socket, opened by the platform in
  `sources`, which cannot call the daemon). Held by: for each of the five readers, a test that records the
  calls in order (gate, opener, gate, `openMemory`, `createSession`), in `launch-wrapper-scan.test.ts`,
  `direct-attach-scan.test.ts`, `process-attach.test.ts`, `program-attach.test.ts` and
  `netcmd-attach.test.ts`; one where the player blocks the game, or the program starts again, during the
  open, after which no memory is read and no session made (the second ask repeats the first's: the
  network-command reader's answer of the player, the direct reader's wrapper still connected); one where the opener refuses; one where a
  look comes while the open is awaited and does not ask again; and one in which the program does not
  match: the opener is never called (finding a game opens nothing). Closing the sandbox after such a
  block waits for PLUGINLOAD-11, as nothing closes yet._
- **PLUGINLOAD-05** A plugin is opened for two reasons and no other: its game was found
  running (PLUGINLOAD-04), and an install check. **Nothing opens for a page:** the plugin list,
  permissions, Settings, the disc search, map jobs, `/api/packs`, `/api/plugins`, the welcome, Ref and
  the views of a state all open nothing. Held by: `plugin-open-daemon.test.ts`, which counts the opens
  (0) across the pages that exist in a daemon with a real pack for the listed game and no game running:
  the pack (Ref and the views come from it, 200), the plugin list, the answers Permissions and Settings
  read, the disc search, the built-maps list and a map build's start, each asked 100 times, and the
  welcome and resyncs (PLUGINLOAD-22), and the readers' tests above, in which a program
  that only matched the facts opens nothing._
- _PLUGINLOAD-06 (not built) What a page gets, by the kind of ask: (a) a fact, the list, a pack, the
  catalogue: the answer at once from the description, no wait; (b) a game the manifest does not list:
  refused as today, opening nothing. Views (`describeState`, `statusStrip`, `timelines`) are computed
  only while a game is attached, from its state; **no views are kept after a game ends**: the saved state
  has co-op partners taken out (COOP-03) and the last live views may name them, and SHELL-23 shows none
  of it anyway. Held by: a table over (a) and (b) with every plugin described: each answers at once
  with the opener's count 0; and a game that ends: the views the daemon holds for it are none._
- _PLUGINLOAD-07 (not built) An open is one at a time, on the daemon's thread (calls run there:
  `live-sandbox-core.ts` header). It happens before a game's memory is opened (PLUGINLOAD-04), so it
  stalls no poll of that game, and one in flight for a plugin is shared by whoever asks (measured 5 to
  55 ms with the pinned library for an engine, by the lead, 2026-12-31; a plugin's file adds its own
  time). Opens that would stack are queued, not run together. Held by: two opens asked at once run in
  turn; two asks for one plugin make one open._

## A plugin that fails to open (3)

- _PLUGINLOAD-08 (not built) A plugin that fails to open is loud (fail-loud.md): the failure is a
  problem record (`onProblem`, REPORTS), a log line naming the plugin and the game once, and the
  description stays, so the lists still show the game. The game's page says why in plain words ("the
  plugin couldn't be started: <kind>", from the core's words, never the plugin's: security-design.md),
  never a blank or an old picture. Remembered by plugin and file hash while it stays loaded (the
  budget of PLUGINLOAD-21), and tried once more after 30 seconds when the cause was time alone
  (GAMECODE-16's rule, applied to every open). The core never falls back to the description's last
  state, or to an older version of the code, to seem fine. Held by: a plugin whose file throws, one
  that runs over time, one over memory, and one whose file changed since the start (GAMECODE-10): each
  asked ten times on an injected clock; the log has one line, the page's answer names the kind, and a
  second plugin is unaffected._
- _PLUGINLOAD-09 (not built) A failure at the start's description is what it is today: the plugin is
  refused and listed with its reason in the cog (GAMECODE-08). A close that throws is recorded as a
  problem and the sandbox's references are dropped all the same, so state returns to described; it never
  leaves a plugin "closing" for good, and never throws into the caller. Held by: a sandbox whose
  `dispose` throws: the state is described, one problem record, one log line._
- _PLUGINLOAD-10 (not built) A sandbox the core switches off for breaking a limit (REPORTS-53) is not a
  close: its session ends and a restart is allowed as today, on the plugin's budget (GAMECODE-18);
  a close never spends or renews a restart. Held by: the restart-budget tests run with a close and an
  open between two calls (the GAMECODE-18 tests, repeated with the new states)._

## Closing (4)

- _PLUGINLOAD-11 (not built, **the maintainer chooses**) A sandbox is closed **30 seconds after its
  session ends** (a relaunch of the game, or an attach that dropped), and only when all of these hold:
  no reader holds a session of it, no call is running, no install check is using it. A relaunch inside
  the 30 seconds keeps the open sandbox. The time is on the monotonic clock (`monotonicMs`, testing.md
  "Time under load"; never `Date.now`) and read from one place. Why 30 s: a game that exits and starts
  again, and a reader's dropped attach that comes back, are inside it, and nothing else keeps an
  engine. Held by: on an injected clock, a plugin with an attached session for ten times the time stays
  open; the session ending starts the time; a new session at one second short of the time keeps the
  same sandbox; a call running at the time ends it first._
- _PLUGINLOAD-12 (not built) A close while a call is in flight, or a session being created, waits for
  it: the state is open until it ends. A game that starts as a sandbox is closing is not refused: the
  close finishes, then the opener opens it again (PLUGINLOAD-01). Only one game is loaded at a time
  (the maintainer's word is one game, not one plugin): a second game's open while another is attached
  waits for the first to close, which GAMECODE step 6 makes a game's and not a plugin's. Held by: both
  orders, with an attach arriving in each state._
- _PLUGINLOAD-13 (not built) **A close asks for a collection.** Measured by the lead (2026-12-31, the
  pinned library, Node 24, Linux, the process's own memory, five engines with 20 MB of data each): 111
  to 114 MB open; four closed and dropped, still 114 MB after 6 s idle; the same with a forced
  collection, 58 MB. The memory is given back, and an idle Node never does it by itself. After a close,
  the core collects once, when no game is attached, by a way that needs no flag on the command line
  (the first build finds it: `v8.setFlagsFromString` with `vm`, or the like). No worker is needed. Held
  by: a test that runs the daemon as shipped, **with no `--expose-gc`** (a test with the flag passes on
  nothing), opens and closes engines, and sees the process's own memory fall by about the closed
  engines' size; it fails on code that does not collect, and a close with a game attached collects
  nothing._

## One memory for each sandbox (5, 6)

- _PLUGINLOAD-14 (not built) Every sandbox is made from an engine module of its own, so it has a
  WebAssembly memory of its own, and a close drops every reference to it so the memory can be freed:
  the module, its runtime, the memory object and anything that points at them (the views cache, the
  plugin's source objects handed to readers). Today one `loadQuickJs()` in the loader (`loader.ts:306`)
  makes one module for every plugin, so they share one memory, and a WebAssembly memory never shrinks:
  closing a runtime inside it returns nothing to the system. Held by: two open sandboxes whose
  `getWasmMemory()` are different objects; the test of PLUGINLOAD-13 (it fails with the shared engine of
  today)._
- _PLUGINLOAD-15 (not built) What the sandbox library gives, as I read it in `quickjs-emscripten-core`'s
  types: `newQuickJSWASMModuleFromVariant` instantiates one module, and a module has one memory
  (`getWasmMemory(): WebAssembly.Memory`, `index.d.ts:1671`, 1928); runtimes made from it
  (`newRuntime`, line 1629) share that memory; the variant takes `wasmMemory` (line 1798), so a caller
  may hand in a `WebAssembly.Memory` with its own `maximum`. Mabel's `loadQuickJs` (`quickjs-node.ts:15`)
  reads the `.wasm` file and builds a variant from the bytes on every call. So the engine needs from
  the build: nothing new for one memory each (a call to `loadQuickJs` for each open), but the first build
  should read the file once and keep the bytes (and, if the library accepts it, one compiled
  `WebAssembly.Module`), so an open does not re-read and re-compile (Unknowns). A per-module `maximum`
  also makes the engine's own cap hold the PLUGINLOAD-17 figure, where `SANDBOX_LIMITS.memoryBytes`
  caps only the runtime's heap. Held by: `packages/sdk/src/host/quickjs-node` test that two calls give
  two memories, and the cap's test that a guest filling its heap fails inside the maximum._
- _PLUGINLOAD-16 (not built) The second engine the installer loads is made only when an install check
  runs, and freed after it. Read: the install path loads its own (`cli/cli.ts:258`, passed to
  `inspectGamesForInstall`, `plugins/install-check.ts:22`) beside the loader's. Each check opens its
  plugin with an engine of its own and drops it (PLUGINLOAD-14), so the daemon holds no empty engine
  between installs, and no engine is held for the installer: `loadQuickJs` is called by the opener only.
  Held by: a started bundle with no install running has no engine other than those of open plugins
  (count of `loadQuickJs` calls minus frees is the open count)._

## Limits (7)

- _PLUGINLOAD-17 (not built, **the maintainer chooses the figure**) The memory of the bundle is held
  by a check: **the maintainer set the target at 100 MB of the process's own memory with one game
  loaded** (2026-12-31). It is counted while a game is read and a page is open; an idle figure alone
  does not meet it. There is **no figure for "no game"** until steps 1 to 3 of the order of work are
  measured. A gated test (like `tests/pinned-plugin-facts.test.ts`: it skips, saying so, when `yarn build`
  has not fetched the plugins) starts the bundle with every pinned plugin, waits for the start to settle,
  starts a game's reader on a recorded state (a fixture source, never a real game), opens a page's
  connection, reads the process's own memory and the WebAssembly memories from inside, and fails above
  the figure. It runs on the gaming PC's runner and CI, where the figures differ, so each figure is set
  per machine kind, and a run that cannot measure (no `process.memoryUsage`) fails rather than passes.
  The floor only goes down: raising one needs the maintainer's word in the commit. Held by: the test
  itself, and a test of its judge with made-up figures at, over and under the figure, and one that a
  reading taken with no game and no page is refused as a measure of this criterion._
- _PLUGINLOAD-18 (not built) PRINCIPLES.md, principle 9, says "no limit is set or checked (#339)". The
  change that builds PLUGINLOAD-17 rewrites that line to the figure and links the test; until then the
  line stays as it is. Held by: the principles test that every claim names what holds it._

## Security (8)

- **PLUGINLOAD-19** Opening a plugin cannot make it run code the player did not pick. A
  game is found by the core from the manifests it loaded (a game no manifest lists opens nothing); the
  file that runs is the one the core hashed at the start (GAMECODE-10, for the one file today the
  manifest's `code`); a page can never name a plugin, a file, a hook or an argument, and **a page cannot
  make a plugin open at all** (PLUGINLOAD-05): the ask is by picture address, which any website open on
  the PC can send (the same reason as GAMECODE-14). What an open runs is `describe` and nothing a page
  sent. Held by: a request for an unlisted id, for an id with `..`, a plugin's own id and a file name:
  all answered with the opener's count 0; and 1000 requests for one listed game in a row with no game
  running: 0 opens (`plugin-open-daemon.test.ts`).
- _PLUGINLOAD-20 (not built) Every field that goes anywhere, and who controls it (security-design.md).
  Nothing new leaves the PC._

| Field | Who controls it | Goes where |
|---|---|---|
| a description's facts and packs | the plugin, cleaned and cut by the core's schemas (GAMECODE-05) | the core's readers; the pages as today; compressed in the daemon's memory |
| the kept pack bytes | the plugin (as `/api/packs` serves them today) | the pages, as today |
| the 30 seconds, the memory figure | the core | the core's log only |
| the open's failure kind | the core (never the plugin's words) | the page's plain sentence; the problem log; the log |
| a game id in a request | the page (hostile) | looked up in the manifests; nothing else |
| the time a plugin was opened and closed | the core | nowhere; the plugin learns only that it was started, as it does today, and has nowhere to send that |

A closed sandbox holds no plugin state, so a plugin cannot keep anything across a close: no memory of an
earlier game, no hidden store. A plugin still chooses when its code fails.

- _PLUGINLOAD-21 (not built) **The cost of opens to a hostile plugin is bounded, across closes.** One
  `PluginLimits` for a plugin id and file hash is kept by the opener and asked before an engine is made;
  today the load path hands none on (`inspect.ts:150`), so restarts, the read budget and a switch-off
  would be renewed by each reopen. A plugin that opens and then declines the session is run again at
  every look (200 ms in the wrapper), so an open that ends in no session waits on `sessionOn`'s
  doubling gap (`memory.ts`, `FIRST_REOPEN_GAP_MS` to `MAX_REOPEN_GAP_MS`) before the next. The file's
  time and memory limits are the sandbox's (3 s load, 32 MB heap, the WebAssembly cap). Held by: ten
  minutes of a plugin that opens and declines, and one that runs over time, on an injected clock: a
  bounded number of opens (the count the gaps allow, stated in the test), not one for each look; and a
  plugin switched off before a close is still switched off after the reopen._
- **PLUGINLOAD-22** **A wrapped game.** Its session lives in the launch wrapper and the daemon
  only runs the views, so a welcome or `resync` from a screen that is not paired reaches that call. The
  daemon opens the plugin when it accepts that game's first state, after `gameBlocked` and `mayRead`
  (`openForFirstState`, `server.ts`); closes it when the game stops or the wrapper goes (PLUGINLOAD-11:
  today a stop only forgets the game, so a restart opens again, and nothing closes); and `viewsMessage`
  never opens. Held by: 1,000 welcomes and resyncs with the plugin closed: 0 opens; a first state from
  a blocked game: 0 opens; the first accepted state: one (`plugin-open-daemon.test.ts`).
- _PLUGINLOAD-23 (not built) **What a reopen checks, for a plugin of one file.** It uses the manifest
  held since the load; hashes `code` and every `wasm` and runs those same bytes; refuses when the raw
  `describe` differs from the one kept; and matches a game only by the kept facts. A plugin updated in
  between goes through the whole load check (GAMECODE-10) and is not reopened from the old description.
  Held by: a reopen after a changed `code`, after a changed `wasm`, after a `describe` that differs and
  after an update on disk: each refused with a failed open (PLUGINLOAD-08), and an unchanged one reopened
  on the same bytes._

## Principles (9)

- _PLUGINLOAD-24 (not built) Nothing here breaks `PRINCIPLES.md`, and the build checks it. 1 "we only
  read": opening a plugin reads no game's memory (the memory is opened after the open: PLUGINLOAD-04),
  and nothing writes. 3 "plugins are boxed in": the same sandbox, the same capabilities, a new engine for
  each, and no new door; a page cannot choose the code (PLUGINLOAD-19). 4 "it stays at home": no new
  field leaves (above). 5 "closed until you open it": a plugin the player switched off is not opened
  (it has no state, PLUGINLOAD-01), and the opener asks the same gate the readers do (`source-gate.ts`)
  before it makes a sandbox, and again after. 9 "the game comes first": this is its fix, and an open
  comes before a game's memory, never during its polls (PLUGINLOAD-07). 11 "right, or silent": a failed
  open shows a reason, never an old picture. Held by: the opener's test that a plugin switched off or
  hidden is never opened; principles.md's own checks._

## Order of work

Smallest first; each a PR of its own, each with its test, and each leaves `main` fit to ship.

1. **The opener and the readers' open step** (PLUGINLOAD-04, 05, 19, 22). A described plugin's source
   has facts as data; each reader awaits the opener before it opens memory; the opener of today returns
   the sandbox the load made, so nothing changes for a player, and the open count is testable. Mirrors
   GAMECODE-09's counting.
2. **An engine for each open, the close and the collection** (PLUGINLOAD-01, 09, 10, 11, 12, 13, 14, 15,
   21, 23). The opener makes its own module, frees it 30 seconds after a session ends, and collects once
   after. Proves the memory is returned, which the whole design rests on. The first build's close test
   runs the daemon as shipped, with no `--expose-gc`.
3. **Describe, keep, close** (PLUGINLOAD-02, 03, 06). The load describes each plugin and closes it;
   packs are kept as bytes. This is where the 248 MB and most of the 90 MB go. The start still runs
   every plugin's file once (its processor time stays, about 6.5 s; Unknowns, "descriptions on disk").
4. **GAMECODE step 6, straight after step 3, PlayStation first** (plugin-games.md): a game is the unit
   that loads, not a plugin, because the maintainer's word is "one game", not "one plugin". "A plugin's
   sandbox" in this file then reads "a game's".
5. **The installer's engine** (PLUGINLOAD-16).
6. **The limit and the check** (PLUGINLOAD-17, 18, 20, 24), with the figure of one game loaded; the
   figure for "no game" is set only once steps 1 to 3 are measured.

Steps 1 to 3 are for plugins of one file and need nothing of GAMECODE step 6. GAMECODE-19's rule for how
many games are open and this file's "one game" are one rule: the design shows it there, and the one that
builds second makes them one.

## Unknowns the first build must measure

- **How the daemon, as shipped, asks for a collection** with no `--expose-gc` (PLUGINLOAD-13). The close
  test runs the daemon as shipped, or it passes on nothing. If a collection does not return the memory
  in the shipped daemon, the fallback is a worker thread for each sandbox (freed with the thread): then
  stop and ask; the lead's measurement says it should not be needed.
- **The cost of an engine for each open:** the time to read and compile the `.wasm` (once, if the
  library takes a compiled module), and the resident size of an empty engine (the lead measured 16 MB set
  aside and about 2 MB used, and an open of 5 to 55 ms).
- **The size of the packs as bytes**, and the time to decompress one for a request (the Map's catalogue
  and `/api/packs` ask often).
- **The memory with a game being played, a page open and maps being built** (the ticket's own open
  items), how far one game loaded sits from the 100 MB target, and what the figure with no game should
  be (none is set until steps 1 to 3 are measured).
- **Starting costs:** the start's 6.5 s of processor time. Describing each plugin at the start still
  runs its file. A description saved on disk, keyed by plugin version, the file's sha256 and the core's
  version, and read back through the same schemas, would skip it; it is not in this design because it is
  a cache of plugin output the core would trust across starts. The lead's answer: not for now; measure
  how much of the start is the plugins' files.
- **How often a reopen happens in a day of play** (log each open with its reason while the first builds
  are in test): a relaunch inside 30 seconds is free, any other costs one open.

## What could go wrong

- **A game's first look is slower than today's,** by one open (5 to 55 ms for an engine, plus the
  plugin's file), once, before the game's memory is opened; kept short by PLUGINLOAD-07.
- **A plugin that is fine open and broken described** (or the other way) is a new kind of fault: the
  install check opens each plugin (GAMECODE-22) so the first open of every plugin has already passed.
- **Memory returned late:** the figure of PLUGINLOAD-17 may flicker if collection is late; the close
  collects once, and the test reads after it.
- **A reopen that trusts the past:** PLUGINLOAD-23 lists what a reopen checks; a file changed on disk
  between two opens is the case.

## Questions for the lead

Answered in the lead's review of `ec36bbb08` (2026-12-31); kept so the record shows them.

1. **Keep a description on disk?** No for now; measure how much of the start is the plugins' files.
2. **Keep packs as compressed bytes (PLUGINLOAD-03)?** Bytes, yes.
3. **A worker for each sandbox as the fallback?** Not needed: a close that asks for a collection returns
   the memory (PLUGINLOAD-13).
4. **May an open stall a running game's polls?** Falls away: an open comes before the game's memory is
   opened (PLUGINLOAD-04), and nothing opens for a page.
