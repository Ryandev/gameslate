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

**Who decides what.** The numbers in PLUGINLOAD-13, 14 and 18 are the lead's proposals; the maintainer
chooses them.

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
- So the facts can be data today for every plugin; what is missing is a source whose `createSession`
  opens its sandbox first. Not read: the Windows readers' own files (`windows-program-gate.ts` and
  neighbours), which I took to end in the same `sessionOn`.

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
  and the WebAssembly cap (`PluginLimits`, GAMECODE-18, built), so closing and opening renews none.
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
  answers nothing). The moves, and only these: described to open when the core opens it (PLUGINLOAD-04,
  05); open to closing when it has been idle for the time of PLUGINLOAD-13, or the plugin is reloaded or
  removed; closing to described when the sandbox is freed; open to described never skips closing. A
  plugin the player hid or one refused has no state: it is not loaded. Held by: a table over the state
  machine with an injected clock, one row per move and one per move that must be refused (opening a
  closing one asks it to finish first, closing an attached one is refused)._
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

- _PLUGINLOAD-04 (not built) Every reader reaches a plugin's code only through one opener, which
  takes the plugin and returns its open sandbox, or the reason it can't. A described plugin's source has
  its facts as data and a `createSession` that calls the opener first. The opener runs before the core
  opens the game's memory for that plugin (GAMECODE-12's order), in the launch wrapper, direct attach,
  the emulator readers, the Windows program reader and RetroArch's network commands, and never for a
  program that only matched the facts. Held by: for each reader a test that records the calls in order
  with a plugin that is described: opener, then `openMemory`, then `createSession`; and one in which
  the program does not match: the opener is never called (finding a game opens nothing)._
- _PLUGINLOAD-05 (not built) A plugin is opened for three reasons and no other: its game was found
  running (a reader's `createSession`); a view is asked for over a state for one of its games
  (`describeState`, `statusStrip`, `timelines`); an install check. The plugin list, permissions,
  Settings, the disc search, map jobs, `/api/packs`, `/api/plugins`, the welcome and Ref open nothing.
  Held by: GAMECODE-09's test that names each caller and counts the opens, extended with the callers
  here, with every pinned plugin described and no game running: the opens are 0._
- _PLUGINLOAD-06 (not built) What a page asking for a closed plugin's game gets, by the kind of ask:
  (a) a fact, the list, a pack, the catalogue: the answer at once from the description, no wait; (b) a
  view, which needs an open: the page's own answer is the last state's views it already has, or none
  (the page shows what it has, never blank: SHELL-23), and the open runs between two polls of any
  attached game (PLUGINLOAD-07), and the views follow when it is done; (c) a game the manifest does not
  list: refused as today, opening nothing. A page never waits without a word and never hangs: an open
  that has not finished within the load budget (3 s today, `SANDBOX_LIMITS.loadMs`) is abandoned and
  answered as a failed open (PLUGINLOAD-08). Held by: a table over the three kinds with a plugin whose
  file takes the whole budget, on an injected clock: each answers within its bound._
- _PLUGINLOAD-07 (not built) An open is one at a time, on the daemon's thread (calls run there:
  `live-sandbox-core.ts` header), and while a game is attached it waits for the gap between two polls
  and costs the game at most one open's time (measured 0.1 to 0.9 s for a one-file plugin of fifteen
  games, from the figures in plugin-games.md; the first build measures it on a running game, as the
  lead's ticket says). Opens that would stack are queued, not run together. Held by: two opens asked at
  once run in turn; an open asked while a poll is due is run after it._

## A plugin that fails to open (3)

- _PLUGINLOAD-08 (not built) A plugin that fails to open is loud (fail-loud.md): the failure is a
  problem record (`onProblem`, REPORTS), a log line naming the plugin and the game once, and the
  description stays, so the lists still show the game. The game's page says why in plain words ("the
  plugin couldn't be started: <kind>", from the core's words, never the plugin's: security-design.md),
  never a blank or an old picture. Remembered by plugin and file hash while it stays loaded, and tried
  once more after 30 seconds when the cause was time alone (GAMECODE-16's rule, applied to every open).
  The core never falls back to the description's last state, or to an older version of the code, to
  seem fine. Held by: a plugin whose file throws, one that runs over time, one over memory, and one
  whose file changed since the start (GAMECODE-10): each asked ten times on an injected clock; the log
  has one line, the page's answer names the kind, and a second plugin is unaffected._
- _PLUGINLOAD-09 (not built) A failure at the start's description is what it is today: the plugin is
  refused and listed with its reason in the cog (GAMECODE-08). A close that throws is recorded as a
  problem and the sandbox's references are dropped all the same, so state returns to described; it never
  leaves a plugin "closing" for good, and never throws into the caller. Held by: a sandbox whose
  `dispose` throws: the state is described, one problem record, one log line._
- _PLUGINLOAD-10 (not built) A sandbox the core switches off for breaking a limit (REPORTS-53) is not a
  close: its session ends and a restart is allowed as today, on the plugin's budget (GAMECODE-18);
  an idle close never spends or renews a restart. Held by: the restart-budget tests run with a close
  and an open between two calls (the GAMECODE-18 tests, repeated with the new states)._

## Closing (4)

- _PLUGINLOAD-11 (not built) A sandbox is closed only when all of these hold: no reader holds a
  session of it, no view call is running, no install check is using it, and it has been idle for
  PLUGINLOAD-13. "Idle" counts from the last call into it (a session's poll, a view, an open), on the
  monotonic clock (`monotonicMs`, testing.md "Time under load"; never `Date.now`). A game attached
  keeps its plugin open however long the player is away from the screens: the poll is the use. Held by:
  on an injected clock, a plugin with an attached session for ten times the idle time stays open;
  the session closing starts the time; a call at one second short of the time restarts it; a view call
  running at the time ends it first._
- _PLUGINLOAD-12 (not built) A close while a call is in flight, or a session being created, waits for
  it: the state is open until it ends. A game that starts as a sandbox is closing is not refused: the
  close finishes, then the opener opens it again (PLUGINLOAD-01). Held by: both orders, with an
  attach arriving in each state._
- _PLUGINLOAD-13 (not built, **the maintainer chooses**) The idle time is **5 minutes.** Why that:
  a reopen costs from 0.1 s to about 0.9 s of the daemon's thread (above); a player who browses Ref
  or the Map of a game at a time returns to a plugin within a minute or two, and a phone that was
  locked and opened again (the page wakes and asks again) is back inside five; longer holds the
  plugin's 16 MB engine and up to 32 MB of heap (`SANDBOX_LIMITS.memoryBytes`) for a game nobody is
  playing. Held by: the constant is read from one place, and PLUGINLOAD-11's test uses it._
- _PLUGINLOAD-14 (not built, **the maintainer chooses**) At most **3 plugins are open without a game
  attached**; a fourth closes the one used longest ago (GAMECODE-19's rule, for plugins), never one
  attached or one with a call running. With three attached at once nothing is closed. Why: the idle
  time alone lets one visit to every game's Ref hold fourteen engines for five minutes, which is
  the 248 MB again. Held by: fourteen plugins asked for in turn: never more than three open; one
  attached among them stays._

## One memory for each sandbox (5, 6)

- _PLUGINLOAD-15 (not built) Every sandbox is made from an engine module of its own, so it has a
  WebAssembly memory of its own, and a close drops every reference to it so the memory can be freed:
  the module, its runtime, the memory object and anything that points at them (the views cache, the
  plugin's source objects handed to readers). Today one `loadQuickJs()` in the loader (`loader.ts:306`)
  makes one module for every plugin, so they share one memory, and a WebAssembly memory never shrinks:
  closing a runtime inside it returns nothing to the system. Held by: two open sandboxes whose
  `getWasmMemory()` are different objects; a gated test that opens a plugin, closes it, collects, and
  sees the process's `arrayBuffers` figure fall by about the memory's size (it fails with the shared
  engine of today)._
- _PLUGINLOAD-16 (not built) What the sandbox library gives, as I read it in `quickjs-emscripten-core`'s
  types: `newQuickJSWASMModuleFromVariant` instantiates one module, and a module has one memory
  (`getWasmMemory(): WebAssembly.Memory`, `index.d.ts:1671`, 1928); runtimes made from it
  (`newRuntime`, line 1629) share that memory; the variant takes `wasmMemory` (line 1798), so a caller
  may hand in a `WebAssembly.Memory` with its own `maximum`. Mabel's `loadQuickJs` (`quickjs-node.ts:15`)
  reads the `.wasm` file and builds a variant from the bytes on every call. So the engine needs from
  the build: nothing new for one memory each (a call to `loadQuickJs` for each open), but the first build
  should read the file once and keep the bytes (and, if the library accepts it, one compiled
  `WebAssembly.Module`), so an open does not re-read and re-compile (Unknowns). A per-module `maximum`
  also makes the engine's own cap hold the PLUGINLOAD-18 figure, where `SANDBOX_LIMITS.memoryBytes`
  caps only the runtime's heap. Held by: `packages/sdk/src/host/quickjs-node` test that two calls give
  two memories, and the cap's test that a guest filling its heap fails inside the maximum._
- _PLUGINLOAD-17 (not built) The second engine the installer loads is made only when an install check
  runs, and freed after it. Read: the install path loads its own (`cli/cli.ts:258`, passed to
  `inspectGamesForInstall`, `plugins/install-check.ts:22`) beside the loader's. Each check opens its
  plugin with an engine of its own and drops it (PLUGINLOAD-15), so the daemon holds no empty engine
  between installs, and no engine is held for the installer: `loadQuickJs` is called by the opener only.
  Held by: a started bundle with no install running has no engine other than those of open plugins
  (count of `loadQuickJs` calls minus frees is the open count)._

## Limits (7)

- _PLUGINLOAD-18 (not built, **the maintainer chooses the figures**) The memory of the bundle is held
  by a check: **the maintainer set the target at 100 MB of the process's own memory with one game loaded** (2026-12-31); the figure with no game loaded is set from the first build's measurements (Unknowns), and is lower. A gated test (like `tests/pinned-plugin-facts.test.ts`:
  it skips, saying so, when `yarn build` has not fetched the plugins) starts the bundle with every
  pinned plugin, waits for the start to settle, reads the resident and private figures and the
  WebAssembly memories from inside, and fails above the figure; then it starts a game's reader on a
  recorded state (a fixture source, never a real game) and fails above the second. It runs on the
  gaming PC's runner and CI, where the figures differ, so each figure is set per machine kind and
  a run that cannot measure (no `process.memoryUsage`) fails rather than passes. The floor only goes
  down: raising one needs the maintainer's word in the commit. Held by: the test itself, and a test of
  its judge with made-up figures at, over and under each._
- _PLUGINLOAD-19 (not built) PRINCIPLES.md, principle 9, says "no limit is set or checked (#339)". The
  change that builds PLUGINLOAD-18 rewrites that line to the figures and links the test; until then the
  line stays as it is. Held by: the principles test that every claim names what holds it._

## Security (8)

- _PLUGINLOAD-20 (not built) Opening a plugin on a page's request cannot make a plugin run code the
  player did not pick. A request names a game id; the core looks the id up in the manifests it loaded
  (a game no manifest lists opens nothing); the file that runs is the one the core hashed at the
  start (GAMECODE-10, for the one file today the manifest's `code`); a page can never name a plugin, a
  file, a hook or an argument. What an open runs is `describe` and nothing a page sent; a view call
  runs with a state the daemon holds. A page cannot make a plugin open any more than once for
  everything it asks (the ask is by picture address, which any website open on the PC can send: the
  same reason as GAMECODE-14), because (a) answers need no open, and (b) a view needs a state. Held by:
  a request for an unlisted id, for an id with `..`, a plugin's own id and a file name: all answered
  with the opener's count 0; and 1000 requests for one listed game in a row: at most one open._
- _PLUGINLOAD-21 (not built) Every field that goes anywhere, and who controls it (security-design.md).
  Nothing new leaves the PC._

| Field | Who controls it | Goes where |
|---|---|---|
| a description's facts and packs | the plugin, cleaned and cut by the core's schemas (GAMECODE-05) | the core's readers; the pages as today; compressed in the daemon's memory |
| the kept pack bytes | the plugin (as `/api/packs` serves them today) | the pages, as today |
| the idle time, the cap on open plugins, the memory figures | the core | the core's log only |
| the open's failure kind | the core (never the plugin's words) | the page's plain sentence; the problem log; the log |
| a game id in a request | the page (hostile) | looked up in the manifests; nothing else |
| the time a plugin was opened and closed | the core | nowhere; the plugin learns only that it was started, as it does today, and has nowhere to send that |

A closed sandbox holds no plugin state, so a plugin cannot keep anything across a close: no memory of an
earlier game, no hidden store. A plugin still chooses when its code fails.

- _PLUGINLOAD-22 (not built) The cost of an open to a hostile plugin is bounded: its file's time and
  memory limits are the sandbox's (3 s load, 32 MB heap, the WebAssembly cap), the opens of a
  failing plugin are remembered (PLUGINLOAD-08), so a page cannot make one fail again and again for the
  daemon's thread. Held by: a plugin that always runs over time, asked for by a page every second for a
  minute: opens are 2, not 60._

## Principles (9)

- _PLUGINLOAD-23 (not built) Nothing here breaks `PRINCIPLES.md`, and the build checks it. 1 "we only
  read": opening a plugin reads no game's memory (the memory is opened after the opener: PLUGINLOAD-04),
  and nothing writes. 3 "plugins are boxed in": the same sandbox, the same capabilities, a new engine for
  each, and no new door; a page cannot choose the code (PLUGINLOAD-20). 4 "it stays at home": no new
  field leaves (above). 5 "closed until you open it": a plugin the player switched off is not opened
  (it has no state, PLUGINLOAD-01), and the opener asks the same gate the readers do (`source-gate.ts`)
  before it makes a sandbox. 9 "the game comes first": this is its fix, and PLUGINLOAD-07 keeps an open
  from stalling a game's polls beyond one open. 11 "right, or silent": a failed open shows a reason,
  never an old picture. Held by: the opener's test that a plugin switched off or hidden is never opened;
  principles.md's own checks._

## Order of work

Smallest first; each a PR of its own, each with its test, and each leaves `main` fit to ship.

1. **The opener and the lazy source** (PLUGINLOAD-04, 05, 20). A described plugin's source has facts
   as data and a `createSession` that calls an opener; the opener of today returns the sandbox the load
   made, so nothing changes for a player, and the open count is testable. Mirrors GAMECODE-09's counting.
2. **An engine for each open, and the close** (PLUGINLOAD-01, 09, 10, 11, 12, 15, 16). The opener makes
   its own module and frees it on a close; at first closed only on a reload or removal, by a flag. No
   idle time yet. Proves the memory is returned, which the whole design rests on.
3. **Describe, keep, close** (PLUGINLOAD-02, 03). The load describes each plugin and closes it; packs are
   kept as bytes. This is where the 248 MB and most of the 90 MB go. The start still runs every
   plugin's file once (its processor time stays, about 6.5 s; Unknowns, "descriptions on disk").
4. **The idle time, the cap and the page's answers** (PLUGINLOAD-06, 07, 08, 13, 14, 22).
5. **The installer's engine** (PLUGINLOAD-17).
6. **The limit and the check** (PLUGINLOAD-18, 19, 23), with the figures the maintainer chooses after
   steps 1 to 5 measured them.

Steps 1 to 5 are for plugins of one file and need nothing of GAMECODE step 6. When step 6 lands, "a
plugin's sandbox" becomes "a game's" (the state machine is the same, the cap of PLUGINLOAD-14 counts
sandboxes), and GAMECODE-19's two-games rule and this file's cap are one rule: the design shows it
there, and the one that builds second makes them one.

## Unknowns the first build must measure

- **Whether a closed module's memory is returned.** WebAssembly memory does not shrink, but a
  dropped `WebAssembly.Memory` should free when collected; Node's timing of that, and whether the
  library's module keeps a reference (a finalization registry, a global table) is not known. Measure
  with `getWasmMemory()` and `process.memoryUsage().arrayBuffers` after `--expose-gc`; if it is not
  freed, the fallback is a worker thread for each sandbox (freed with the thread), which is a
  larger design: then stop and ask.
- **The cost of an engine for each open:** the time to read and compile the `.wasm` (once, if the
  library takes a compiled module), and the resident size of an empty engine (the lead measured 16 MB set aside and about 2 MB used).
- **The size of the packs as bytes**, and the time to decompress one for a request (the Map's catalogue
  and `/api/packs` ask often).
- **The memory with a game being played and while maps are built** (the ticket's own open items), and
  how far one game loaded sits from the 100 MB target, and what the figure with no game should be.
- **Starting costs:** the start's 6.5 s of processor time. Describing each plugin at the start still
  runs its file. A description saved on disk, keyed by plugin version, the file's sha256 and the core's
  version, and read back through the same schemas, would skip it; it is not in this design because it is
  a cache of plugin output the core would trust across starts (see the questions). Measure first how
  much of the 6.5 s is the plugins' files.
- **An open while a game is polled:** the stall a one-file plugin's open puts on a running game's polls
  (the figures above are for a quiet machine; the PC is busy with an emulator).
- **The idle figure:** how often, in a day of play, a plugin is reopened at 5 minutes (log each open with
  its reason while the first builds are in test).

## What could go wrong

- **A reopen is slower than today's first moment,** up to 0.9 s on a laptop, once, on the daemon's
  thread; kept short by PLUGINLOAD-07 and by the idle time.
- **A plugin that is fine open and broken described** (or the other way) is a new kind of fault: the
  install check opens each plugin (GAMECODE-22) so the first open of every plugin has already passed.
- **Memory returned late:** the figure of PLUGINLOAD-18 may flicker if collection is late; the test
  forces a collection before it reads, and the judge says so.

## Questions for the lead

Each is one question, with my pick; the numbers in PLUGINLOAD-13, 14 and 18 are the maintainer's.

1. **Keep a description on disk to skip running every plugin's file at the start?** It would cut the
   start's processor time (6.5 s) and the peak, and GAMECODE-07 makes it free for plugins by game. It
   caches plugin output across starts. My pick: **no, not in these steps**; build 1 to 6, measure how
   much of the start is the plugins' files, and ask again with the figure.
2. **Keep packs as compressed bytes (PLUGINLOAD-03) or drop them and reopen the plugin for a pack?**
   Bytes cost memory but never open; dropping saves more and makes every Ref and Map ask an open. My
   pick: **bytes**, as GAMECODE-14 already says.
3. **Is a worker for each sandbox the fallback if memory is not returned?** My pick: **yes, but only
   after step 2 shows it is needed**, and as a design of its own.
4. **Is an open allowed to stall a running game's polls by up to one open's time?** My pick: **yes**
   (PLUGINLOAD-07), since it needs a page's view and no state; the alternative is to refuse opens while
   any game is attached, which would show no views for a second plugin.
