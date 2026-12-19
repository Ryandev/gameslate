# The live demo page (GitHub Pages)

Freedoom running in the visitor's browser, with the real GameSlate web app beside it, live. No
daemon, nothing to install (#24). The visitor sees what a phone beside a PC would show.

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
  read it). The page shows a tic readout so a slow device says so (DEMO-12).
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
- **The shared github.io origin is accepted, with nothing stored on it.** A project site lives at
  `<owner>.github.io/gameslate/`, an origin shared with every other Pages site of the account (and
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

`packages/web/src/demo` names Freedoom, Chocolate Doom, E1M1, the 35 tics/s of full speed and
Chocolate Doom's default keys (`touchControls.ts`) and the content note ("Contains cartoon violence: Freedoom is a Doom-style shooter", `EnginePane.tsx`). The page is a Doom demo by decision (2026-12-13),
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
  judgment the notice does not pretend to settle. So the source offer says it plainly: GameSlate's
  code and the plugin's are MIT (GPL-compatible), and to the extent the page is one work with the
  engine it is distributed under GPL-2.0-or-later as a whole; the source of the engine **and of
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
- **DEMO-16** The demo opens with the recorded session (state, pack views, map), and its line
  heartbeats, so the silence watchdog never drops it.
- **DEMO-17** A picture of the PC's files loads from the snapshot's own bytes (`<img>` doesn't go
  through `fetch`); one the snapshot lacks is said and left broken, not sent anywhere.
- **DEMO-18** The recording is refused if it names the build computer, its user as a path segment,
  or any absolute folder of the machine; it lists only the demo's plugin, and is refused when the
  daemon's own folders, refusals or errors are in it (it is published on a public page). Nothing is
  written when it is refused.
- **DEMO-19** A build without an engine says so on the page and shows no frame; an engine description that is malformed, or a failed read of it, is shown as broken, never as absent.
- **DEMO-21** While the map is built in the visitor's browser (a Worker the page can stop, over
  the game's WAD and the plugin's own asset code, no more than 180 s) the page says it is building
  the map and counts seconds. A build that fails, builds nothing, replies out of shape or runs out
  of time shows why instead of the app: a map half built is never shown as built. Pictures are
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
- **DEMO-20** The extraction core a page imports (`@gameslate/sdk/assets-core`: the sandboxes for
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
  with the policy, `shell.js`, `shell.css`) from the checkout, never from the engine job.
- **DEMO-05** What the plugin's live code is given of the engine is `EngineMemory`: reads are
  bounded (whole numbers, inside the memory, at most 1 MiB), are copies the plugin cannot write
  through, and a global's address is the build's own (`engine.json`'s `symbols`, from the link
  map), never found by scanning.
- **DEMO-06** The AI chat is off: the chat panel and Settings → Chat AI say so and offer no
  question box, no suggested questions, no setup links and no field for a key, so no key is ever
  stored on the shared origin; the app's ask buttons (inventory, missions, the map) post nothing either. Nothing else in the app changes; outside the demo page the chat is as it was.
- **DEMO-24** The page links how to install GameSlate (in the hero) and the latest release (in the footer). A film slot
  (`hero/hero.mp4`, from `GAMESLATE_HERO_VIDEO` at build) appears only when the build has one, with
  no autoplay and no preload, and the page's data says whether there is one so no request is made to find out; a build without one shows no slot, as it is built until a film is
  supplied.
- **DEMO-23** The plugin's live code runs in the SDK's QuickJS sandbox (the node-free
  `live-sandbox-core`, the code the daemon runs) over `EngineMemory`, and its state and views reach
  the app on the live line as the daemon would send them: a whole state first, then patches of
  what changed (as the daemon's `diffGameState` makes them), nothing when nothing did. A build
  whose plugin has no live code keeps the recording, and the page says so; a start that fails, a
  guest switched off for breaking a limit, views that cannot be read, and an engine that was
  aborted each say why on the page (the status line), and a plugin that cannot start yet because
  the engine has not set up what it reads is asked again for 20 s before that is said. Where the plugin build comes from: the released plugin has no reader for the
  engine yet, so the Pages build takes the plugin from a **pinned commit** of its repository
  (`tools/demo-plugin/COMMIT`, a full sha that must be on the plugin repository's main, so a
  commit reached through a fork is refused): a job of its own, with read permission only, checks
  that commit out (no secret), builds it with the repository's own `yarn build` and hands on four
  files (`live.js`, `assets.js`, its two licence files), which the page job checks against
  `tools/demo-plugin/PINNED` before `build:demo` copies them into the site
  (`GAMESLATE_DEMO_PLUGIN_DIR`). Until the plugin's change is on its main, the Pages build fails
  at that check, loudly. That is a build-time fetch;
  the visitor's browser makes no request beyond its own origin. Moving the pin to a release is a
  one-line change once the maintainer has published and pinned one.
- **DEMO-07** The plugin's own asset code can build a place's map from the engine's WAD with no
  disk: the files it would write to the PC's folder are written to memory instead, the same
  files, under the same read limits, built by the same holding of assets that wait on another
  and the same renewal of a sandbox that switched itself off as the daemon's job; the same files as a
  run on disk with the real Doom extractor on Freedoom 1 are checked in CI from the Freedoom 1 the demo
  build fetched by sha256 (`GAMESLATE_FREEDOOM1_WAD`; a run without it skips that one test). _Not built yet: the Worker._
- **DEMO-08** No request leaves the demo page's origin, and every document the site serves (the page and the engine frame) carries a CSP `<meta>` allowing only its own origin, as the first element of its `<head>`; the page's own policy refuses nothing: checked in a browser at a laptop and a phone width.
- **DEMO-09** The page acts on a message only from its own engine frame (window and origin), and only the tic-rate shape.
- **DEMO-10** The page links the Freedoom BSD notice with its credits, the GPL-2 text and the engine's source offer, and the build serves them, with the Freedoom credits the notice refers to and the plugin's own third-party licences and notices (its asset code is served on the page) and the QuickJS sandbox's licence (quickjs-emscripten and QuickJS, which the page ships).
- **DEMO-11** The Pages workflow deploys from main only: the deploy job's `if`, and the `github-pages` environment, which allows only `main` (that policy is the real guard and lives in Settings, not in the repo). A manual run from any branch builds and checks the page without deploying, in a concurrency group of its own (it never cancels main's waiting deploy). Read-only permissions by default (the deploy job alone adds Pages), every action pinned by sha, and no secrets. A failed page check uploads what the page showed (a picture, its markup, console and Worker trail) from the folder the check writes to, kept 14 days.
- **DEMO-12** The page shows the engine's tics per second against full speed (35), or "no reading yet", so a slow device is visible. Speed on real devices is unmeasured.
- **DEMO-13** One centred column at every width, for a visitor who has never heard of GameSlate: the hero, then the game in a framed 4:3 stage (Start playing, the keyboard hint, a strip saying what is on screen, touch buttons on a touch device), then the companion app in a device frame (a tablet's width on a wide screen, the window's width on a phone), then a quiet footer. The engine is above the app on every width, and the app's own layout follows the window (its media queries). Replaces the earlier side-by-side layout; chosen by the maintainer (2026-12). Checked in a browser at 1100 and 390 px (`tools/ui-check-demo-layout.mjs`), each assertion proved to fail by appending its breakage to the built CSS: the app fills its frame (same box as `.demo-screen`), the frame is a bezel round it, the app is at least 781 px wide on a wide window and the device takes the phone's width, the page scrolls by wheel, the page's text settings stay out of the app (line height `normal`, DEMO-06), the hero's buttons are 44 px tall or more, the footer's links are mounted, `#game` exists, and at 390 px the map's controls and an opened spot card stay inside the app's screen (the app sizes the card from the window's width, so the demo sizes it from the screen's). The frame's phone treatment runs up to 880 px (an iPad in portrait). The map's tool row may wrap onto a second row in a phone-width frame. The strip's "What you are seeing" cell is there only when the engine is.
- **DEMO-26** The hero says what GameSlate is (a second screen for the game you are playing), what to do ("Play the game" scrolls to the game) and offers install, with three steps: Play, Watch, Install. Nothing on it is a claim about the game beyond what the page shows.
- **DEMO-27** The page opens straight onto the map: the app's first-open spoiler question is answered for
  the demo's game (everything shown, the level a demo should show) before the app starts, unless the
  visitor has already chosen. Found on the first run of the page check on a Linux runner (Pages run
  50513220405): the question hides the whole page body until answered, so the map never drew.
- **DEMO-28** A short, plain note above the game says it contains cartoon violence and what the game is: "Contains cartoon violence: Freedoom is a Doom-style shooter." It claims no rating: nobody publishes one for Freedoom, and the original Doom's ratings are not "cartoon violence". Nothing to click through: the game is there at once.
- **DEMO-29** While the map builds, the app's place holds an outline of the app at full strength in a quiet tone (blocks in the subtle surface with a strong edge, so it can be seen) that is `inert` and `aria-hidden`, inside a region that is `aria-busy`, the plain warning ("Building the map in your browser: this can take up to a minute, longer on a phone") and a progress bar. The Worker reports no stages, so the bar is an estimate: it eases towards 95%, never reaches 100% before the build is done, and the bar has no `aria-valuenow` (to a screen reader it is indeterminate) and carries its percentage as `data-progress`; the warning is the one live message (`role=status`), there is no seconds counter, and past the usual minute its text is swapped for "Still building the map. This may take longer…" rather than a line added. When the build is done the outline, the warning and the bar are gone and the app is usable; on failure the outline and the bar are dropped and the reason is said as an alert. Gap: stage messages from the Worker (reading the WAD, building geometry) are not built.
- **DEMO-30** The engine starts on Doom's title screen and plays its own title and demo reels when nobody presses anything (Freedoom's WAD has DEMO1 to DEMO4; measured in headless Chromium: a demo is on screen within the first minute). It does not start a game by itself. A primary "Start playing" button asks the frame to walk the menu to a new game (first episode, the default skill: Enter pressed and let go four times, 350 ms apart); a visitor's own keys can too. The button is there once the engine is running (before that the frame does not hear keys), says "Starting…" while the menu is walked and "Playing" in a level, and is back when the app reads the title screen again (End Game, say), which is also the way back to a new game on a phone. Pressing it puts the keyboard on the game. **Measured, not assumed:** during the reels the app's live reading says the game is at its title screen (the app shows the Doom / Doom II card, "the map shows once you're playing"): it does **not** follow the demo's player. After Start the reading is E1M1 and the player's position follows the keys.
- **DEMO-31** The keyboard drives the engine only while its frame has the focus: a click on the game, or Start playing, takes it; a press anywhere outside the game gives it back (the page blurs the frame itself: a click on bare page does not move the focus out of a frame), and so does Tab (the frame does not pass Tab to the engine, so a keyboard user is never trapped, WCAG 2.1.2), every held key is let go, and the page says which it is. The engine reads the arrows, Ctrl (fire), Space (use), Shift (run), 1-7 (weapons), Enter and Esc (the menu); W A S D and E are translated in the frame's script (W forward, S back, A and D strafe, E use), so the engine is not patched and its pin does not move. Esc is the game's menu key, so it goes to the engine and does not give the keyboard back; the hint says so. Holds are counted per engine key: W and the real Up arrow held together stay held until both are let go. The page's hint has three texts: keyboard on the game, started but not focused ("Click the game to use the keyboard"), and not playing yet. Gap: Ctrl+W closes a browser tab and cannot be stopped, so fire with Ctrl while walking with W can close the tab: the arrows are safe. W A S D and E are remapped everywhere in the frame, so a cheat code or a save name typed there loses those letters. In a browser that grants it, a click on the game also locks the pointer to the game (the engine's library asks); while locked, a click outside does not reach the page, so the keyboard comes back with the browser's own way out of a pointer lock (Esc) and then a click outside. The page check turns the request off in the frame to test the click outside. Start always presses Enter four times: if the menu last stood on Options, it walks into Options.
- **DEMO-14** Touch buttons (move, turn, fire, use, run, menu) press Chocolate Doom's default keys in the engine's frame, and let go on release. Unit-tested; not tried on a real iPad.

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
