# Only a paired device gets in (#929)

**Decided (the maintainer, 2026-12-28):** "yes no pairing-token no access at all". This replaces the
2026-12-18 rule that any device on the network may view, and that an unpaired one may change pins
and notes (PAIRING-16, [pairing.md](pairing.md)). The maintainer had believed viewing was already
behind pairing. #928's points 1 and 2 are covered here; its point 3 (Spoilers with no game) stays
there.

Until it is built, PAIRING-16 and the routes it lists stay as they are. Each criterion below is in
italics with "(not built)" after its id, as [README.md](README.md) asks, so the trace asks no test of
it; building it makes it bold, with its test, in the build PR. The ids are PAIRING-69 to PAIRING-81
(the next free after PAIRING-68, checked 2026-12-28 with `yarn spec:next-id PAIRING`; take them
again with it before the build PR).

The words used: **paired** is a device the PC paired (its cookie over https, PAIRING-26); **the PC**
is a request from this computer itself (PAIRING-10); **unpaired** is any other device that can
connect, over http or https. A route's **level** is its `who` in `packages/daemon/src/http/routes.ts`
(anyone, paired, primary, pc).

## What an unpaired device may reach

- _PAIRING-69 (not built: #929's build PR) An unpaired device gets nothing about the player: no
  game state, no map, note, pin, plugin, setting, update, permission, problem record, guide, storage
  figure, disc or device list, and not which game is being played. This holds over HTTP and over
  the WebSocket, on plain http and on https, and the PC decides it in each route and at the
  WebSocket's upgrade, never the page. Today's rule is the reverse (PAIRING-16 lists what an
  unpaired device may _not_ do); the build makes **paired** the level of every route and message
  but the short list in PAIRING-70, and the level is checked before the route's own checks
  (PAIRING-43). A device whose cookie is wrong, expired or from before a Remove or a factory reset
  is unpaired. Proved by: a daemon test that sends each route of the table in PAIRING-71 without
  a cookie, over https and over plain http from a non-loopback address, and finds the refusal
  ("Only a paired device can do this", or the landing page on plain http, PAIRING-03) and none of
  the route's own answer; and a WebSocket test that opens `/ws` without a cookie over https and is
  refused at the upgrade, before any `hello` (`ws-session.ts` sends the live game's id, state and
  the player's pins and notes in it), and with a paired device's cookie is let in._
- _PAIRING-70 (not built: #929's build PR) What stays open to an unpaired device is this list and no
  other, each with why. Everything else is refused.
  1. **The app's own files**: a GET of a path no route takes (`serveWebApp`: the page's HTML,
     scripts, styles, fonts, icons, `manifest.webmanifest`), because the unpaired page (PAIRING-72)
     is drawn by them and a Home Screen icon already holds them. They hold nothing of the player:
     they are the build's. A path under `/api/` that no route takes answers 404 as JSON, never the
     page.
  2. **`GET /api/pairing`**, answering an unpaired device `{ asker: 'unpaired', hasMain }` and
     nothing else (`PairingViewSchema`, PAIRING-64): whether the page has to say "not paired" or may
     claim (PAIRING-59, 73).
  3. **`POST /api/pairing/pair`**, spending a code (PAIRING-11, 12, 26), over https only, from the
     page's own origin, limited as PAIRING-77 says.
  4. **`POST /api/pairing/claim`**, only while GameSlate has no main device (PAIRING-59, 73);
     refused with "GameSlate already has a main device." otherwise.
  5. **The certificate steps** (`certificateRoutes`, PAIRING-30, 33): `GET` GameSlate's certificate
     (`CERTIFICATE_PATH`, never a key) and the probe image (`PROBE_PATH`), and, on plain http from
     the network, the landing page (`GET /`, PAIRING-03, 04) and nothing more of it.
  6. **`GET /api/app-build`**, the build's id (a string the core made), so an icon that holds an
     old build reloads after an update (PAIRING-78) instead of staying on the old page.
  7. **`GET /api/hostnames`, `GET` and `OPTIONS /api/ping`, `GET /healthz`**: the PC's own names
     (the ones the browser already used to reach it, the landing page already shows them), `{ ok:
     true }`, and a health answer that to anyone but the PC and a paired device is `{ ok: true }`
     with no `activeGameId` and no `seq` (today it answers both to anyone, `serveHealth`).
  Not on the list, and so refused to an unpaired device: `POST /api/network` (PAIRING-81), `GET /api/disc`, `/api/problems*`, `/api/guides*` and its icons, `/api/plugins`,
  `/api/maps-built/`, `/api/plugin-notices/`, `/api/updates`, `/api/uninstall`, `/api/packs/`,
  `/local-assets/`, `/registry/`, and every WebSocket message (`WS_MESSAGE_WHO`: resync, spotlight,
  trail, pin:done, pin:resetGame, pin:custom:upsert, pin:custom:delete).
  Proved by: PAIRING-71's test._
- _PAIRING-71 (not built: #929's build PR) One test goes through every route and fails for any
  nobody listed. `packages/daemon/src/route-levels.test.ts` already builds the daemon's whole
  table (`routesFor` over a context with every module present, plus `networkHttpRoutes`, plus
  `WS_MESSAGE_WHO`) and has a row for each route's level. It gains one list, `OPEN_TO_UNPAIRED`,
  exactly PAIRING-70's items 2 to 7 by method and path (item 1 is the fall-through, tested below),
  and the test: (a) every route whose `who` is `anyone` is on the list, and every list entry is a
  route with `who: 'anyone'`, so a route added as `anyone` and not written here fails, and a route
  on the list that was removed fails; (b) no WebSocket message type is `anyone`; (c) a GET of a path
  no route takes, unpaired, is the web app's own file or 404, and a GET of `/api/` plus a name no
  route takes is 404 JSON; (d) for each route not on the list, a request with no cookie, from a
  non-loopback address, is refused by the level and `handle` never runs (a spy on each route's
  `handle`, as the file does today for PAIRING-43). The build also changes `who: 'anyone'` to
  `'paired'` on the routes PAIRING-70 does not list: control.ts (`/api/plugins`,
  `/api/maps-built/`, `/api/plugin-notices/`), problem-routes.ts (`/api/problems`,
  `/api/problems/page`, `/api/problems/reported`), guide-routes.ts (`/api/guides`,
  `/api/guides/icon/`), update-routes.ts, uninstall.ts, pack-routes.ts, file-routes.ts
  (`/local-assets/`, `/registry/`), network-access.ts (`GET /api/network`; `POST /api/network` as
  PAIRING-81 says), `GET /api/disc`, and the `WS_MESSAGE_WHO` rows. Proved by: that test, with a
  deliberate extra `who: 'anyone'` route in a temporary run failing it._

## What the unpaired device is shown

- _PAIRING-72 (not built: #929's build PR) An unpaired device that finds GameSlate has a main
  device gets one page, whatever address it opened: "This device isn't paired." with what to do: on
  the PC, Settings → Share with another device → Add a device, then scan the code or type its short
  code here (PAIRING-75). It shows no game, no plugin, no setting, no device name and no navigation
  to any of them: the app's bar, tabs and Settings are not drawn. It holds the short-code field
  (PAIRING-75), and on an https page whose certificate steps aren't done, the link to them
  (PAIRING-04). It asks the PC nothing but PAIRING-70's list: it opens no WebSocket and polls
  `GET /api/pairing` only as PAIRING-40 says a page asks, so a device the PC then pairs, or a main
  device the PC lets claim (a factory reset under an open page), leaves it without a reload. The
  page is the app's own, drawn from `PairingViewSchema`'s `unpaired` answer, so an icon that holds
  an older copy still ends on it. Proved by: a web test that renders the app with the unpaired
  answer and finds the sentence, the field and no bar, no Settings and no request but
  `/api/pairing`; and PAIRING-71's refusals for all the rest._
- _PAIRING-73 (not built: #929's build PR) The PC's own browser is unchanged: a request from this
  computer is `pc` (PAIRING-10) and reaches everything as today, with no cookie and no pairing,
  including with no main device. With no main device yet (a new install, or after a factory
  reset), the first device to load GameSlate still claims it (PAIRING-59), whether it is the PC's
  browser or a phone: while there is no main device, an unpaired device is let reach the app's own
  files (item 1) and `GET /api/pairing` and `POST /api/pairing/claim`, and **nothing else**; the
  claim pairs it (cookie, and the main device record), and only then does it read anything. A
  second device, or a second claim at once, finds the main device exists and gets PAIRING-72's
  page. Proved by: the existing claim tests (`claim.test.ts`) keep passing; and a daemon test with
  no main device in which an unpaired device's GET of `/api/plugins` and `/ws` are refused before
  and after another device's claim, while its own claim succeeds and the same two then work._

## Closing, and getting back in

- _PAIRING-74 (not built: #929's build PR) Removing a device, and a factory reset, close the
  device's open connections at once, and what it opens next is refused. PAIRING-14 and PAIRING-62
  already close its WebSocket and its kept HTTP connections (`closeSockets`); what is new is what
  follows: the page that reconnects at once (PAIRING-40) is no longer "unpaired, viewing only"
  (PAIRING-14's last sentence) but gets the upgrade refusal of PAIRING-69 and PAIRING-72's page.
  "At once" is measured: the socket's `close` is seen before the answer to the Remove is read by the
  test's client, and a message sent on it in the same tick is not delivered. Proved by: daemon
  tests that open a paired socket, remove its device (one test) and factory-reset (another), and
  find the `close` event, the next `/ws` upgrade refused, and `GET /api/plugins` with the old
  cookie refused._
- _PAIRING-75 (not built: #929's build PR) A Home Screen icon can be paired from inside itself,
  by typing a short code. An iPad's icon has its own cookies and no address bar, so a link opened in
  Safari reaches the browser and not an icon that is already there. Add a device (the PC's page, the
  main device's page, `gameslate pairing`: PAIRING-11, 60) shows, beside the QR code and link, a
  short code of **eight digits** (the first open question below), valid for the same 5 minutes
  (`CODE_LIFETIME_MS`) and once: it is a second secret held for the same pending code, spent through
  the same `POST /api/pairing/pair` as `{ code }` (the route tells a typed code from a link's by its
  shape, as `CODE_PATTERN` does for the link's), so one spend pairs the device and ends both. The
  field is on PAIRING-72's page, takes the digits with or without a space after the fourth, and says
  the PC's own words on a refusal (`CODE_REFUSED`) or a slow-down (PAIRING-77). It pairs the page it
  is typed into: the cookie is set in that page's own browser or icon, which is the point. Proved
  by: a daemon test that adds a device, spends its short code from an address with no cookie and
  finds the device paired and the link's code dead (and the other way round); and a web test that
  types the digits into the unpaired page and finds the paired page after the answer._
- _PAIRING-76 (not built: #929's build PR) The short code is shown only where the link's code is
  already shown (the page that pressed Add a device, and `gameslate pairing`'s terminal), never in
  the Devices list, a log, `GET /api/pairing`, `gameslate status` or a report (PAIRING-22); the PC
  keeps it only hashed, as it keeps the link's code. Proved by: PAIRING-22's existing test of what
  logs and answers hold, run with a short code made._
- _PAIRING-77 (not built: #929's build PR) Guessing a short code is limited as the link's codes
  are, and no more loosely. The numbers are the code's (`packages/daemon/src/pairing/store.ts`,
  PAIRING-26): a code lives `CODE_LIFETIME_MS` = 5 minutes and works once; **`WRONG_CODES_ALLOWED` = 5**
  wrong codes from one address (the socket's remote address) in **`WRONG_CODE_WINDOW_MS` = 10
  minutes** slow that address until the window ends, with HTTP 429 "Too many wrong pairing codes
  from this device: try again in N minutes", whether the next code is right or not; at most 1024
  addresses are remembered (`MAX_THROTTLED_ADDRESSES`), the oldest forgotten first. A typed and a
  linked code count in the same tally, so five wrong of either use the five. Because eight digits
  are far fewer than a link's 128 bits and the tally is by address, the pending code also ends
  after **5 wrong typed codes in total from any addresses** while it waits, and the page that made
  it is told (the second open question below). Proved by: `store.test.ts`'s throttle rows run with
  a short code (the sixth wrong from one address is slowed, the window ends it, a right code in the
  window is refused), and a row in which five addresses each send one wrong code and the pending
  code is then cancelled._
- _PAIRING-78 (not built: #929's build PR) After an update, a device that only ever viewed lands on
  PAIRING-72's page, and the release notes say so. Such a device holds no record (a viewer was
  never paired: no cookie, nothing in `pairing.json`), so nothing is migrated and nothing is
  removed: it is unpaired by the new rule, and its next request is refused. The line the build adds
  to the release's notes (the tag's message, `.claude/rules/commits-and-releases.md`) is: "Only a
  paired device can open GameSlate now. A phone or tablet that only looked, with no pairing, now
  shows 'This device isn't paired': on the PC choose Settings, Share with another device, Add a
  device, and scan the code or type its short code." An installed copy that updates through
  `updates.md` shows the same line in what it says about the build. Proved by: a daemon test with a
  `pairing.json` from the previous version (devices, a main device) in which the paired devices
  still work and a request with no cookie does not; and a `tests/` check that the release-notes
  rule file names the line (the file the tag's message follows)._
- _PAIRING-79 (not built: #929's build PR) The main device can be moved to another paired device
  from the PC itself, without a factory reset. Today losing the main device leaves only the reset
  (PAIRING-60, 62). The PC's own page (Settings → Share with another device → Devices) gets **Make
  main** on every paired device that is not the main one, and `gameslate pairing main <id>` does
  the same in a terminal on the PC; the route is `POST /api/pairing/main`, level **pc**: the PC
  alone, not the main device (so a lost or broken main device is not needed to replace it) and not
  any paired device. It asks first, in the app's voice: "Make <device name> the main device? <old
  main's name> stays paired but is no longer the main device." with Yes and No, No the default; a
  press not confirmed changes nothing. On Yes the PC writes one record in `pairing.json` that names
  the new main device (the write is one: if it fails nothing changes and the player is told), the
  old main device stays a paired device with no managing rights (PAIRING-60), and both devices'
  pages show their new level at their next read (PAIRING-40). When the main device is the PC's own
  browser (no device record), Make main still works and the PC's browser stops being the main
  device; it is still the PC and manages everything (PAIRING-10). Proved by: pairing tests with
  three devices: only the PC may use the route (an unpaired device, a paired device and the main
  device each get `ONLY_PC`), the record changes in one write, a failed write changes nothing, the
  old main device is refused `/api/pairing/add` after and the new one allowed, and the dialog's No
  sends nothing._

- _PAIRING-81 (not built: #929's build PR) **Decided (the maintainer, 2026-12-28):** "if turned off,
  only visible via localhost/127.0.0.1. The UI is currently read only without a pairing token,
  which was not the goal: it should have no access without a pairing token, and this toggle
  controls whether the UI is visible outside of the machine." So the network switch (Settings →
  Share with another device, NETWORK-01 to 06) means exactly two things. **Off:** GameSlate is
  reachable from this computer only (127.0.0.1 and ::1), as today. **On:** other devices can
  connect, and only a paired device gets anything (PAIRING-69). The author's consequences:
  1. `POST /api/network` is for a paired device or the PC, never an unpaired device: turning the
     switch **off** is **paired** (or the PC), and turning it **on** stays the PC's alone by its
     body (NETWORK-10: nothing else can reach it while the switch is off). NETWORK-04's "taken
     from any device that can connect" is replaced.
  2. The landing page's switch-off button is removed: that page is shown to unpaired devices on
     plain http (PAIRING-03), and `networkHttpRoutes` no longer carries `POST /api/network`.
     In its place the landing page says nothing about the switch; an unpaired device that wants
     the sharing off is told by PAIRING-72's page: "To turn sharing off, use GameSlate on the PC or
     a paired device (Settings → Share with another device)." A paired device's Settings keeps its
     switch, and still says turning it off disconnects that device too (NETWORK-04's second half).
  Proved by: `route-levels.test.ts` has `POST /api/network` as `paired` (an unpaired device with no
  cookie is refused and the switch is not turned off; the PC and a paired device may), `{ lan: true
  }` from a paired device still refused by its body; a landing-page test that finds no switch-off
  button and no route for it over plain http; and a web test of PAIRING-72's page that finds the
  sentence._

## Where the old words are

- _PAIRING-80 (not built: #929's build PR) Every place that says an unpaired device may view, or
  that "any device on the network can see" what GameSlate shows, says the new rule: nothing without
  pairing. The places found by `grep -rnIi` on 2026-12-28 (the build PR re-runs it and removes this
  list's last line only when each is fixed):
  - **PRINCIPLES.md** 5 "Closed until you open it" (line 111-112: "changing plugins, builds or
    updates is limited to devices you paired"; it must say that opening GameSlate is too, and its
    "Held by" cites NETWORK-01 to 03 and PAIRING-16, which becomes PAIRING-69 to 71), and
    `tests/principles.test.ts:123`, which pins "any device on the home network, paired or not
    (PAIRING-16)" in the WINGAME-18 table of windows-memory.md.
  - **README.md** line 81-83 ("anyone on your network can see what GameSlate shows; only a device you
    pair on the PC can install plugins or build maps").
  - **The website**: `tools/site/sections.mjs:97` ("Any device on your network can look. Only a device
    you add can install plugins or build maps…") and, where the pages are built from it, the built
    site text; `tools/site/sections.mjs:14` and `:92` ("Let other devices on this network connect")
    stay true but are read with it.
  - **Words the app shows**: `packages/sdk/src/pairing.ts:76` (the https page's security note,
    "Any device on your Wi-Fi can see what GameSlate shows and change pins and notes; only devices
    you pair can install plugins or build maps", also copied into `packages/daemon/src/cli/commands.test.ts:153`
    and `docs/specs/pairing.md:1269-1271`), `packages/web/src/panels/ConnectCard.tsx:40-41`
    ("Devices on your network can now see your game", "Devices on your network can see your game:
    this PC keeps it that way."; with `docs/specs/first-run.md:21, 22, 111, 174`), and
    PAIRING-17's Settings text ("Only a paired device can change plugins or build maps", pairing.md).
  - **Code comments that state the old rule**: `packages/daemon/src/http/ws-session.ts:45-49, 260`
    ("any screen on the network may change pins and overlays"), `routes.ts` (`Who`'s comment cites
    PAIRING-16), `tls/certificate-reset.ts:13`, `server-access.test.ts:17`.
  - **Specs** (this folder): pairing.md lines 6, 34, 205, 323, 582, 590, 654, 728, 1056, 1092 (PAIRING-16's
    text, replaced), 1165, 1271; network-access.md:42 and NETWORK-04 (any device may turn it off, PAIRING-81); windows-memory.md:155, 174;
    windows-installer.md:230, 235; windows-games.md:193; reports.md:256; first-run.md as above.
  - **Docs and agent files**: `docs/architecture.md:69, 87-90`, `docs/install-linux-manual.md:32-35`,
    `docs/plugin-architecture.md:849`, `.claude/skills/security-audit/SKILL.md:115-121, 259-262` and
    `.claude/agents/review-security.md:13` (the threat model the audits read: "any device on it may
    view and change pins and notes", "A LAN device can change a pin is not a finding") are the
    maintainer's to approve changing; the build PR proposes the text and does not edit `.claude/`
    without the player's own word.
  - Tests that name the old behaviour and change with it: `packages/web/src/panels/SettingsPage.test.tsx`
    (unpaired rows), `UpdatesSection.test.tsx` (PAIRING-17), `claim.test.ts:548, 810` ("viewing only"),
    `ws-away.test.ts:80`, `route-levels.test.ts`'s `anyone` rows and `WS_MESSAGE_WHO`.
  Proved by: a test that greps the files above for the retired sentences ("may view", "can see what
  GameSlate shows", "Any device on your network can look", "paired or not (PAIRING-16)") and finds
  none outside this spec's own history lines._

## What goes out and to whom

(`.claude/rules/security-design.md`: every field that goes out, who controls it, who receives it.)

| Field | Who controls it | Who receives it, through what |
|---|---|---|
| The unpaired page's words and its short-code field | the core (static, in the build) | any device that can connect: https, or an icon's own copy |
| The app's own files (HTML, scripts, styles, fonts, icons) | the core (the build) | any device that can connect, as today; they hold nothing of the player |
| `{ asker: 'unpaired', hasMain }` from `GET /api/pairing` | the core | the device that asked: one bit that says whether GameSlate has a main device (which tells it it may claim) |
| The refusal "Only a paired device can do this" / the 404 of an unknown `/api/` path | the core's own words | the device that asked |
| `{ ok: true }` from `/healthz` and `/api/ping`, the build id of `/api/app-build`, the PC's names of `/api/hostnames` | the core; the names hold the PC's hostname, which the player chose | any device that can connect; the full `/healthz` (`activeGameId`, `seq`) only to the PC and a paired device |
| GameSlate's certificate and the probe image | the core | any device, as today (PAIRING-30, 33) |
| The short code (eight digits) | the core, random, 5 minutes, once; kept only hashed | whoever reads the screen that pressed Add a device, or the PC's terminal (as the QR code's link, PAIRING-12); the device types it back over https |
| The typed code, sent back | the player, typing what the PC's screen showed | the PC over TLS only (`POST /api/pairing/pair`); never logged (PAIRING-22) |
| "Too many wrong pairing codes… try again in N minutes" and the `CODE_REFUSED` words | the core's own words | the device that sent the code |
| The device cookie, set when a code is spent | the core (a random 256-bit secret) | that device's browser or icon, `Secure; HttpOnly`, as PAIRING-26 |
| The confirmation of Make main: the two devices' names | the core, from each device's own `User-Agent`, which that device controls | the PC's own page and `gameslate pairing`'s terminal only |
| The `hello`, the live state and every broadcast of the WebSocket | the core and the game's memory, through the plugins' packs | a paired device or the PC only; never an unpaired one (PAIRING-69) |

**Anything a plugin controls is hostile.** No field above holds plugin text: the unpaired page and
every answer an unpaired device gets are the core's own, and it gets no plugin's name, id, notice
or error. What a plugin made (`/local-assets/`, `/registry/`) is refused to an unpaired device.

## Open questions for the lead

1. **The short code's shape.** Pick: **eight digits** (10^8 to guess; easy to type on an iPad;
   shown as "1234 5678"). The alternative is a word list or eight letters and digits, harder to
   read aloud and to type on a phone. With the 5-tries-per-address limit alone, eight digits are
   not enough against many addresses, so PAIRING-77 adds the whole-code cap of 5 wrong tries.
2. **A whole-code cap on wrong tries (PAIRING-77).** Pick: yes, 5 wrong typed codes in total end the
   pending code (the player presses Add a device again). The cost is that anyone on the Wi-Fi can
   end a pending code by guessing wrong five times, which is a nuisance, not a way in; the link's
   own codes need no cap.
3. **Who may move the main device, and what becomes of the old one (PAIRING-79).** Pick: the PC
   alone (its page and `gameslate pairing main`), and the old main device **stays paired** without
   managing rights. The alternatives are the main device too (then a lost main device is not
   replaceable, which is the problem), or removing the old one (harsher than "move").
4. **What `/healthz` tells an unpaired device (PAIRING-70, item 7).** Pick: `{ ok: true }` only
   (`install-open.ts`, `loop-watch.ts`, `tools/*` read `activeGameId` and `seq` on loopback, which
   is the PC). The alternative is dropping the route's open level altogether; `gameslate` tools and
   the install probe use it from the PC, so nothing needs it from the network.
5. **The app's own files to an unpaired device (PAIRING-70, item 1).** Pick: serve them, and draw
   the unpaired page in the app, because an iPad's icon holds the bundle already and must end on
   the same page. The alternative is a separate small page served in place of the app to an
   unpaired device: it holds less, but an icon opened offline from its cache would still show the
   old app, and there would be two pages to keep in step.
