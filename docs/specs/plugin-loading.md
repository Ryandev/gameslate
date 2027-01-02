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

- **PLUGINLOAD-01** A plugin is in one of three states: **described** (a description, no
  sandbox), **open** (a sandbox that answers calls) and **closing** (a sandbox being freed, which
  answers nothing). The moves, and only these: described to open when the core opens it for a reason of
  PLUGINLOAD-05; open to closing 30 seconds after its session ends (PLUGINLOAD-11), or when the plugin is
  reloaded or removed (at once when nothing needs it, else when its last session ends: a reload keeps
  the sandbox of a plugin it keeps, and a running game's session goes on); closing to described when the
  sandbox is freed; open to described never skips closing. With no game running, no plugin is open. A
  plugin the player hid or one refused has no state: it is not loaded. The state is the
  open one a reader's session runs in; the load's own sandbox is gone once the plugin is described (PLUGINLOAD-02).
  Held by: `engine-opener.test.ts`, a table over the state machine with an injected clock, one row per
  move and one per move that must be refused (opening a closing one asks it to finish first, closing an
  attached one is refused), and the reload rows (kept, replaced, removed).
- **PLUGINLOAD-02** At the start, and on a reload, each plugin is described once, one after
  another, and its sandbox is closed at once; a plugin whose folder and manifest are unchanged keeps
  its description and, if it is open for an attached game, its sandbox (the rule `reusable` has today,
  `loader.ts:179`, and GAMECODE-09's test "a reload keeps the plugin a game runs on"). A launch wrapper's too, which opens the
  plugin of the game it found as the daemon does; when it can't, it reads an updated plugin again (GAMECODE-13)
  or says so on the screens until it can. *Not built: a plugin by game keeps the engine its games' packs are
  asked in (GAMECODE-09), since a page may ask for one; none of the released plugins is one yet.* Measured
  (2027-01-01, the 14 released plugins, after a collection): 318 MB resident, where each plugin's engine kept was
  635 MB and one shared engine 552 MB; with GameCube open 355 MB; a launch wrapper 316 MB, with PlayStation open 408 MB. Held by: `load-engines.test.ts`, which holds
  each engine's memory only weakly: none is left after a load, and a reload makes one for the changed plugin
  alone; `wrapper-opener.test.ts`, no engine until the game is found, an update read again, and the line said once.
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
  that opens nothing (`openStep`, `attach/open-step.ts`). **The emulator reader on Windows
  (`process-attach.ts`) is the one exception to the place of the memory, and only to that:** the program
  it matched is an emulator, which may hold another game or only a menu, so it first opens the emulator's
  memory and finds the named game's RAM in it (no code of the plugin runs on it: the platform's own
  search does), asks the gate, awaits the open, asks the gate and the process again, and only then makes
  the session. An emulator that does not hold the game opens nothing. What the order protects stays: no
  code of the plugin runs on memory the gate no longer allows, and a plugin is opened only for a game
  found running. It cannot be a call inside `createSession`: every reader already holds the game's
  memory before it calls it (`launch-wrapper.ts:394`, `direct-attach.ts:385`, `process-attach.ts:317`,
  `program-attach.ts:270`, `netcmd-memory.ts:198`), `sessionOn` calls it again on memory it holds
  (`sources/src/memory.ts:158` and 183), and it is synchronous while an engine's load is not. Never for
  a program that only matched the facts. The network-command reader's step comes once RetroArch has
  handed over the game, before its session is made (its memory is a socket, opened by the platform in
  `sources`, which cannot call the daemon). Held by: for each of the five readers, a test that records the
  calls in order (gate, opener, gate, `openMemory`, `createSession`; the emulator reader's is gate,
  `openMemory`, gate, opener, gate, `createSession`, and an emulator that holds no game asks the opener
  nothing), in `launch-wrapper-scan.test.ts`,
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
- **PLUGINLOAD-06** What a page gets, by the kind of ask: (a) a fact, the list, a pack, the
  catalogue: the answer at once from the description, no wait; (b) a game the manifest does not list:
  refused as today, opening nothing. Views (`describeState`, `statusStrip`, `timelines`) are computed
  only while a game is attached, from its state; **no views are kept after a game ends**: the saved state
  has co-op partners taken out (COOP-03) and the last live views may name them, and SHELL-23 shows none
  of it anyway. They come from the plugin where the opener has it open for that game; a view asked before it
  is open is no fault and answers nothing, and a wrapped game's are sent when its plugin opens, without waiting
  for its next state. Held by: `plugin-open-daemon.test.ts`, (a) and (b) with the opener's count 0, and a wrapped
  game that sends one state; `open-views.test.ts`, none before the game is read, its own while it is, none after.
- _PLUGINLOAD-07 (not built) An open is one at a time, on the daemon's thread (calls run there:
  `live-sandbox-core.ts` header). It happens before a game's memory is opened (PLUGINLOAD-04), so it
  stalls no poll of that game, and one in flight for a plugin is shared by whoever asks (measured 5 to
  55 ms with the pinned library for an engine, by the lead, 2026-12-31; a plugin's file adds its own
  time). Opens that would stack are queued, not run together. Held by: two opens asked at once run in
  turn; two asks for one plugin make one open._

## A plugin that fails to open (3)

- **PLUGINLOAD-08** A plugin that fails to open is loud (fail-loud.md). **Built:** the failure is
  remembered by plugin id and file hash (`RETRY_FAILED_OPEN_AFTER_MS`, the budget of PLUGINLOAD-21: an
  update to a good file does not wait out an old one's failure), tried again after 30 seconds (longer after one that ran out of time, PLUGINLOAD-37), and
  logged once for each reason (a changed reason is logged again); **from the third failure in a row
  (`FAILURES_BEFORE_NOTICE`) the player is told, in the core's words and never the plugin's**
  (security-design.md): a notice on the screens naming the plugin by its id, said again at each failure
  from the third on (a line that replaced it comes back), and taken back when the plugin opens well
  (whichever file failed before) or the reload removes the plugin. The description stays, so the lists still show the game. The core never falls back to the
  description's last state, or to an older version of the code, to seem fine. *Not built: a problem
  record of its own, and the game's page saying why. A record's `kind` says how the plugin's live code
  failed (REPORTS-10) and none says "the core refused to open it" (a changed file, a differing
  description); a new kind is an sdk release, and a record of `threw` for it would be untrue. The notice
  is the player's word until then.* Held by: `engine-opener.test.ts`, a plugin whose file changed since
  the start (GAMECODE-10) asked on an injected clock: no notice at two failures, one at the third, one
  log line for a reason across five, the notice taken back when it opens again, and an update of the
  file not held up by the old one's failure.
- **PLUGINLOAD-09** A failure at the start's description is what it is today: the plugin is
  refused and listed with its reason in the cog (GAMECODE-08). A close that throws is recorded as a
  problem and the sandbox's references are dropped all the same, so state returns to described; it never
  leaves a plugin "closing" for good, and never throws into the caller. The record says only that the
  plugin threw (kind `threw`, call `closeSession`): it has no field for the error's words. Held by:
  `engine-opener.test.ts`, a sandbox whose `dispose` throws: the state is described, one problem
  record, one log line, and the plugin opens again.
- **PLUGINLOAD-10** A sandbox the core switches off for breaking a limit (REPORTS-53) is not a
  close: its session ends and a restart is allowed as today, on the plugin's budget (GAMECODE-18);
  a close never spends or renews a restart. Held by: `engine-opener.test.ts`, ten clean opens and
  closes, then breaches: three get a fresh runtime each and the fourth waits, closed or not (the
  budget is the plugin's, kept by the opener, never made new by an open); `engine-reopen.test.ts`, the
  limits handed in are kept across opens.

## Closing (4)

- **PLUGINLOAD-11** (**the maintainer chooses the 30 seconds**: `CLOSE_AFTER_MS`, one constant, the
  lead's proposal) A sandbox is closed **30 seconds after its session ends** (a relaunch of the game, or
  an attach that dropped; for a wrapped game, when the daemon lets go of it as the game stops), and only
  when all of these hold: no reader holds a session of it, no call is running. A relaunch inside the 30
  seconds keeps the open sandbox. An open that makes no session (the program matched, the plugin
  declined) waits the same time, counted from the last ask for it. The time is on the monotonic clock
  (`monotonicMs`, testing.md "Time under load"; never `Date.now`) and read from one place. Why 30 s: a
  game that exits and starts again, and a reader's dropped attach that comes back, are inside it, and
  nothing else keeps an engine. No install check holds a sandbox: it frees its own at once
  (PLUGINLOAD-16). Held by: `engine-opener.test.ts`, on an injected clock, a plugin with an
  attached session for ten times the time stays open; the session ending starts the time; a new session
  at one millisecond short of the time keeps the same sandbox; a held wrapped game stays open until it
  is let go; `plugin-open-daemon.test.ts`, the daemon holds a wrapped game's plugin while it streams and
  lets go when it stops.
- **PLUGINLOAD-12** A close while a call is in flight, or a session being created, waits for
  it: the state is open until it ends. A game that starts as a sandbox is closing is not refused: the
  close finishes, then the opener opens it again (PLUGINLOAD-01). A reader that finds the sandbox
  closed since it asked gets no session that time and the opener opens it again for the next try; but
  **a reader's session keeps the engine open for as long as it lives**, whether or not the plugin has a
  session at that moment (`sessionOn` asks the route for `holdWhileRead` before its first try and lets
  go when the reading ends, or when the first try is declined), so a retry gap of up to 60 seconds
  (`MAX_REOPEN_GAP_MS`) never outlasts the 30 seconds and a plugin that declines for a minute is read
  again on the one engine. *Not built: only one game is loaded at a time (the maintainer's word
  is one game, not one plugin): a second game's open while another is attached waits for the first to
  close, which GAMECODE step 6 makes a game's and not a plugin's; waiting for a game that is still
  being played would never end, so it waits for that step.* Held by: `engine-opener.test.ts`, a close
  that falls due inside a session's creation waits and finds the session; an open that arrives while a
  close runs opens a new sandbox after it; a session asked after the close finds it opened again; two
  asks for one plugin make one engine; and through `sessionOn` on the loader's route, a plugin whose
  session died and that declines new ones for 60 seconds on a stepped clock is read again on one engine
  (it fails without the hold: with the engine closing between tries it was never read again), and
  `tests/plugin-close-memory.test.ts` returns the memory with the sessions polled too. A wrapped game's
  first-state hold goes to the ask still wanted: one that ends after the game stopped and started again
  lets go at once (`plugin-open-daemon.test.ts`).
- **PLUGINLOAD-13** **A close asks for a collection.** Measured by the lead (2026-12-31, the
  pinned library, Node 24, Linux, the process's own memory, five engines with 20 MB of data each): 111
  to 114 MB open; four closed and dropped, still 114 MB after 6 s idle; the same with a forced
  collection, 58 MB. The memory is given back, and an idle Node never does it by itself. After a close,
  the core collects once, when no game is attached, by a way that needs no flag on the command line:
  `v8.setFlagsFromString('--expose-gc')` and the `gc` of a `vm` context (`collect-garbage.ts`). It runs
  in the next turn of the event loop, not in the job that closed the engine (measured on the Mac,
  2026-12-31: collecting in that job left two engines of six, since V8 keeps a `WeakRef`'s target to the
  end of the job). A close with a game attached waits: the collection comes when the last game's session
  ends. No worker is needed. Held by: `tests/plugin-close-memory.test.ts`, which runs the daemon's
  opener as shipped in a child of plain `node`, **with no `--expose-gc`** (a test with the flag passes
  on nothing), opens six engines and closes them, and sees the process's own memory fall by their
  size; it fails with no collection and with the collection in the closing job;
  `engine-opener.test.ts`, one collection after a close with no game attached, none while one is.

## One memory for each sandbox (5, 6)

- **PLUGINLOAD-14** Every sandbox is made from an engine module of its own, so it has a
  WebAssembly memory of its own, and a close drops every reference to it so the memory can be freed:
  the module, its runtime, the memory object and anything that points at them (the views cache, the
  plugin's source objects handed to readers). The opener (`engine-opener.ts`) makes the engine; the
  loader's sources and packs route their sessions and views to it (`LoadOptions.route`), so neither runs in the
  load's own sandbox. **The loader makes one for each
  plugin too**, and lets go of it once the plugin is described (PLUGINLOAD-02); the asset code is asked its games in
  another, which goes at once, since an engine never shrinks. Measured (2027-01-01, the 14 released plugins, all
  kept loaded, after a collection): 552 MB resident with one shared engine, 637 MB with one each, and 774 MB had the asset
  code stayed in the same one; let go, PLUGINLOAD-02's figure. A launch wrapper gives each update it takes an engine of its own.
  Held by: `load-engines.test.ts`, which holds each engine's memory only weakly;
  `by-game-load.test.ts`, a wrapper's second update waits for its engine; `engine-opener.test.ts`, two open sandboxes whose `getWasmMemory()` are different
  objects, and an open after a close a third; `loader.test.ts`, with a route a loaded source makes its
  sessions through it; the test of PLUGINLOAD-13 (it fails with a shared engine).
- **PLUGINLOAD-15** What the sandbox library gives, as I read it in `quickjs-emscripten-core`'s
  types: `newQuickJSWASMModuleFromVariant` instantiates one module, and a module has one memory
  (`getWasmMemory(): WebAssembly.Memory`, `index.d.ts:1671`, 1928); runtimes made from it
  (`newRuntime`, line 1629) share that memory; the variant takes `wasmMemory` (line 1798), so a caller
  may hand in a `WebAssembly.Memory` with its own `maximum`. Mabel's `loadQuickJs`
  (`quickjs-node.ts`) builds a variant from the bytes on every call, so a call for each open is one
  memory each; it reads the `.wasm` file once and keeps the bytes. **Not kept: a compiled
  `WebAssembly.Module`**, since the variant takes bytes and an engine made in 5 ms in the first
  measurement. With `maxBytes` the memory is made here, 256 pages to start and a `maximum` of its own:
  `LIVE_ENGINE_MAX_BYTES`, 80 MB for now (PLUGINLOAD-35)
  (the runtime's heap is capped at 32 MB beside it); an asset job's engine is made with none. Held by:
  `engine-reopen.test.ts`, two calls give two memories, the file is read once, an engine with a
  maximum cannot grow past it and a guest filling its heap fails (`over-memory`) inside it.
- **PLUGINLOAD-25** A plugin's code that fills its memory is ended for it, whatever it fills it with: one guest may add at most twice its
  limit to its engine's memory (64 MB for a plugin, 32 MB for an open game), counted for each guest, since a shared engine holds others too.
  The engine's own limit refuses only a single piece that is too large, and too many pieces. So a load's time limit holds as well while it fills its memory,
  which it did for many seconds before. The fault is `over-memory`, also where no room is left for the engine to make its error.
  Held by: `guest-growth.test.ts` (long strings, byte arrays, small objects; the next guest of the same engine; an open game's smaller share). _(the lead, 2027-01-01)_
- **PLUGINLOAD-16** The installer's engine is made when an install check runs and let go after it,
  whatever the check found, so none is held between installs; a collection is asked for then
  (PLUGINLOAD-13). Held by: `load-engines.test.ts`, a plugin that can run and one that throws.
- **PLUGINLOAD-26** **The time limit of a load holds whatever the code does.** A plugin that hasn't ended
  half a second past the longest a load may take (PLUGINLOAD-34) as it is loaded, described, opened for a game or checked
  by the installer is stopped from outside its engine, and nothing runs in that engine again.
  - **Mabel starts**, now and at the next start: the plugin is refused with the reason a slow one has always
    had, which Settings shows, and every other plugin loads, before it and after.
  - **Asset code** is asked its games within its load's 10 seconds, not a build's 10 minutes.
  - **On a clock a test gives**, nothing is watched: the watch knows only real time.
  - Held by: `hanging-plugin.test.ts` (the loader, twice; the opener; the install check) and `load-watch.test.ts`.
    _(the lead, 2027-01-01)_
- **PLUGINLOAD-27** The core reads a value of the plugin's only within a call of it, so the call's time and
  memory hold for the reading too. There is one way in, and a read past it is refused as a fault of the core.
  Held by: `load-watch.test.ts`, what a file exposes read under the load's time and memory; nothing reached outside a call.
- **PLUGINLOAD-28** No WebAssembly module of a plugin runs while the plugin loads: not as its file runs, as it
  describes itself or as its asset code says its games. The call is refused and says to make it in the work that
  needs it. Measured (2027-01-01): none of the 14 released plugins makes one there. Held by: `load-watch.test.ts`,
  each way into a module, and that it runs in a call after the load.
- **PLUGINLOAD-29** Asset code asked only for its games, as its plugin loads, has a small memory limit of its own:
  64 MB (`ASSET_GAMES_MEMORY_BYTES`), not a build's. Measured (2027-01-01, the 14 released plugins): 24 MB at most.
  Held by: `load-watch.test.ts`, a build's limit as it was.
- **PLUGINLOAD-30** What a plugin describes is bounded before it is read, and **no plugin's refusal stops another
  from loading**. At most 8 million characters, 500,000 values and, for one
  pack, 200,000 faults made as it is checked (`DESCRIBED_LIMITS`; the most of a released plugin is 3.3 million,
  183,000 and 117,000), nothing more than 100 deep in the rest (35), 100 packs, 50 program names and 500 builds for a source, and a manifest of
  2 MB (36 KB). The reason names the first thing wrong and is cut at 500 characters. Held by: `described-too-much.test.ts`.
- **PLUGINLOAD-31** A plugin that ran out of stack keeps no engine once it is let go: its runtime can't be freed, and
  its memory goes with the engine. Held by: `load-engines.test.ts`. _(27 to 31: the lead, 2027-01-01)_
- **PLUGINLOAD-32** **The time limit of a live call holds whatever the code does**: a poll, the start and the end of a
  session and a pack's views are stopped from outside half a second past their 2 seconds by the clock, a poll's 3 (REPORTS-63; past their 250 ms until 2027-01-02), and nothing runs in that engine again.
  The limit is each call's own: a state that is read and shown may take one of each.
  - **The plugin is restarted once**, in a new engine, by the rule for a slow one (REPORTS-55), and the reading
    goes on. A second stop in the same game leaves it off until that game's reading ends, with the words a
    switched-off plugin has always had. An open that never ends is spaced out instead (PLUGINLOAD-37). A
    game that was never read is over once nobody has asked for it for 30 seconds; one a launch wrapper reads is being
    read until it ends, however long it stands still. Another version of the plugin owes nothing for the last.
  - **Only code that ran on counts towards "off"**: a stop in which Mabel's thread worked through all the time the
    call may work. A good poll that a busy PC holds up loses its engine too, but never its plugin: the waits of a slow
    one decide (REPORTS-55), at most 8 restarts in an hour.
  - **A plugin by game keeps the same rule under a launch wrapper**, where its open games share an engine: they
    all open again in a new one, and only the game whose code was stopped is counted. No reader is told "now" before
    that engine is there.
  - A stop skips the `finally` blocks of the core's own code inside the call, so nothing that outlives the engine
    is changed in there (`load-watch.ts`).
  - **Everything else goes on**: another game's plugin, the pack's own data and the page.
  - Measured on the gaming PC (2027-01-01), 1,000 polls of each in turn at 5 a second, no game or check running. Super
    Mario Sunshine: median 2.0 ms before and 2.2 after, the 99th in 100 3.9 and 4.9, the longest 6.3 and 6.6.
    Pikmin 2: 6.4 and 6.5, 13.4 and 15.1, 25.6 and 25.1. At the median the extra is the watch
    itself, which takes 0.15 ms round nothing at all; at the 99th it explains 0.4 to 0.5 ms of the 1 to 2.
  - Held by: `hanging-reading.test.ts`, through the readers' own session on the real clock, on both roads;
    `open-games-stopped.test.ts` and `engine-stops.test.ts`.
    _(the lead, 2027-01-01)_
- **PLUGINLOAD-33** **A plugin that couldn't be opened never replaces one that can.** The load and the installer's
  check run a plugin's live code in an engine with the memory an opening gives it, so one too large is refused
  there, with its memory as the reason, and an update's old version stays. Asset code is looked at in an engine of
  its own, and a launch wrapper's update is taken in the same two (`updateEngines`). A plugin by game is held by each game's own share. Held by: `live-limit.test.ts`. _(the lead, 2027-01-01)_
- **PLUGINLOAD-34** **A busy PC fails no good plugin.** The 8 seconds of each of a load's two steps (10 for asset code) are counted in the
  work of Mabel's own thread, so what other programs take of the PC isn't in them; 15 seconds of the wall's clock
  stand behind them. A poll is counted in work too since 2027-01-02 (REPORTS-63).
  - **8 and not 3, for a PC that is slow rather than busy.** Work grows too where cores are slow or shared. Running PlayStation's file
    (21 games) was the heaviest step of any plugin on 2027-01-01: 0.6 s of work on the gaming PC and 1.1 with every core taken; 1.8 on a laptop
    at a load of 13, and up to 2.5. A PC half as fast as that laptop would have refused all 21 games at every start, and no player could
    get past it. What a plugin may cost is held by `validate`, in steps and letters that are the same on every PC (TEMPLATE-34).
  - **What it costs:** code that never ends holds Mabel for 8 seconds of work, not 3, or nearly 16 when it ends the first step
    just in time and hangs in the second. An open of it is tried 7 times in the first hour and 4 in each after (PLUGINLOAD-37): about 56 seconds
    and then 32 when it hangs in the first step, 112 and 64 when in the second (with 3: 21 and 12, 42 and 24). A plugin restarted in a game
    (REPORTS-55), at most 8 times in an hour: 64 or 128 seconds. Code the engine can't interrupt costs what it did: 15.5 seconds each time.
  - Code the engine can interrupt is stopped after 8 seconds of work. Code it can't is stopped by the 15 seconds,
    at 15.5, for only they can stop it: each such plugin adds that to a start, once, since the rest of it isn't run.
  - **Mabel answers no page until every plugin is loaded** as it starts; while plugins are loaded again, it answers
    between two of them.
  - **The log names a plugin whose loading took over 3 seconds**, and how long it took, so a slow start can be explained.
  - A browser can't tell a thread's work, and the demo counts the time that passes, as before.
  - Held by: `load-watch.test.ts`, a load and a call of it that wait longer than they may work, and one that waits
    past the end; `hanging-plugin.test.ts`. _(the lead, 2027-01-01)_
- **PLUGINLOAD-35** **A plugin has 80 MB while its game is read, for now**, in place of 64. Decided (the maintainer,
  2027-01-01): "sure raise the limit to 80mb for now." **It comes down again once PlayStation has a file for each game**
  (#1249, #1428): with 21 games in one file it needs 64 MB to open; each of the other 13 released plugins needs 35 or less.
  - `mabel-plugin validate` refuses a plugin that takes more than 85% of it to open (68 MB), or of the heap in it
    (27 of 32 MB; 13 of 16 for a game's own file): reading the game takes memory too, and a plugin grows with each
    game. It says how much the plugin needs, the limit, and that a file for each game is the way out. The app itself
    takes such a plugin. Code that runs out of time there is told its time, never memory, and `validate` always ends.
  - Counted in memory and in work, not by the clock: the same on every machine. Held by: `load-room.test.ts`.
- **PLUGINLOAD-36** **Live code runs no WebAssembly module**, on a PC or in a browser. Live code runs on Mabel's own
  thread, where no watch is sure to end a module at its time. Asset code runs them as before. The call is refused
  with what to do instead, and `mabel-plugin validate` refuses a plugin whose live code names one of its modules,
  as the whole of a string: a name within a sentence, or within another file's name, is no call.
  Measured (2027-01-01): none of the 14 released plugins' live code names one.
  - **A compiled reader (#1299) first needs** live reading in a worker of its own, which can be ended from outside, or
    modules without bulk memory instructions.
  - Held by: `live-sandbox.test.ts`, each way into a module; `wasm-plugin.test.ts`, `validate`'s words. _(the lead, 2027-01-01)_
- **PLUGINLOAD-37** **An open that ran out of time is tried again less and less often.** It may have held Mabel for 15
  seconds (PLUGINLOAD-34), so each doubles the wait of PLUGINLOAD-08: 1 minute, 2, 4, up to 15. Any other failure
  waits 30 seconds as before, and makes no longer wait short. A launch wrapper's open of one game's file waits
  the same way once its engine was stopped. An open that works sets it back, and another version
  of the plugin owes nothing. The player is told at the second failure then,
  not the third. Held by: `open-failures.test.ts`, `hanging-plugin.test.ts`, `open-games-stopped.test.ts`.
- **PLUGINLOAD-38** **A wrapped game whose plugin failed to open has its views once it opens, without being started
  again.** The plugin is held from the game's first accepted state to its stop, open or not, and a state that wants
  views after the wait opens it again. Held by: `plugin-open-daemon.test.ts`.
- **PLUGINLOAD-39** **A plugin replaced while a wrapped game uses its views closes its old engine at once**: only a
  session still running on it keeps it (PLUGINLOAD-01). Its memory goes with the next collection, which the core asks
  for once no game is attached (PLUGINLOAD-13). Held by: `engine-opener.test.ts`. _(37 to 39: the security
  review, 2027-01-01)_
- **PLUGINLOAD-40** **An update that gives each game a file of its own, or takes it back, keeps a wrapped game's
  views**: the plugin is held for the game, whatever its files are. Held by: `engine-opener-by-game.test.ts`.
  _(the security review, 2027-01-01)_
- **PLUGINLOAD-41** **A Node too old to open a plugin is said in one line, before anything else can fail**: "Mabel
  needs Node 22.19 or newer; this is 22.14.0. Install Mabel again to get it." Opening one needs
  `process.threadCpuUsage`, which Node has since 22.19 and, in the 23 line, 23.9 (for that line the sentence names
  23.9). `engines` in `package.json` says the same.
  - The daemon and `extract-assets` stop there; `run` says the line and runs the game unread (PLUGINLOAD-42). The
    commands that load no plugin go on and say nothing.
  - It ends with the code the service isn't restarted after, 98 (LINUXINSTALL-38), also when the line can't be written.
  - Mabel's own downloads bring a Node that will do: this is for a Node someone put there by hand.
  - Held by: `tests/node-floor.test.ts`, `unread-run.test.ts`. _(#1513; the lead, 2027-01-01)_
- **PLUGINLOAD-42** **A player's game always starts under `mabel run`**, read or not.
  - Whatever in Mabel fails, in a timer too, is said in one line: "something in Mabel failed, so it may not read
    this game", and why. The game starts, read or not, and is never started twice. The command ends with the game,
    with its exit code.
  - A line that can't be written (a full disk, a log nobody reads) stops nothing.
  - The `mabel` command starts the game itself when Mabel's Node can't be started or its program is gone, for good
    or while an update swaps them.
  - With no game named it says how it is used, with its plugins broken too.
  - Not covered: a program file that is there and damaged, and a Mabel that hangs or is killed before the start.
- **PLUGINLOAD-43** **The installer's check of a plugin doesn't hold up the daemon's answers** (#1605). Measured by the
  lead's agent (2027-01-02, Linux, 12 cores, a first start with all 14 plugins): the daemon answered nothing for about 2 s
  at a time, 25 to 30 stalls over 300 ms, each one a single synchronous check of one plugin's code.
  - The check runs on a thread of its own, started from the daemon's entry file as a map build's is, so the daemon's own
    thread answers its pages while a plugin's code is opened. Held by: `install-check-worker.test.ts`, the turns of the
    daemon's loop that pass during one check of a real built plugin (none before, at least 10 after).
  - It gives what the check in the daemon's own thread gives, for a plugin that can run and for one that can't (same words).
    Held by: `install-check-worker.test.ts`.
  - The thread gets no more reach than the check had: the folder and the manifest of the plugin and the core's version go in;
    a reason, as text, and the log's lines come out, and nothing else. The same sandboxes and limits run in it.
    Held by: `install-check-worker.test.ts`, what the order and the reply hold.
- **PLUGINLOAD-44** **A thread that fails is a failed check, with a message, never a hang of the daemon.** One that throws,
  one that ends, and one that doesn't answer within its limit (`INSTALL_THREAD_LIMIT_MS`, the check's own 60 seconds and 30 more, stopped from outside, and the
  daemon goes on) each refuse the plugin's install with a line that says which. Held by: `install-check-worker.test.ts`.
- **PLUGINLOAD-45** **The reload's own open of a plugin runs on a thread too.** A reload opens each plugin (its live code's
  `describe`, its asset code's games, the registry and file checks), about 2 s of one stretch of the daemon's thread for the
  biggest plugin, so the reload that follows an install stalled the daemon's pages. It is done on a thread of the daemon's entry
  file, as the installer's check is, wherever the plugin's sessions go through the opener (`route`) and its games are not
  opened in the loading process (`gamesOpenHere`): the daemon. The start's load, `run` and the extractions open in their own
  thread, as before.
  - **What moves, and what stays.** The thread opens the plugin with the same `inspectPlugin`, sandboxes, limits and clock, and gives back
    plain data: what `describe` said as text, the asset code with its games and WebAssembly, the registry's games and manifests,
    the warnings and the problems the open met. It keeps no live sandbox: the opener makes its own engine for each session and
    each view (PLUGINLOAD-14), and the loader already replaced every function of the sandbox's packs and sources with the
    opener's (`describedModule` is those packs and sources with no sandbox behind them; each function that would call into the
    code refuses). A plugin by game keeps its `OpenGames` (the games, opened one at a time, running none of their code)
    in the daemon's thread: no code runs to make it.
  - Held by: `open-plugin-worker.test.ts`: the longest stretch the daemon's loop is held during the reload's open of a real plugin, as a share of
    the open's time (under a half with the thread, over a half without it: a share, not a count of turns, which a loaded machine moves); the plugins, packs, sources, asset games, registry, refusals and words a load gives, the same
    with the thread and without it, for a plugin that loads, one the core refuses, one whose code throws and one by game; the
    thread used only where the opener serves the sessions; the thread's order and reply read as data, with a refusal's words cut at 500.
- **PLUGINLOAD-46** **A thread that fails says nothing of the zip's bytes.** The installer marks a zip's hash as failed (PLUGINS-38) only
  for a verdict of the check about the bytes: a plugin's own code that threw, or a reason the core gave. A thread that could not
  start, died, timed out, or was cut off by a stop of the service leaves the hash unmarked and is said as another failure
  (`Mabel couldn't run its checks on it`), tried again at the next check. The mark written before the check (PLUGINS-40) holds no hash
  until the check has passed; a stop in the middle of the check settles with nothing recorded the first time (PLUGINLOAD-51 for the second).
  **The reload's open is the same:** a version the reload did not load because the thread that opens it failed (`openFailed`: a
  `ThreadFailure` in `threadOpener`, not a plugin's own throw or a refusal by its words) is said as the same failure and its hash
  left unmarked. Held by: `install-settle-late.test.ts`, each
  of the three failures, the stop of the service mid-check, a plugin's own fault still marking its hash, and the reload's open
  that failed as a thread (with a plugin that would not load still marking it); `open-plugin-worker.test.ts`, which failures of
  an open `threadOpener` names as the thread's.
- **PLUGINLOAD-47** **The daemon's entry runs plugin code on these threads.** The installer's `inspect` and the reload's `openPlugin`
  are the ones `pluginThreads` gives, and the entry's job dispatch starts the plugin thread for a request of either kind; the tests of the threads bundle an
  entry of their own and would stay green if the entry went back to running the code itself. Held by: `tests/plugin-threads-wired.test.ts`
  (the source of the entry, which fails when `cli.ts` goes back to the in-process check), and `plugin-threads.test.ts` (both functions
  go to one thread of the entry file, as its two kinds of request).
- **PLUGINLOAD-48** **The checks and opens share one thread.** A thread of the daemon's entry file costs about 165 ms before it can answer
  (each re-evaluates the 2.2 MB bundle), and a first start with all 14 plugins paid it twice for each: once for the installer's check and once
  for the reload's open. One long-lived thread (`PluginWorker`, `plugin-worker.ts`, its own side `plugin-worker-run.ts`) is started by the first
  request and serves every later one, so the start is paid once. Requests go to it one at a time, in the order they were made (one request is on
  it at once, the rest queue on the daemon's side); each carries an order read with a schema on the thread's side and is answered with a reply read
  with a schema on the daemon's, as before (500 characters of a failure's words at most, the same sandboxes, limits and clock, no new reach).
  Held by: `plugin-worker.test.ts` (one thread for requests made together and for later ones, answered in order with a request sent only when the
  one before it is answered; a check, an open and a check of real plugins on the bundled entry), `plugin-threads.test.ts`.
  - **Not done: the installer's verdict does not answer the reload's own open.** The verdict is `string | null` (a pass is `null`); what the open
    needs is what `describe` said, the asset code with its hash, games and WebAssembly, the registry's games and manifests, the warnings and the
    problem records the live code raised, none of which the check keeps. The check runs on the staged folder and the open on the installed one, and
    the open knows a folder and a manifest, not the zip's hash, which only the install record has. And the open of the plugin just installed is the
    only one a reload has to do (the others are kept from the load before, `reusable`), so at most one open is saved by an install, and none by a
    start that is no first start. Carrying all of an open in the check's reply to keep it in memory is a larger change than a verdict kept by hash.
- **PLUGINLOAD-49** **A thread that fails ends, and the next request starts another.** A thread that throws, ends, answers unreadably or
  doesn't answer within its limit (`INSTALL_THREAD_LIMIT_MS`, counted from when the request reaches it) fails the request it was on with the
  words of PLUGINLOAD-44 (a `ThreadFailure`, which says nothing of the zip's bytes, PLUGINLOAD-46) and is ended from outside; the requests
  queued behind it are answered by a new thread. A thread whose answer was unreadable is ended too, as what it holds can't be trusted. Held by:
  `plugin-worker.test.ts` (each of the four, and a request queued behind one that never answers), `install-check-worker.test.ts`,
  `open-plugin-worker.test.ts` (the words, as PLUGINLOAD-44 says them).
- **PLUGINLOAD-50** **The thread ends when it has been idle a minute.** A minute (`WORKER_IDLE_MS`) after its last request is answered and with no
  request waiting, the thread is ended and its memory given back; a request before then starts the minute over and is served by the same thread;
  one after it starts a new thread. It never keeps the daemon running. Held by: `plugin-worker.test.ts` (the minute counted on a clock of the
  test's own: stays at 59.999 s, ends at 60 s, not ended while a request waits).
- **PLUGINLOAD-51** **A check a stop cuts off is no verdict the first time, and is the second time for the same zip.** While a plugin's code
  is checked, the mark holds no hash (PLUGINLOAD-46), so a version whose check was always cut off by Mabel itself stopping was tried again at
  every start, with nothing said. Each check begun is counted by plugin, version and hash in `check-stops.json`, beside `installed.json`; a check that ends
  (its verdict, a thread that failed, the plugin's own fault) takes its count out, so what the next start finds is a check that was cut off. The
  first leaves the hash unmarked and nothing said; the second for the same hash records it as a load that stopped is (PLUGINS-39, the fixed words),
  and takes the count out. Another hash or version for the plugin starts the count over.
  - **A file of its own.** `installed.json` is read by every Mabel and a field added to it is in the way of a roll-back; this file is opened by
    none that doesn't know it. It is read with a schema and written whole (a temporary file renamed over it); one that is missing, over 64 KB, not
    JSON or of another shape counts nothing, and what is counted is nothing but this count. It keeps the newest 100 plugins.
  - Held by: `check-stops.test.ts` (the count, the restart of it by another hash or version, the end of a check, a damaged file, the bound);
    `install-settle-late.test.ts` (a first stop records nothing and says nothing, a second records with the fixed words, another hash starts over, a
    verdict or a pass takes the count out, a damaged file counts nothing, the mark keeps the fields an older Mabel reads).
- **PLUGINLOAD-52** **The plugin thread is given only the environment it uses.** It is started with `DEBUG`, `DEBUG_COLORS`, `NODE_ENV`,
  `TERM`, `COLORTERM`, `NO_COLOR` and `FORCE_COLOR` from the daemon's environment (`PLUGIN_WORKER_ENV`) and nothing else: a plugin's code
  runs in a sandbox that has none, and the rest of the daemon's environment (its tokens, folders and hosts) is of no use to a thread that
  opens plugins. Held by: `plugin-worker.test.ts` (an unrelated variable of the daemon is not in the thread's environment, one it reads is,
  and the real bundle still checks and opens a plugin with it).
  - On Linux: Windows has no launch wrapper, and `run` there says so (OSDIR-05).
  - Held by: `run-cli.test.ts`, `unread-run.test.ts`, `tests/node-floor.test.ts`, `tests/linux-install-command.test.ts`.
    _(#1513; the lead, 2027-01-01)_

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

- **PLUGINLOAD-21** **The cost of opens to a hostile plugin is bounded, across closes.** One
  `PluginLimits` for a plugin id and file hash is kept by the opener and asked before an engine is made
  (`restartWaitMs`: a plugin that broke a limit costs no engine until its restart is allowed), and
  handed to each sandbox it opens (`InspectOptions.limits`); before, the load path handed none on, so
  restarts, the read budget and a switch-off would have been renewed by each reopen. A plugin that opens
  and then declines the session is run again at every look (200 ms in the wrapper): the sandbox stays
  open while it is asked for, so that is one engine, and `sessionOn`'s doubling gap (`memory.ts`,
  `FIRST_REOPEN_GAP_MS` to `MAX_REOPEN_GAP_MS`) spaces the retries of a session the plugin
  declines. A plugin that fails to open is not tried again for 30 seconds
  (`RETRY_FAILED_OPEN_AFTER_MS`, the 30 seconds of PLUGINLOAD-08 until that is built): at most one
  engine in 30 seconds, not one for each look. The file's time and memory limits are the sandbox's (8 s
  of work a load step, 32 MB heap, the WebAssembly cap). Held by: `engine-opener.test.ts`, ten minutes of a plugin that
  opens and declines (one engine) and of one that fails to open (at most 21 in the ten minutes, one in
  each 30 seconds), on an injected clock, and a plugin switched off before a close is still switched
  off after it; `engine-reopen.test.ts`, the limits and their wait.
- **PLUGINLOAD-22** **A wrapped game.** Its session lives in the launch wrapper and the daemon
  only runs the views, so a welcome or `resync` from a screen that is not paired reaches that call. The
  daemon opens the plugin when it accepts that game's first state, after `gameBlocked` and `mayRead`
  (`openForFirstState`, `server.ts`); closes it when the game stops or the wrapper goes (PLUGINLOAD-11:
  today a stop only forgets the game, so a restart opens again, and nothing closes); and `viewsMessage`
  never opens. Held by: 1,000 welcomes and resyncs with the plugin closed: 0 opens; a first state from
  a blocked game: 0 opens; the first accepted state: one (`plugin-open-daemon.test.ts`).
- **PLUGINLOAD-23** **What a reopen checks, for a plugin of one file.** It uses the manifest
  held since the load (the one on disk must still be it); hashes `code` and every `wasm` and runs those
  same bytes; refuses when the hash of what `describe` said differs from the one the load kept
  (`InspectedPlugin.describedSha256`, a hash, since the description itself is not kept: step 3); and
  matches a game only by the kept facts. A plugin updated in between goes through the whole load check
  (GAMECODE-10) and is not reopened from the old description. The refusal is the failed open's kind
  only, `failed`, to the reader; the reason goes to the PC's log (PLUGINLOAD-08's page sentence and
  problem record are not built). Held by: `engine-reopen.test.ts` and `engine-opener.test.ts`, a reopen
  after a changed `code`, after a changed `wasm`, after a `describe` that differs (the first file) and
  after an update on disk: each refused, and an unchanged one reopened on the same bytes.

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
5. **The installer's engine** (PLUGINLOAD-16; built 2027-01-01).
6. **The limit and the check** (PLUGINLOAD-17, 18, 20, 24), with the figure of one game loaded; the
   figure for "no game" is set only once steps 1 to 3 are measured.

Steps 1 to 3 are for plugins of one file and need nothing of GAMECODE step 6. GAMECODE-19's rule for how
many games are open and this file's "one game" are one rule: the design shows it there, and the one that
builds second makes them one.

## Unknowns the first build must measure

- **How the daemon, as shipped, asks for a collection** with no `--expose-gc` (PLUGINLOAD-13). The close
  test runs the daemon as shipped, or it passes on nothing. If a collection does not return the memory
  in the shipped daemon, the fallback is a worker thread for each sandbox (freed with the thread): then
  stop and ask; the lead's measurement says it should not be needed. **Answered (step 2, a Mac, Node
  24, the daemon's opener as shipped with no flag):** six open engines hold 95.5 MB of the process's
  `external` memory (43.5 MB before, 139.0 MB open); closed, 43.0 MB after the collection, which must run
  in the turn after the close (in the closing job two engines of six stayed); with no collection, 0
  returned. Five engines with 120,000 strings each cost 5 to 6 ms apiece to make (27 ms in all), and
  V8's own heap (`heapUsed`) stayed at 10 MB throughout. No worker is needed.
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
