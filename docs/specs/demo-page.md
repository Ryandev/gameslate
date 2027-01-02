# The live demo page (GitHub Pages)

Freedoom running in the visitor's browser, with the real Mabel web app beside it, live. No
daemon, nothing to install (#24). The visitor sees what a phone beside a PC would show. Since
2026-12-19 (#86) it is the site's `demo/`; the site's root is the front page (`site.md`), held to
the same policy (SITE-04). The front page also plays it in place: `demo/?stage` shows only the game's
screen and the app, put where the page around it says (SITE-25, `stage.ts`).

Built in small slices; this file is written first and each slice turns its criteria from italic
(not built) to bold with its test.

## Decided (the maintainer)

- **The game is Freedoom (BSD) in Chocolate Doom built for WebAssembly** (`cloudflare/doom-wasm`,
  GPL-2) (2026-12-13, #24). Terra 2264 is parked.
- **The AI chat is off by default**, its suggested questions shown as examples; the visitor's own
  key would be required (2026-12-12, #24).
- A 2026-12-13 spike proved the read: the engine's WASM memory, pinned by the wasm's sha256, the
  plugin's real decoder, the real web app, a map built in the visitor's browser from the engine's
  WAD (about 0.5 s). RAM matched `idmypos` in Chromium and WebKit.

## Design calls made while building (2026-12-19, for the maintainer's review)

Each is the maintainer's to overturn; the reasons are here so it is cheap to.

- **One origin, the engine in a same-origin iframe.** Reading the player means reading the engine's
  `HEAPU8` from the page. A cross-origin frame can't be read (and `SharedArrayBuffer` needs
  response headers Pages can't send), so a separate origin would mean the engine posting copies of
  its memory, plus a second site to host. What the iframe buys is a separate document: the
  engine's globals, canvas and keyboard focus stay its own. What it doesn't buy is a thread: both
  share the main thread, as in the spike (35 tics/s held in WebKit; Chromium dipped only while
  screenshots read pixels back). A Worker with an OffscreenCanvas would give the engine its own
  thread; noted as a later option, not built (the page would then receive copies of memory, not
  read it). The page showed a tic readout until 2026-12-19; the maintainer asked for it to go (#86),
  so a slow device is not said on the page.
- **The web app is the page, not a second iframe.** It is the real build of `packages/web`, with an
  in-page transport instead of `/ws` (DEMO-01) and an in-page answer for each fetch the app makes
  (DEMO-03).
- **The seam is a transport, not a monkeypatched `WebSocket`.** `openLiveSocket` takes a
  `LiveTransport` (a WebSocket-shaped object); the app's own build still opens `/ws`. Why: the
  spike's patch of the global would also have caught any other socket on the page.
- **A fake line reports its own close, and the watchdog doesn't trust it to.** The 5.5 s silence
  watchdog closes a quiet transport and reconnects at once, whether or not that transport says it
  closed (DEMO-02). Why: during an engine stall the spike's fake socket was closed and nothing
  reconnected.
- **The plugin's live code runs in the SDK's QuickJS sandbox**, the same one the daemon uses,
  not in the page's own realm: it is hostile code (`security-design.md`). It gets `readMemory`
  and nothing else; the page serves `readMemory` from bounded slices of the engine's memory.
- **No fetch is left to `/api`.** The app's fetches are inventoried (below); each gets a static or
  in-page answer or a visible "not in the demo" state. Never a silent fallback.
- **The IWAD and the engine are fetched at build time and pinned by sha256**, never committed.
  Freedoom is BSD: the Pages site hosts it with `COPYING-freedoom.txt`. The doom-wasm build is GPL-2:
  the site hosts the exact corresponding source beside the wasm (a tarball of the pinned commit,
  the patch, the build scripts, the generated `config.h`, the emscripten version and the emsdk
  commit), not a link to upstream, so the offer stands if the upstream repository goes (the source
  offer, DEMO-10).
- **No request leaves the page's origin, no analytics, no fonts or scripts from a CDN.** Pages
  can't send headers, so the page carries a `<meta>` CSP of `default-src 'self'` (with
  `'wasm-unsafe-eval'` for the engine and QuickJS), and a build check fails on any other origin in
  the built files (DEMO-08). A `<meta>` CSP covers only its own document, so every document the
  site serves, the engine frame's included, carries it as the first element of its `<head>`
  (DEMO-08). It does not limit navigation (`top.location`, `window.open`), and Pages can't send
  `frame-ancestors`, so anyone may frame the page: both are accepted, since the page holds nothing
  to steal (see the next call).
- **The shared github.io origin was accepted, with nothing stored on it.** _(Since 2027-01-01 the site has a domain of its
  own, SITE-57, which ends the sharing; what follows holds for the address before it.)_ A project site lives at
  `<owner>.github.io/mabel/`, an origin shared with every other Pages site of the account (and
  the root user site): `localStorage`, IndexedDB, and the CSP's `'self'` are shared with them, and
  the root site could register a service worker over the demo. The page therefore stores nothing
  secret: the AI chat is off and its key field is hidden, so no key is ever typed or kept (DEMO-06).
  The alternative, a dedicated org or custom domain, is the maintainer's to choose before Pages is
  turned on; nothing here needs it.

## Order of slices

The Pages workflow (DEMO-11) does not deploy before the notices (DEMO-10) are in the build: until
then `dist-demo` holds only the recording's route bodies, not the licence files, and nothing is
published. The page check (`tools/ui-check-demo-page.mjs`) runs on every pull request in `ci.yml`
(without the engine) as well as before a deploy, served below a folder as Pages serves it.

Pages is not turned on before DEMO-06 (the chat's key field hidden): a key pasted into the chat
settings would be stored on the shared github.io origin.

## Doom facts in the demo's code

`packages/web/src/demo` names Freedoom, Chocolate Doom, E1M1 and
the content note ("Contains violence: Freedoom is a Doom-style shooter", `EnginePane.tsx`). The page is a Doom demo by decision (2026-12-13),
so a demo-only entry may know the one game it shows; nothing outside `src/demo/` does, and the
real app's code stays game-agnostic. Recorded as a design call; moving them into `engine.json`
would only move the names.

## Fields that leave the browser

None. The page sends nothing: not the position, not the state, not a counter. The live state goes
from the engine's memory to the app inside the page. The one outbound path in the app that could
take data away is the AI chat's request to a model provider. In the demo it sends nothing: the page's
`fetch` refuses every origin but its own (DEMO-15), and the demo build hides Settings, Chat AI's key
field, so no key is ever stored on the shared origin (DEMO-06). No field, to no receiver.

## Threat cases

- **A hostile plugin build** (the plugin is third-party code): runs in QuickJS with memory and time
  limits, no host functions beyond `readMemory`, pinned by the hash the registry names (DEMO-05).
- **A hostile or swapped engine frame** (same origin, so it has its own `fetch`, `XMLHttpRequest`,
  `WebSocket` and `sendBeacon`, and can read the page's storage): the frame's own CSP `<meta>`
  (DEMO-08), and the engine's JS glue is pinned by sha256 beside the wasm (DEMO-04).
- **A hostile plugin's asset code in the map Worker**: runs in the same QuickJS sandbox the daemon
  uses, with the game's files as its only input, in a Worker the page stops after 180 s. A Worker
  takes its policy from its own response's headers, not the page's `<meta>` CSP, which Pages can't
  set, so the Worker is not under the CSP: the sandbox is the boundary, and it has no host function
  that reaches the network.
- **The page and the engine are one page, and the GPL**: the app reaches into the engine's frame,
  reads its memory and calls the one function the patch adds (`gs_mobj_thinker`), and the plugin
  walks the engine's own data structures. The FSF treats calls into another module's functions
  plus shared internal structures as grounds for one work, and whether this page is one is a
  judgment the notice does not pretend to settle. So the source offer says it plainly: Mabel's
  code is GPL-3.0-or-later (the maintainer, 2026-12-27) and the plugin's is under its repository's
  licence, both of which go with the engine's "version 2 or later", and to the extent the page is one
  work with the engine it is distributed under GPL-3.0-or-later as a whole. A few of the engine's
  files state no licence version of their own (`net_websockets.c`, `icon.c` and `debug.h` among them):
  GPL-2's section 9 lets a recipient choose any version when the program names none, but whether that
  is how to read a file that is silent in a tree that says "version 2 or later" is not settled here.
  The source of the engine **and of
  the page's own code** (this repository and the plugin, at their exact commits) is served beside
  it, and the licences of what is bundled are checked (`yarn audit:deps`). The maintainer settles
  the question if it is doubted. Narrowing the coupling (writing the thinker's table index into
  `engine.json` and dropping the call) is open.
- **A wrong engine build**: the page refuses to read memory unless the wasm's sha256 is the one
  the plugin's offsets were verified against (DEMO-04), per `fail-loud.md` (an unknown build is
  never guessed at).
- **A different WAD**: the visitor can't load one; the page serves only the pinned IWAD.
- **A request to a third party** (a CDN, a font, an analytics script): blocked by the CSP and
  caught at build (DEMO-08).
- **A message from another window**: the page ignores `postMessage` from anywhere but its own
  engine frame's origin and window (DEMO-09).

## Criteria

- **DEMO-01** The app can take its live state from an in-page source instead of the PC's `/ws`:
  given one, it opens that and never the page's own `/ws`.
- **DEMO-02** An in-page source that goes quiet is closed and reopened (the 5.5 s silence watchdog
  reconnects it even if it never reports its own close), and a close reported twice reconnects once.
- **DEMO-03** The demo build answers every read the app makes of the PC from the page itself (the
  pack, the registry, the demo's plugin and the maps, recorded from the real daemon at build time);
  a path the demo has no answer for, and every write, is answered 501 "not in the demo", never an
  empty success.
- **DEMO-15** The demo page's own `fetch` (the app's) refuses a request to any other origin: nothing
  is sent by the app. The engine frame has its own `fetch` and is held by its CSP instead (DEMO-08).
- **DEMO-16** The demo opens with the recorded session (state and pack views; the map once it is
  built in the browser, DEMO-37), and its line heartbeats, so the silence watchdog never drops it.
- **DEMO-17** A picture of the PC's files loads from the snapshot's own bytes (`<img>` doesn't go
  through `fetch`); one the snapshot lacks is said and left broken, not sent anywhere.
- **DEMO-18** The recording is refused if it names the build computer, its user as a path segment,
  or any absolute folder of the machine; it lists only the demo's plugin, and is refused when the
  daemon's own folders, refusals or errors are in it (it is published on a public page). Nothing is
  written when it is refused.
- **DEMO-19** A build without an engine says so on the page and shows no frame; an engine description that is malformed, or a failed read of it, is shown as broken, never as absent.
- **DEMO-21** While the map is built in the visitor's browser (a Worker the page can stop, over
  the game's WAD and the plugin's own asset code, no more than 180 s) the Map says it is building
  the map (MAP-45), its count in the cog's bar (DEMO-36, MAP-53, NOTICE-01). A Worker that fails, replies out of
  shape or runs out of time is said on the Map (the build's job fails with the reason) and its
  step in the loading list fails, while the rest of the app runs on; a place whose part fails is
  said on its own and leaves the others (DEMO-55), and the map is built a place at a time
  (DEMO-51), not all at once. (Until 2026-12-20 a failed build was shown in the whole app's place, #94.) Pictures are
  stored PNG (no deflate in the page); WebP is not built in the demo.
- **DEMO-22** The engine is built from source pinned by full commit (emsdk, doom-wasm) with
  Emscripten 3.1.74, twice from an empty cache, and the build fails unless both builds are the
  same bytes (wasm and JS glue) and are the pinned ones (`tools/demo-engine/PINNED`: a changed
  engine is a visible edit of it); neither holds a path of the build machine (the build's own
  folders, the home, the toolchain's, or any `/tmp` path but the fixed one SDL records). The
  toolchain's downloads carry no hash of their own: a toolchain that builds anything but the
  pinned bytes is refused. The Pages build runs the engine in a job of its own with read
  permission only and hands only the engine's files on, which the page job checks against
  `PINNED` again; a pull request that touches the build runs it (`engine.yml`). The engine's
  notices ship with it: the upstream source tarball at the pinned commit, the patch (marked as
  GPL, each change dated), the build scripts, `config.h`, the emsdk commit, the engine's own
  `COPYING`, `AUTHORS` and `README`, and the licence of each library built in.
- **DEMO-20** The extraction core a page imports (`@mabelguide/sdk/assets-core`: the sandboxes for
  asset code and for live code, the writer, the memory store, `extractToStore`) reaches no Node module, so the daemon and the
  browser run one copy of the sandbox, its budgets and its read checks, not two that drift. Plugin
  WebAssembly runs only where a watchdog can stop a runaway module (Node's); a host without one
  refuses it, loudly.
- **DEMO-04** The page refuses an engine whose wasm sha256 or JS glue sha256 is not the pinned
  one (`engineBuild.ts`, which a test holds equal to `tools/demo-engine/PINNED`): the description
  must name both and the two files the page fetches must hash to them. A refused engine gets no
  frame and the page says why. This is a consistency check of what the site serves, not a
  boundary against whoever can change the site (they can change the app too); the engine job
  fails when its build is not the pin, and the Pages build takes the frame's own files (its page
  with the policy, `shell.js`, `shell.css`) from the checkout, never from the engine job; the rest is DEMO-45.
- **DEMO-05** What the plugin's live code is given of the engine is `EngineMemory`: reads are
  bounded (whole numbers, inside the memory, at most 1 MiB), are copies the plugin cannot write
  through, and a global's address is the build's own (`engine.json`'s `symbols`, from the link
  map), never found by scanning.
- **DEMO-06** The AI chat is off: the chat panel and Settings → Chat AI say so and offer no
  question box, no suggested questions, no setup links and no field for a key, so no key is ever
  stored on the shared origin; the app's ask buttons (inventory, missions, the map) post nothing either. Nothing else in the app changes; outside the demo page the chat is as it was.
- **DEMO-80** Every page of the app is drawn here as on the PC, Settings and the pages inside it too: both entries take the app's
  sheets from one file (`app-styles.ts`), and the only other sheet is the demo's own. This page keeps the cog (DEMO-06 says
  what Chat AI tells there); only the front page's stage has none (SITE-25). Why: the demo's own list lacked seven sheets,
  so Settings was a list of bare links on a phone and a tablet. Found 2026-12-31.
- **DEMO-24** The page links how to install Mabel (in the hero) and the latest release (in the footer). A film slot
  (`hero/hero.mp4`, from `MABEL_HERO_VIDEO` at build) appears only when the build has one, with
  no autoplay and no preload, and the page's data says whether there is one so no request is made to find out; a build without one shows no slot, as it is built until a film is
  supplied.
- **DEMO-23** The plugin's live code runs in the SDK's QuickJS sandbox (the node-free
  `live-sandbox-core`, the code the daemon runs) over `EngineMemory`, and its state and views reach
  the app on the live line as the daemon would send them: a whole state first, then patches of
  what changed (as the daemon's `diffGameState` makes them), nothing when nothing did. A build
  whose plugin has no live code keeps the recording, and the page says so; a start that fails, a
  guest switched off for breaking a limit (while it is off, DEMO-76), views that cannot be read, and an engine that was
  aborted each say why on the page (the status line), and a plugin that cannot start yet because
  the engine has not set up what it reads is asked again for 20 s before that is said. Where the plugin build comes from: the released plugin has no reader for the
  engine yet, so the Pages build takes the plugin from a **pinned commit** of its repository
  (`tools/demo-plugin/COMMIT`, a full sha that must be on the plugin repository's main, so a
  commit reached through a fork is refused): a job of its own, with read permission only, checks
  that commit out (no secret), builds it with the repository's own `yarn build` and hands on four
  files (`live.js`, `assets.js`, its two licence files) and the source tarball (pinned by the
  sha256 of its tar, which no gzip version changes), which the page job checks against
  `tools/demo-plugin/PINNED` before `build:demo` copies them into the site
  (`MABEL_DEMO_PLUGIN_DIR`). A commit that is not on its main fails the build at that check, loudly.
  The page check of this criterion (the live line reads the running engine) runs only where the
  engine and this plugin are built, which is `pages.yml` (main, or run by hand from a branch with
  `workflow_dispatch`): pull-request CI builds neither, so it is not held there (#75). What a pull
  request does hold is the pieces (`liveWiring.test.ts`, `liveRunner.test.ts`, `liveEngine.test.tsx`). That is a build-time fetch;
  the visitor's browser makes no request beyond its own origin. Moving the pin to a release is a
  one-line change once the maintainer has published and pinned one.
- **DEMO-76** The live reading recovers by itself as the PC app's does. The sandbox's time limit is
  kept on a clock, so a busy computer alone can break it: the plugin then gets a fresh runtime
  within the sandbox's own restart budget (`packages/sdk/src/host/restart-budget.ts`: the first at once,
  the next after 30 s, then twice as long each time) and the app goes on following the game. The
  page says the reading stopped only while it is stopped: not for an overrun the very next poll
  mends, and no more once a reading arrives. A plugin that breaks its limits every time stays
  reported. A first start that runs out of time is tried once more, then said. _(2026-12-29:
  a visitor's busy computer broke the limit once and the demo said for good that the reading had stopped.)_
- **DEMO-79** One reading may take up to 1.5 s on this page, where the PC's app allows 250 ms: the page runs one pinned plugin of
  our own in the visitor's browser, so a computer that is only busy goes on being followed. One that takes longer is DEMO-76's.
  _(2026-12-30, #1216: on a laptop with other work, 5 readings of 175 went over 250 ms, the longest 1,655, and the map stopped for good.)_
- **DEMO-07** The plugin's own asset code can build a place's map from the engine's WAD with no
  disk: the files it would write to the PC's folder are written to memory instead, the same
  files, under the same read limits, built by the same holding of assets that wait on another
  and the same renewal of a sandbox that switched itself off as the daemon's job; the same files as a
  run on disk with the real Doom extractor on Freedoom 1 are checked in CI from the Freedoom 1 the demo
  build fetched by sha256 (`MABEL_FREEDOOM1_WAD`; a run without it skips that one test, but `yarn ui:demo` never runs without it, DEMO-57). DEMO-07 builds the first map only, the one the committed fixture holds; the whole run's failures are DEMO-51's, and a whole run is not compared with a run on disk. _Not built yet: the Worker._
- **DEMO-43** The check of the real Doom extractor (DEMO-07) runs on the plugin `plugins.lock.json` pins: when `dist/plugins/idtech1` is another version (a checkout that pulled a new pin and has not run `yarn build`), it fails naming both versions and "run yarn build first", not on a fixture mismatch. Found 2026-12-20, #155.
- **DEMO-08** No request leaves the demo page's origin, and every document the site serves (the page and the engine frame) carries a CSP `<meta>` allowing only its own origin, as the first element of its `<head>`; the page's own policy refuses nothing: checked in a browser at a laptop and a phone width.
- **DEMO-09** The page acts on a message only from its own engine frame (window and origin), and only the shapes it knows (the tic rate, the keyboard focus, that the engine stopped, and its ask for a game file, DEMO-35); the frame acts on one only from its own page (start a game, sound on or off, the game file it asked for).
- **DEMO-10** The page links the Freedoom BSD notice with its credits, the GPL-2 text and the engine's source offer, and Mabel's own licence, and the build serves them, with the Freedoom credits the notice refers to and the plugin's own third-party licences and notices (its asset code is served on the page) and the QuickJS sandbox's licence (quickjs-emscripten and QuickJS, which the page ships).
- **DEMO-11** The Pages workflow deploys from main only: the deploy job's `if`, and the `github-pages` environment, which allows only `main` (that policy is the real guard and lives in Settings, not in the repo). It runs again when a release has come out (SITE-52): of the Release workflow's runs, only a pushed `v*` tag's that passed goes on, always on `main`'s code. A manual run from any branch builds and checks the page without deploying, in a concurrency group of its own (it never cancels main's waiting deploy). Read-only permissions by default (the deploy job alone adds Pages), every action pinned by sha, and no secrets. A failed page check uploads what the page showed (a picture, its markup, console and Worker trail) from the folder the check writes to, kept 14 days.
- **DEMO-13** The game and the app read as one picture (the maintainer, 2026-12-19, #86: "I need both views to be closer to each other"): under a short header, the game (Freedoom in a framed 4:3 stage, with Start playing, Sound and the keyboard hint under it) and the companion app in a device frame stand side by side from 1180 px wide, the app's frame level with the game, at most 48 px from it and at least 560 px wide (the app's narrow rules start at 600 px); narrower, they are stacked with the game first and the app right under its controls (at most 110 px between), as wide as a tablet (781 px and up) where the window allows and the window's width but for the page's edge on a phone, where the app's frame starts in the first screen. The app fills its frame's screen, and the page scrolls. The frame is a bezel round the app, the thin one up to 880 px (an iPad in portrait). The map's place card and all its buttons fit inside the frame at 390 px (#85); its tool row is one row there (MAP-44). At 390 px nothing runs off the side: the page is no wider than the window and the frame's right edge is inside it (#707: it was 426 px wide). The app's own layout follows the window (its media queries), and its text keeps its own size and spacing, not the page's. Replaces the centred column of #84.
- **DEMO-26** The header is short, so the views start right under it: one line on what the page shows ("Play the game, watch the app follow it"), a sentence saying Freedoom runs in the browser and the Mabel app beside it reads it (left out on a phone), and the install link, 44 px tall. No steps and no second button. Nothing on it is a claim about the game beyond what the page shows (2026-12-19, #86: the selling moves to its own page).
- **DEMO-27** The page opens straight onto the map: the app's first-open spoiler question is answered for
  the demo's game (everything shown, the level a demo should show) before the app starts, unless the
  visitor has already chosen. Found on the first run of the page check on a Linux runner (Pages run
  50513220405): the question hides the whole page body until answered, so the map never drew.
- **DEMO-28** A short, plain note above the game says it contains violence and what the game is: "Contains violence: Freedoom is a Doom-style shooter." It claims no rating: nobody publishes one for Freedoom. Not "cartoon violence", which reads as a rating and undersells a shooter _(the maintainer, 2026-12-20)_. Nothing to click through: the game is there at once.
- **DEMO-32** The demo has a loading list of its real steps (#86, amended 2026-12-20, #94: "theres no loading, no progress here"): download the game engine (its WebAssembly and script, read and checked against the pin; "not in this build" without one), download the game's files (the WAD), start the game engine (through at the frame's first report; failed for a refused or broken engine, one that stops, or a game file the page could not give it), download the plugin's sandbox (QuickJS) and connect the app to the game (through at the app's first live reading, "showing a recording" when the build has no live code or no engine to read, failed when the reading stops). Each step is ticked as it really finishes, and a step under way that has something to count has a bar of it (its count said once, where the thing is: on the game's stage for its files, on the Map for its build, #94's UI review): bytes read of the size the build measured for a download (DEMO-34); the map's build is not a step of the list (DEMO-44), its parts built of the run's total are shown only in the app (DEMO-36). Above them a `role=progressbar` of 0 to 5 has the steps through as its value and "N of 5 steps done" as its text, its fill counting the steps under way by how far each is, so it moves through a long download, and the one live message names what is going on and changes only when a step does (never with a byte count). The list is a panel of the page's own on top of the app's frame (DEMO-44), so all of it is in the first screen at 1440 by 900 (never under an outline or a skeleton), until all five are through; then it is gone and the live app has the whole frame. The status line under the game says "a recording" only once the page has chosen it. No percentage is invented.
- **DEMO-34** Each download the page makes shows its bytes as they arrive, read from the response's stream, against the file's size as the build measured it and wrote into the page's data (`sizes` in `demo-data.json`): the engine's WebAssembly and script (on the game's stage while the engine loads, and as a bar in the loading list), the game's files (on the stage until the engine runs, and as a bar in the list) and QuickJS (in the list). A download that stops partway, is refused, or arrives at another size than the build measured says "failed" on its row. Not the response's Content-Length: Pages sends the compressed length of a gzip-encoded body (measured 2026-12-20: 854,639 bytes for the 2,250,582-byte engine WebAssembly), which the decoded stream can't be measured against. A file the build wrote no size for is a build fault, said, never a bar that guesses. QuickJS is downloaded once by the page and handed to the map's Worker and the live reader, so each is fetched once.
- **DEMO-35** The game's WAD is downloaded once, by the page: the map's Worker gets a copy, and the engine's frame asks the page for it by name (`mabel-demo:need-file`) and is answered with its bytes (`mabel-demo:file`). The page answers only its own frame's window and origin, and only with a file of that name in its data; the frame takes the answer only from its own page and origin, only for the file it asked, only as bytes, and once. A file the page has not, or one whose download failed, fails the engine's step with the reason on the stage. Until 2026-12-20 the frame and the map each downloaded the 28.8 MB WAD.
- **DEMO-36** The map build says how far it is as it goes: once the plugin's asset code has listed what it builds and after each part (built or failed), the parts through of those taken on (DEMO-53), as the daemon's job counts them (`extractToStore`'s `onProgress`); its Worker posts each count to the page, checked against its shape. It builds the parts of the places the page asks for (DEMO-51, DEMO-52), and posts each part's files as it stores it (`extractToStore`'s `onStored`; MAP-52, amended 2026-12-20, #133), which the page answers as the PC would and says `assets:updated` for, so that place draws while the rest build; the count shows in the app's notification area (MAP-53).
- **DEMO-51** The demo builds a place's map when it is needed, not all of them (the maintainer, 2026-12-24, #385: "maps should be built when they're needed, not all up front"). The Worker keeps the plugin's sandbox and writer open for the visit, so what one part read is not read again for the next (`openExtraction`), and builds only the parts the page asks for by place: those that name it in their descriptor's `locations` (MAP-51), or name none and have its id (MAP-651). When one of them waits for an atlas or floorplan another part writes, the parts that name no place are built in the plugin's order, one at a time, until it is written or none is left (then it fails with why): its own needs come along and never another place. A part nobody asked for is never built (with Doom, the 36 levels of Freedoom 1 are 36 parts and the three others the first one waits on: the pictures, the bestiary and the atlas), one built is not built again, a place no part names builds nothing and is not a failure, and a plugin that names no places has all its parts built when a place is asked for that is no part's id either, since nothing says which one is the place's. _(Found 2026-12-24, #385, on Freedoom 1 with the pinned plugin 0.10.16: the part of the level on screen is held until the campaign's atlas is stored, so with the part first it is shown after 4 parts, not 1; and with the recording's level first while the engine's reels are on another, after 8.)_ The Demo page's check of MAP-52 follows it: a build of every level must draw the player's before it ends, and a build of the one place's parts may draw it with the last of them (`levelDrawnInTime`, 2026-12-27: Doom 0.10.21 names its places, so the page builds 4 parts and not 39).
- **DEMO-52** The page asks for a place when the app is shown it: the place the recording opens on once the Worker is ready, and each place the live reading enters (the visitor's, or the engine's own demo reels), the reading's `state:full` carrying a new `locationId`. A place asked for that is not built goes to the front of those waiting (as the app's queue does, #311); the part being built finishes; one that is built, being built or asked again builds once, and one asked for and left before its turn is still built (it was entered). No other place is built: the Map has no picker of its own, its place is the player's.
- **DEMO-53** The count (DEMO-36, MAP-53) is of what the page has asked for: parts through of the parts taken on (the place's own and those it waits for), growing as places are asked for, never of the plugin's whole list while most of it will not be built.
- **DEMO-54** While a place's parts build, the page's job is running, so the Map says "Building this level's map…" for a place with no map yet (MAP-45) and the cog's bar the count (MAP-53); each part that lands is the page's answers, and the page says `assets:updated` (MAP-52). When nothing is waiting the job is done and the recorded "built" answers stand; a read of the game's local assets the page has not built is a 404, as a PC's.
- **DEMO-55** A part that fails fails its place alone: the page says so on the Map ("The map could not be built: " and why, the job failed) while that place is the one asked for, the files already written stand, and every other place builds when asked; a place that failed is not built again by itself. A Worker that stops (out of time, an error it could not recover from, a reply that is not its own) fails the place being built and each later one with that reason, and the places already built stay. A Worker that cannot start fails the map's step in the loading list.
- **DEMO-56** A recording that opens on no place (no `state:full` with a `locationId`) is not left building nothing: when the page starts and the live reading has not said a place either, the page's job fails with "The recording does not say which level the player is in, so no map was built" and the map's step in the loading list fails (fail-loud), so the Map says why instead of "Getting the game's files ready…" for good, and the Worker is not opened. The first place the live reading then enters (DEMO-52) is built as any other and takes the failure away. _(Found 2026-12-24, #385, in review of the first version: the job stayed running at 0 of 0 with no message.)_
- **DEMO-57** The check of the real Doom extractor (DEMO-07) cannot be skipped where a plugin pin is made: a full `yarn ui:demo` (every game) first fetches Freedoom 1 by the sha256 of its release archive (`tools/freedoom-wad.mjs`, cached in `.cache/`) and runs DEMO-07's, DEMO-51's and DEMO-57's tests, here on the laptop even when the demo goes to the PC, once the machine is quiet and holding the full-check marker (`tools/wait-for-quiet.mjs`, which gives up after two hours, so a busy machine can wait twice, once here and once before the demo itself; the tests have no bound of their own), so several releases at once do not each run it beside another full check. The tests are picked by the filter `DEMO-07|DEMO-51|DEMO-57`, so the whole Doom run, which DEMO-51 builds, must have no failed map, and they run with `MABEL_FREEDOOM1_WAD` set and `MABEL_REQUIRE_FREEDOOM1=1`; with the requirement set a missing file or plugin build fails the test rather than skipping it, and a failed fetch fails the demo, naming why. A run over some games (`MABEL_DEMO_GAMES`) is not the pin's gate and skips it; nor is a demo sent to the gaming PC over unreleased builds that leave the extractor's plugin out (REMOTE-35). Found 2026-12-23, #288: idtech1 0.10.13 changed E1M1 and only CI, which set the file, saw it.
- **DEMO-58** A full `yarn ui:demo` also runs the checks that are a script of their own (`tools/ui-check-standalone.mjs`: the Map's bars, MAP-115 to MAP-122 (the boss row gone, MAP-300), MAP-130, MAP-131, `ui-check-map-bars.mjs`), after the games, and fails when one exits non-zero; each reads the built stylesheet and refuses one older than `styles.css`, naming `yarn build:web`. A script of that kind in `tools/` that the list leaves out fails a test, so a new one cannot be left running by hand only (#499). Not run with `MABEL_DEMO_GAMES`, which is a subset and not the gate. The place plate check (`ui-check-place-plate.mjs`, MAP-210) is in it. The Map's crowd check (`ui-check-map-crowd.mjs`, MAP-200) joins the list with #495. _Unrun: the first `yarn ui:demo` on the PC after this merges decides whether the bars check passes there._
- **DEMO-59** A `ui-check*.mjs` script counts as one that runs itself, and so must be listed (DEMO-58), however it starts: `await main();`, `void main();`, `main();` (a trailing `// note` allowed) or `main().catch(...)`, `.then(...)`, `.finally(...)` at the top level, or a script with no `main()` that ends in a top-level `process.exit(...)` (2026-12-27: the manual's and the floor marks' checks, which nothing had run). A line that merely mentions `main()` (indented, in a comment, an exported function) does not count (#568 item 1).
- **DEMO-60** A script in the standalone list (DEMO-58) that does not finish within its time limit (ten minutes unless told otherwise) is killed, and the run fails with a line naming the script and the limit; a hung Chromium cannot hang `yarn ui:demo` (#568 item 4).
- **DEMO-61** The Map bars check's offline page (`drawn()`) is bundled into a file of its own for each call and removed once loaded, never into one shared name (`drawn(dir)` takes the folder, so a test lists only its own), so a `yarn check` beside a `yarn ui:demo` cannot overwrite each other's bundle mid-load (#568 item 3).
- **DEMO-62** The standalone checks (DEMO-58) measure the newest `.css` in the build's assets, not whichever one a directory listing gives first, and refuse it only when that one is older than its source; with none they say so. Both scripts take it from `tools/ui-check-built-css.mjs` (#568 item 5).
- **DEMO-63** What `ui-check-demo.mjs` adds to its failures from the standalone checks comes from `standaloneFailures()`: nothing when `MABEL_DEMO_GAMES` names a subset, else what `runStandaloneChecks` returns, with a failing script's line passed through unchanged. The demo calls it once, unconditionally, at the top level of the file (#568 item 2).
- **DEMO-64** The UI checks' `openPanel` (SHELL-42) waits for what its click needs, not for a time:
  it clicks a tab only once the tab is rendered and live (not `aria-disabled`, SHELL-24, where a
  click is swallowed) and, for Inventory, Missions and Ref (the panels that show a loading notice), the pack has loaded (Map and Chat wait for the tab alone), then once, then waits for it to be current. A click
  made again only when the tab is seen live again, still not current and `retryMs` since the last
  click; never while it is disabled. One deadline, in monotonic time and an option (90 s unless
  given), ends all of it; a tab never live says "<name> tab never became enabled" with the tabs
  shown, the current tab and whether the pack loaded, and was never clicked; one live whose panel's
  pack never loaded says "<name> tab was live but not clicked: the pack never loaded"; one live but never
  current says "<name> tab didn't open" with the same and "tab live". _(#562, held by
  `tests/ui-check-nav.test.ts`; under a 50x slowed CPU the app was ready after the old 30 s deadline)_
- **DEMO-81** The UI checks read which tabs the bar has (`panelTabs`) only once it is live: until the game is,
  after every load, it holds all five greyed (SHELL-24), Chat with no AI set up too. A check that sets up an AI
  for a while (`withChat`) hands the page on only when its tabs are the game's own again. A bar that is never
  live fails, naming its tabs. _(2027-01-01: Doom's part listed Chat off a greyed bar after the AI was taken
  away, then waited 90 s for it; held by `tests/demo-ai.test.ts`)_
- **DEMO-82** No link on any page the UI checks open in their browsers is drawn in the browser's own link colour, as the
  page itself gives it for a link no sheet colours (light and dark differ): one whose sheet gives it none fails the
  run, by its words and its page. The scripts that draw markup of their own
  (DEMO-58) are not looked at, nor what a guide's own site draws in its frame.
- **DEMO-65** `tools/ui-checks-for-diff.mjs` names the standalone checks (DEMO-58) a diff touches: a check is named when a changed path is its own script or a file it loads, found by following the relative imports of the script (and `./packages/...` paths in the page it builds as text) through `.mjs`, `.ts` and `.tsx` files, however deep; a change to `tools/ui-check-standalone.mjs` or to the tool itself names every check; a change to none names none (#853). A stylesheet is not an import, so a change to `styles.css` alone names a check only where the script names that file; the full demo covers it.
- **DEMO-66** A step of the CI job `checks`, which `build-and-test` waits on (no new required check), runs, on a pull request, exactly the checks DEMO-65 names for the diff against its base, each as `node tools/<check>` after the web build, and fails the job when one exits non-zero or runs past its limit (DEMO-60); when the diff touches none it runs none (#853). WebKit and the system packages it needs are fetched only when a named check opens it (`--list-webkit`), since the package mirror has stalled runs (#1005).
- **DEMO-67** `ui-checks-for-diff.mjs` runs the checks through `runStandaloneChecks` (DEMO-60), the one runner `yarn ui:demo` uses, so a check is judged in CI by the rule it is judged by in the demo (#853).
- **DEMO-68** The list CI runs from is `STANDALONE_CHECKS` itself: a check script that runs itself and is not in that list fails `tests/ui-check-standalone.test.ts` (DEMO-58), so a new one cannot be added without being in the CI list (#853).
- **DEMO-69** `yarn ui:demo` runs in parts beside each other (#914): one per game, and one for what
  no game changes (the uninstall cover, a refused pairing link, the landing page, the .local offer),
  on the first game's demo. They share the build and the one WebKit (REMOTE-12); each has a demo
  daemon (its own, never another that answers on the port), a port taken as it starts and a
  Chromium, and the next starts when one ends. The run says how long each part took and how many
  checks were made, those of the parts a resumed run kept (REMOTE-36) included, and how many it kept.
- **DEMO-70** How many run at once is what the machine has room for: a part for every 4 threads and
  every 2.5 GB of free memory, 1 at least and 4 at most. `MABEL_DEMO_PARTS=<n>` decides instead
  (1: in turn, as before #914), and any other value is refused.
- **DEMO-71** The parts have one verdict, given once all have ended. A part that stops fails the
  run under its own name and the others still run; a check that fails names its game or the shell's
  part; a promise a check left behind is a failure too, never the end of the run, and is heard
  before the verdict when the closing browser rejects it; one failure anywhere writes no demo stamp.
- **DEMO-72** What the parts share is used by one at a time or not at all: the pages of the one WebKit
  share a clipboard, so a check holds it from its copy to its paste. A check's count of what it
  measured is its own; a module's count is only ever the whole run's. _(the first run in parts,
  2026-12-28: two parts pasted each other's report, and one's empty pages counted against another)_
- **DEMO-83** **`yarn ui:demo` opens every game of the plugins it is run for** (#1552): the builds
  `MABEL_LOCAL_PLUGINS` names, or, with none, the pinned plugins whose release isn't `origin/main`'s (on the gaming
  PC, whose copy of a run has no `origin/main`, the last commit's, so a pin already committed isn't opened there: its
  pull request's own run has `origin/main`, and a run on GitHub without it fails). With no such plugin it says so.
  `MABEL_DEMO_OPEN=all` opens every plugin's. Each game is opened once in Chromium and once in WebKit, at a phone's
  size, and every tab and sub-tab is pressed and all that is folded there opened, but for Chat, which no demo has: it
  comes with an AI set up. What fails the run, under the game's name: an error in the page's console; a request that
  fails, or is never answered (but for a file a plugin may leave out); a problem Mabel itself lists (a game's code
  that throws: no page shows it); a page with nothing on it under its title; a fold that won't open, or has nothing
  under it; a tab its pack offers and the bar lacks, or the other way round; views that never come; a game that can't
  be opened.
  **A game past its time** is opened again by itself, over a new Mabel, as a busy machine alone can break a time
  budget; a second time fails it. The games after it get a Mabel whose plugin never ran over: Mabel keeps one that did
  switched off for a while, and its pages are drawn without what its code would have said.
  **Its limit:** a released plugin carries no state of its games, so each is opened as one just begun: in play, at a
  place its map data names, its counters at 0 and nothing held. It shows that every page opens and draws. It doesn't
  show that a page is right, or that it draws with a full bag. Four Nintendo 64 games (`STATE_LACKS`) rightly throw at
  such a state, which lacks a skill, a mode or an event: they are opened without the views their code would have made,
  and the run says so. _(the lead, 2027-01-02: a run over a plugin of 21 games passed 10,429 checks and had opened
  none of them)_
- **DEMO-84** The run says for each of those plugins how many of its games were opened, of how many, and one
  none of whose games was opened fails it. It names each game's tabs. A game counts as opened once its views came. One opened
  twice, as it ran past its time, is named in its plugin's line, in a run that passes too.
- **DEMO-73** A demo on a checkout that isn't built stops at once, before it waits for the machine,
  naming what is missing and `yarn build`: the demo's daemon, the web app, or a pinned plugin whose
  folder isn't there or isn't its pinned release. One sent to the PC, which builds its own, needs only
  the Doom plugin here, for the extractor's check (DEMO-57). _(two runs lost to it, 2026-12-28)_
- **DEMO-85** A demo over some games (`MABEL_DEMO_GAMES`) stops at once, before it waits for the machine,
  when it names one no built plugin lists, naming it and the ids there are. _(2027-01-01: `oot` for
  `ship-of-harkinian` failed 20 minutes later, in checks that had nothing to do with it)_
- **DEMO-86** **`yarn ui:demo`, ended by SIGINT (Ctrl-C), SIGTERM or SIGHUP, leaves none of the daemons its game parts
  started** (#1620): each is stopped, its port freed and its temporary folder removed, and the run ends with the shell's
  code for the signal (130, 143, 129), never 0. It uses `tools/stop-on-signals.mjs`, as `pack-show` does (PACKSHOW-22),
  and the record a run on the gaming PC keeps (REMOTE-36) is closed before them (DEMO-92), with the same 143. A run not
  signalled does what it did. A test runs a stand-in tool that makes the same calls (`gameParts` with the real
  `startOpenDaemon`), kills it with each signal, and holds that no daemon, open port or folder is left.
- **DEMO-87** **`yarn demo`, ended by SIGINT, SIGTERM or SIGHUP, stops its daemon and removes its temporary folder**
  and ends with 130, 143 or 129 (it ended with 0 on SIGINT and SIGTERM, and did nothing on SIGHUP). A test runs the
  real script over a stand-in daemon and kills it with each signal.
- **DEMO-89** **A stop registered once the tool is stopping runs at once, and the exit waits for it; a second signal
  kills what a first one did not stop** (#1626). A daemon started as the signal came (the list of stops is taken once) was
  left. A stop that hangs held the tool for good, and a second Ctrl-C did nothing. A second signal runs the `force` each
  stop was registered with (SIGKILL by the recorded handle, and the daemon's folder removed) and ends the tool at once
  with the first signal's code (130, 143 or 129). A test holds each on `stopOnSignals` with a made-up target, and a real
  tool whose daemon ignores SIGTERM is ended by a second one, its daemon and folder gone.
- **DEMO-90** **`yarn ui:demo`'s game parts (the shell's and the main games) register the session they spawn with the
  run's signals the moment it is spawned** (#1626): killed, its session, daemon and temporary home are stopped, and the
  run ends with 130, 143 or 129 (`partMaker`, `tools/demo-part.mjs`). A test runs a part over the real `startDemo` and
  the real session script, kills it with SIGTERM once the daemon is up, and holds that none is left.
- **DEMO-91** **`yarn ui:demo` starts its browsers with none of Playwright's own signal handlers** (`withoutOwnSignals`):
  Playwright ended the tool on Ctrl-C, 0.2 s after it, with 130, before the daemon was stopped and its home removed. A
  test opens a real Chromium under a tool with a daemon, sends SIGINT, and holds that the daemon and home are gone.
- **DEMO-92** **A run's progress record is closed the moment the signal is heard, before any daemon is stopped**: a part
  that fails because its daemon was stopped is the stop's doing, and the record must stay one the run may resume from
  (REMOTE-36). A test stops a daemon that fails a part while stopping, and holds that the record lists no failure.
- **DEMO-93** **`tools/measure-daemon.mjs --each-plugin` registers each run it starts with its signals**: it no longer
  waits for a run in a block that no signal reaches; killed, it stops the run and ends with 130, 143 or 129, and starts
  no other. A test kills it in the middle of a run over a stand-in bundle.
- **DEMO-94** **`yarn demo` takes its signals before it makes its temporary home**, so a signal at any moment after
  that removes the folder and ends with the shell's code, never by the default of the signal with the folder left.
  A test kills the real script the moment its folder appears.
- **DEMO-95** **The environment a daemon of these tools is given drops every `GIT_*` of the caller** (with `MABEL_*` and
  `XDG_*`): a commit hook's `GIT_DIR` would point the daemon's git calls at the caller's repo. A test holds it.
- **DEMO-88** **`tools/measure-daemon.mjs`, ended by SIGINT, SIGTERM or SIGHUP, stops the daemon it started and removes
  its temporary folder**, and ends with 130, 143 or 129. A test runs the real tool over a stand-in bundle and kills it
  with each signal.
- **DEMO-74** A ui-check never goes on in silence past a click or an opened page that failed; a wait
  may, where the next line judges what it waited for. _(#914: a renamed button cost every run two
  minutes and hid that the check no longer ran)_ What a press brings is waited for by what shows it has
  come (a tab that says it is the one shown, an opened entry), never by a fixed time alone, which a loaded
  machine outlasts. _(2027-01-01: the focus ring check measured a question that wasn't open)_
- **DEMO-75** When a recording is refused for this machine's state in `/api/plugins`, the error says
  what the field held: for `refused`, each plugin's id and the core's reason, one line each with
  whitespace collapsed, each reason cut to 80 characters and the whole list to 300, so a failed run
  says which plugin was refused and why; for any other field, its value cut to 300. It prints no
  other field of an entry (a plugin's version or text), and goes only to the build's own console.
  _(#1017: a run on #1013 failed once with only "carries this machine's refused")_
- **DEMO-37** The demo loads in islands (the maintainer, 2026-12-20, #94: "we should be able to load gameslate just not the map or assets pretty quickly … the map page is 'building...' maybe tapping to the inventory page shows the correct status, but no icons yet"): the app is on the page as soon as the page has its data, without waiting for the engine, the map or the pictures, and reads the game live once the engine runs. While the map builds, the page answers as a PC with nothing built yet answers (the game's local assets 404, its maps "none") and its plugin list carries the build as the PC's running job, with its real count, so the Map shows "Building this level's map…" for a place not built yet (MAP-45) and the app's notification area the count (MAP-53), and Inventory shows the live values with each picture's name in its place (ITEMS-31: a slot shows its label while its picture isn't built). When the build ends its files are the page's answers and the page says `assets:updated` on the app's line, as the daemon does, so the map and the pictures load in place. Checked in a browser with the build slowed: Inventory shows live values while the Map shows "Building the map…" with a rising count (and the page's list has none), each slot whose picture is not built yet showing its name in its place (the player's own level is built first, MAP-51, so its pictures may already be there, #133), and the rest of the icons and the map show after.
- **DEMO-44** The loading list is the page's, not the app's (the maintainer, 2026-12-20, #132: "they look like they are part of the UI, they are not"). Until the app is connected (its first live reading, or the recording when there is no engine to read, DEMO-32) the app is greyed out, dimmed and `inert` (nothing in it takes a click, a key or the screen reader's focus), and the loading list stands on top of it as a panel with its own border and shadow, inside the app's frame and not inside the app, in the first screen at 1440 by 900 and at 390 px wide. Once the app is connected the panel is gone and the app is at full strength: the map build's progress shows then only in the app, on the Map (MAP-45) and in its notification area (MAP-53), and nowhere else on the page: the list has no row, bar or sentence for the build, so one build count is on the page while the map builds. Checked in a browser on a slowed network (`tools/ui-check-demo-islands.mjs`): while the list shows, the app is inert and dimmed and the list is over it and on top; after, it is not; and the page holds exactly one build count while the map builds. A failed map step (DEMO-55, DEMO-56: a Worker that stopped or could not start, or a recording with no place) is not one of the list's steps either: it neither holds the app dimmed while the live reading is on its way nor is the list's connected step waiting on it; the Map says why (DEMO-55).
- **DEMO-33** The game's sound starts off and only a button of its own turns it on and off (#86: "do not unmute on tap, have a dedicate button"). The button is named "Sound", says its state with `aria-pressed`, an icon (a speaker, crossed out when off) and the word on or off, and is 44 px tall. The engine's own library resumes its audio on the visitor's first press anywhere, so the frame's script plays every audio context the engine makes through a gain it holds at 0 until the page's message turns it to 1; the frame takes that message only from its own page, and a frame that loads again is told the button's state. A click or a key on the game never changes it.
- **DEMO-38** The demo runs the plugin's own level guide and reel monsters (mabelguide-idtech1
  0.10.0, `tools/demo-plugin/COMMIT`): once the map is built, Missions shows the level's rows
  from the game's own file (its keys, "Reach the exit …", each secret), and during an attract
  reel the Map shows that reel's live monsters. _(#94, 2026-12-20)_
- **DEMO-39** The demo runs the plugin's co-op partners (mabelguide-idtech1 0.10.2,
  `tools/demo-plugin/COMMIT`): while Freedoom 1's second reel, DEMO2, plays its three-player
  co-op game on E2M4, the app's Map draws the two other marines as Player 2 and Player 3 (COOP-05)
  and follows them as they move. The reels cycle with nobody pressing anything, so the page check
  waits for it, after DEMO1 (about 3 minutes 23 seconds). _(#98, the maintainer, 2026-12-20: "no
  coop player yet?")_
- **DEMO-40** The demo runs the plugin's Ref monsters (mabelguide-idtech1 0.10.3,
  `tools/demo-plugin/COMMIT`): once the page has built the game's files, the app offers Ref, and
  its Monsters section lists the monsters Freedoom 1's levels place by Freedoom's own names
  (Serpentipede, never Doom's Imp), each with its picture built in the page from the WAD
  (DOOM-17). _(mabelguide-idtech1#14, the maintainer, 2026-12-20: "theres no ref tab on the
  freedoom demo, is that a todo?")_
- **DEMO-41** The demo runs the plugin's names (mabelguide-idtech1 0.10.4,
  `tools/demo-plugin/COMMIT`): the app's Inventory names Freedoom 1's weapons, keys and ammo as
  Freedoom does (the marine's starting Handgun, never Doom's Pistol; the Blue Passcard; Missiles),
  and no slot shows one of Doom's names (DOOM-18). _(the maintainer, 2026-12-20: "the Inventory
  still shows Doom's item and weapon names when the game is Freedoom")_
- **DEMO-42** The demo reads what a reel's marine does as it happens (`tools/demo-plugin/COMMIT`):
  while an attract reel plays a level, an item pin the Map drew as there turns done once the
  marine picks the item up, while the other items' pins stay (never all at once, as a reader that
  lost the level's things would read them), and the Inventory's Kills and Items counts (its "This
  level" card) rise, Kills at least once while Items holds, so they are not one number read twice.
  A secret's or an exit's pin is not an item's. The page check takes each expectation from its
  own earlier reading of the same reel's run of its level, never a count traced from the reel. Measured 2026-12-21 in headless Chromium on DEMO1 (Freedoom 1's
  E1M6): Kills rose from the first reading on, Items with them, and the pins of the
  Pump-action Shotgun, two Miniguns, health refills and the Red Passcard turned done as the
  marine took them. _(mabelguide-idtech1#8: kills and items had never been seen changing in a
  run; mabelguide-idtech1#6: item pins clearing had never been checked in play)_
- **DEMO-45** What the page job takes from the engine and plugin jobs is only what a hash in this
  checkout names (#75): `tools/demo-engine-copy.mjs` (`copyEngine`) copies from the engine job's
  folder the wasm and JS glue (`PINNED`), `engine.json` whole (`engine_json_sha256` in `PINNED`:
  its `symbols` steer the plugin's reads) and the source files only that job has (`SOURCE-PINNED`:
  the doom-wasm tarball by the sha256 of what it holds gunzipped, `config.h`, `SOURCE.txt`, the
  engine's notices and the libraries' licences), each checked; the frame's page, `shell.js`,
  `shell.css` and the build's scripts and patch come from the checkout. Any other name in the
  job's folder or its `source/`, and anything that is not a plain file (a link), fails the build
  loudly: an `.html` there would be served on the shared origin. The plugin's source archive is
  copied only for the pinned commit and only if it holds the tree `source_tar_sha256` in
  `tools/demo-plugin/PINNED` names. A bump of `tools/demo-plugin/COMMIT` is followed by one run of
  `tools/demo-plugin/pin.sh <work folder>`, which builds that commit and writes `PINNED` whole
  (the four files' hashes and `source_tar_sha256`, the sha256 of `git archive --format=tar` of the
  commit); its diff is the review of what the page will run. The engine job runs the same check on its
  own build (`tools/demo-engine-check.mjs`), so a build that drifts fails there. Main builds the
  engine, twice, on every Pages run and never restores it from the Actions cache, which the plugin
  job (third-party code and install scripts) could write. A pull request, which deploys nothing,
  takes it from the cache when one made from the same files (`tools/demo-engine/`) on the same
  system is there, and runs the same two checks on it as on a build. The checks that count are the
  `build` job's, on a machine and a checkout of its own (`verify-engine.sh` again, then `copyEngine`):
  the cache unpacks to the paths its archive names, so a bad one could replace the engine job's own
  check script. A restored engine that fails a pin fails the run and is not built instead, which
  would hide it; the way out is deleting the `demo-engine-*` cache (amended 2026-12-29: the build
  is about four of the thirteen minutes a pull request waited). The engine job saves only what passed
  those checks, and GitHub lets no run read a cache a pull request saved but that pull request's
  own. A pull request that changes the engine finds none, and `engine.yml`, which has no cache,
  builds it twice as well.
- **DEMO-46** `yarn build:demo` on a checkout whose `yarn build` has not fetched the plugin stops
  at once and says so: "dist/plugins/idtech1/assets.js is missing: run yarn build first", not a
  bare `ENOENT` from a copy half way into the build. The check (`tools/build-demo-preflight.mjs`)
  is the script's first step, so it stops before the web app's demo build empties
  `packages/web/dist-demo`; `tools/build-demo.mjs` runs it again. It names the plugin folder a
  `MABEL_DEMO_PLUGIN_DIR` build points at, too. Found 2026-12-21, #177.
- **DEMO-30** The engine starts on Doom's title screen and plays its own title and demo reels when nobody presses anything (Freedoom's WAD has DEMO1 to DEMO4; measured in headless Chromium: a demo is on screen within the first minute). It does not start a game by itself. A primary "Start playing" button asks the frame to walk the menu to a new game (first episode, the default skill: Enter pressed and let go four times, 350 ms apart); a visitor's own keys can too. The button is there once the engine is running (before that the frame does not hear keys), says "Starting…" while the menu is walked and "Playing" in a level, and is back when the app reads the title screen again (End Game, say), which is also the way back to a new game on a phone. Pressing it puts the keyboard on the game. During a reel the plugin (mabelguide-idtech1 from 0.9.0, the commit in `tools/demo-plugin/COMMIT`) reads the title screen's phase at the reel's level, with the reel's marine and no progress: the Map shows the reel's level and follows the marine, the core keeps none of it (SHELL-28, SHELL-29, SPOILERS-30), and the button still says "Start playing" (it goes by the phase, not the place). Between reels, on the title screen itself, there is no position. After Start the reading is E1M1 in play and the player's position follows the keys. Checked in a browser with no input: a reel is read (a level and a position on the title phase), the app's map draws the player, the position moves, and no game starts by itself (until 2026-12-19 the reading said only "title", and the app did not follow the reels).
- **DEMO-31** The keyboard drives the engine only while its frame has the focus: a click on the game, or Start playing, takes it; a press anywhere outside the game gives it back (the page blurs the frame itself: a click on bare page does not move the focus out of a frame), and so does Tab (the frame does not pass Tab to the engine, so a keyboard user is never trapped, WCAG 2.1.2), every held key is let go, and the page says which it is. The engine reads the arrows, Shift (run), 1-7 (weapons), Enter and Esc (the menu); W A S D, Space and E are translated in the frame's script (W forward, S back, A and D strafe, Space fire, E use), and Ctrl, the engine's own fire key, is kept from it: Ctrl held with W closes the tab, which no page can stop (the maintainer, 2026-12-29), so the engine is not patched and its pin does not move. Esc is the game's menu key, so it goes to the engine and does not give the keyboard back; the hint says so. Holds are counted per engine key: W and the real Up arrow held together stay held until both are let go. The page's hint has four texts: keyboard on the game, started but not focused ("Click the game to play with the keyboard"), not playing yet, and, on a touch screen with the keyboard not on the game, that the game is there to watch and is played with a keyboard (there is no touch pad, #86). Gap: Ctrl+W closes a browser tab and cannot be stopped, so fire with Ctrl while walking with W can close the tab: the arrows are safe. W A S D and E are remapped everywhere in the frame, so a cheat code or a save name typed there loses those letters. The game is played with the keyboard only (the maintainer, 2026-12-20): the engine is started with `-nomouse`, so it reads no mouse movement or button and never grabs the pointer, a click on the game only gives it the keyboard, and moving the mouse over the game does not turn the player (checked in a browser: the angle the app reads is the same after a mouse sweep over the game). The frame's shell still answers a `requestPointerLock` with nothing and counts any such request, and the page check expects none after clicks on the game, so a click outside always reaches the page (until 2026-12-19 a click on the game locked the pointer in a browser that granted it, #85; until 2026-12-20 the engine read the mouse, with `-nograbmouse`). The hint names the keys plainly: "arrows or W A S D to move, Ctrl to fire, Space to open doors, Shift to run". Start always presses Enter four times: if the menu last stood on Options, it walks into Options.
- **DEMO-48** The browser the page check downloads runs only in a job that cannot publish (#75).
  `pages.yml` has four jobs after the engine and plugin jobs: `build` builds the page and hands
  it on as the plain artifact `demo-page` and installs no browser; `check` (read-only token, no
  secrets) takes that artifact, installs the pinned Playwright browser, takes the front page's
  pictures, runs the page check and hands on only `packages/web/dist-demo/shots/*.jpg` as
  `demo-shots`; `package` (read-only token, main only, no checkout and no
  install: DEMO-50) takes the page and the pictures, stops unless each picture is a plain file
  (no link, no folder) named with letters, digits, dots, dashes and underscores and ending `.jpg`,
  with the JPEG signature as its first three bytes, and only then uploads the Pages artifact;
  `deploy` (the only job with a write permission, main only, no checkout and no install) deploys it. `tests/demo-pages-workflow.test.ts` fails when the job that installs the browser is not
  `check`, sets any permission, or uses the Pages upload, configure or deploy actions.
- **DEMO-49** **A pull request that touches the page is checked as main is, and deploys nothing**
  (#218, after #217 and #201: a change that turned the page's check red was found only by a hand run
  after the merge). `pages.yml` also runs on `pull_request` to main: every
  pull request runs it but one that changes only text the page is not made from (`docs/`,
  `.claude/` and four `.md` files at the root, 2026-12-28: the runs of many pull requests queue for
  GitHub's machines), since the page depends on the daemon, the sdk, the fixtures and the
  baselines as well as `packages/web` (a daemon-order change once broke DEMO-37 unseen, #163),
  through the same `engine`,
  `plugin`, `build` and `check` jobs (no second copy of them). One thing differs: the engine's reels
  (DEMO-30, DEMO-39, DEMO-42) are watched at laptop width alone on a pull request, and on the phone
  too on main, before the deploy. The trigger is `pull_request`, never
  `pull_request_target`, so a pull request from a fork has a read-only token and no secret; the
  workflow's default permission stays `contents: read`, no job but `deploy` sets any, and `deploy`
  runs on main's ref only, so a pull request deploys nothing and never enters main's `pages`
  concurrency group. `tests/demo-pages-workflow.test.ts` fails on a trigger other than the four,
  on `pull_request_target`, on any other paths filter on the pull request trigger, on a build or
  check job that does not first remove that text (so a page that reads it fails), on a permission on the four
  jobs, or on a deploy that a pull request could reach. Not held by the test (only a run shows it):
  that the jobs pass on a pull request's merge commit; making the check required to merge is a
  Settings change, and a pull request of text alone would then wait for a check that never runs.
- **DEMO-50** **The Pages artifact is uploaded in the job before `deploy`, and `deploy` uploads
  none** (#237, GitHub's own Pages template shape). Uploading in `deploy` made "Re-run job" on a
  failed deploy upload a second artifact named `github-pages` ("Multiple artifacts named
  github-pages", so a re-run could never succeed), and `deploy-pages` could look for the artifact
  before it was listed ("No artifacts named github-pages", also on a first attempt). The
  `package` job (read-only token, main only, no checkout, no install) takes the page and the
  pictures, checks the pictures (DEMO-48) and uploads the one artifact; `deploy` `needs: package`,
  keeps the `github-pages` environment and the Pages permissions, and only sets up Pages and
  deploys, so a re-run of it reuses the one artifact. `tests/demo-pages-workflow.test.ts` fails
  when the job calling `deploy-pages` also calls `upload-pages-artifact`, when it does not need
  the one job that does, and on the old shape. Not held by the test (only a run shows it): that a
  re-run of `deploy` alone deploys, and that the artifact is listed in time.
- **DEMO-47** The engine frame's own timers (the tic count it reports each second, the check of
  the keyboard focus) stop when the frame's page is left, and run on in a page kept whole for the
  back button; a timer that outlived its page ran against a document that was gone and failed
  `engineShell.test.tsx`'s whole run under load. Found 2026-12-21, #184.

Retired on 2026-12-20 (#94, the maintainer: "we should be able to load gameslate just not the map or assets pretty quickly"): DEMO-29 (an inert outline of the app in its place while the map built). The app is on the page at once and only the Map waits for its build, with its count (DEMO-37, MAP-45).

Retired on 2026-12-19 (#86, the maintainer: "I dont need these movement buttons etc, I dont need the engine speed"): DEMO-12 (the engine speed against full speed) and DEMO-14 (touch buttons pressing the game's keys). A phone sees the attract demo and can still start a game with Start playing.

## The app's fetches, for the static build

Found by `grep -rn "fetch(" packages/web/src`, 2026-12-19:

| Fetch | Demo answer |
|---|---|
| `/api/packs/:id` | the pack JSON, static |
| `/api/plugins` (and the install calls) | the one plugin, static; installing: "not in the demo" |
| `/api/maps-built/:id`, `/local-assets/:id/*` | the browser asset writer's output (DEMO-07) |
| `/api/network`, `/api/updates*`, `/api/disc`, `/api/uninstall`, `/healthz` | "not in the demo" |
| `/api/problems*` | "not in the demo": nothing is recorded |
| guides, pairing (`useGuides`, `usePairing`) | "not in the demo" |
| the registry (`registryData.ts`) | static JSON beside the page |
