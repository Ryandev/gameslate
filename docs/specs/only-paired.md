# Only a paired device gets in (#929)

**Decided (the maintainer, 2026-12-28):** "yes no pairing-token no access at all". This replaces the
2026-12-18 rule that any device on the network may view, and that an unpaired one may change pins
and notes (PAIRING-16, [pairing.md](pairing.md)). The maintainer had believed viewing was already
behind pairing. #928's points 1 and 2 are covered here; its point 3 (Spoilers with no game) stays
there.

Until it is built, PAIRING-16 and the routes it lists stay as they are. Each criterion below is in
italics with "(not built)" after its id, as [README.md](README.md) asks, so the trace asks no test of
it; building it makes it bold, with its test, in the build PR. The ids are PAIRING-69 to PAIRING-82
(the next free after PAIRING-68, checked 2026-12-28 with `yarn spec:next-id PAIRING`; take them
again with it before the build PR).

The words used: **paired** is a device the PC paired (its cookie over https, PAIRING-26); **the PC**
is a request from this computer itself (PAIRING-10); **unpaired** is any other device that can
connect, over http or https. A route's **level** is its `who` in `packages/daemon/src/http/routes.ts`
(anyone, paired, primary, pc).

## What an unpaired device may reach

- **PAIRING-69** An unpaired device gets nothing about the player: no
  game state, no map, note, pin, plugin, setting, update, permission, problem record, guide, storage
  figure, disc or device list, not which game is being played, and not the sites of the guides the
  player saved (PAIRING-70, item 1). This holds over HTTP and over the WebSocket, and by **every
  way in**: https, plain http from the network, and **loopback http that is not the PC** (a proxy
  on the PC that passes a request on, or a request with a foreign `Host`: PAIRING-10 does not call
  that the PC). The PC decides it in each route and at the WebSocket's upgrade, never the page.
  Today's rule is the reverse (PAIRING-16 lists what an unpaired device may _not_ do); the build
  makes **paired** the level of every route and message but the short list in PAIRING-70, and the
  level is checked before the route's own checks (PAIRING-43). A device whose cookie is wrong,
  expired or from before a Remove or a factory reset is unpaired. Proved by: a daemon test that
  sends each route of the table in PAIRING-71 without a cookie by all three ways and finds the
  refusal ("Only a paired device can do this", or the landing page on plain http, PAIRING-03) and
  none of the route's own answer, in the status, the headers and the body; and a WebSocket test that
  opens `/ws` without a cookie by the same three ways and is refused at the upgrade, before any
  `hello` (`ws-session.ts` sends the live game's id, state and the player's pins and notes in it),
  and with a paired device's cookie is let in.
- **PAIRING-70** What stays open to an unpaired device is this list and no
  other, each with why. Everything else is refused.
  1. **The app's own files**: a GET of a path no route takes (`serveWebApp`: the page's HTML,
     scripts, styles, fonts, icons, `manifest.webmanifest`), because the unpaired page (PAIRING-72)
     is drawn by them and a Home Screen icon already holds them. They hold nothing of the player:
     they are the build's. A path under `/api/` that no route takes answers 404 as JSON, never the
     page. **They carry no word of the player's guides:** `http-routes.ts` sends every page with
     `contentSecurityPolicy(ctx.guides.frameOrigins())`, which lists the sites of the guides the
     player saved in a header; an unpaired asker (and a missing path) gets the strict policy with
     no guide site, and the page reloads its document once it is paired, or its guides stay
     blocked. Proved by: a test that saves a guide, asks for `/` and for a missing path with no
     cookie, and finds its site in no header and no body (and with the paired cookie finds it in
     the policy, as today).
  2. **`GET /api/pairing`**, answering an unpaired device `{ asker: 'unpaired', hasMain }` and
     nothing else (`PairingViewSchema`, PAIRING-64): whether the page has to say "not paired" or
     that Mabel was reset (PAIRING-72, 73).
  3. **`POST /api/pairing/pair`**, spending a code (PAIRING-11, 12, 26), over https only, from the
     page's own origin, limited as PAIRING-77 says.
  4. **`POST /api/pairing/claim`**, only while Mabel has no primary device (PAIRING-59, 73);
     refused with "Mabel already has a primary device." otherwise.
  5. **The certificate steps** (`certificateRoutes`, PAIRING-30, 33): `GET` Mabel's certificate
     (`CERTIFICATE_PATH`, never a key) and the probe image (`PROBE_PATH`), and, on plain http from
     the network, the landing page (`GET /`, PAIRING-03, 04) and nothing more of it.
  6. **`GET /api/app-build`**, the build's id (a string the core made), so an icon that holds an
     old build reloads after an update (PAIRING-78) instead of staying on the old page.
  7. **`GET /api/hostnames`, `GET` and `OPTIONS /api/ping`**: the PC's own names (the ones the
     browser already used to reach it; the landing page already shows them), its one https name
     (`httpsName`, PAIRING-100: the certificate that any device is shown already holds it) and
     `{ ok: true }`.
  **`GET /healthz` is not on the list: its level is `pc`** (the lead's answer, 2026-12-28). It
  answers `activeGameId` and `seq` today to anyone (`serveHealth`); every caller (`install-open.ts`,
  `loop-watch.ts`, the `tools/*` scripts, `mabel status`) asks through loopback, which is the
  PC. A device on the network gets the refusal like any other route.
  Not on the list, and so refused to an unpaired device: `POST /api/network` (PAIRING-82), `GET
  /api/disc`, `/api/problems*`, `/api/guides*` and its icons, `/api/plugins`, `/api/maps-built/`,
  `/api/plugin-notices/`, `/api/updates`, `/api/uninstall`, `/api/packs/`, `/local-assets/`,
  `/registry/`, `/healthz`, and every WebSocket message (`WS_MESSAGE_WHO`: resync, spotlight,
  trail, pin:done, pin:resetGame, pin:custom:upsert, pin:custom:delete).
  Proved by: PAIRING-71's test, and item 1's test.
- **PAIRING-71** One test goes through every route and fails for any
  nobody listed. `packages/daemon/src/route-levels.test.ts` already builds the daemon's whole
  table (`routesFor` over a context with every module present, plus `networkHttpRoutes`, plus
  `WS_MESSAGE_WHO`) and has a row for each route's level. It gains one list, `OPEN_TO_UNPAIRED`,
  exactly PAIRING-70's items 2 to 7 by method and path (item 1 is the fall-through, tested below),
  and the test: (a) every route whose `who` is `anyone` is on the list, and every list entry is a
  route with `who: 'anyone'`, so a route added as `anyone` and not written here fails, and a route
  on the list that was removed fails; (b) no WebSocket message type is `anyone`; (c) a GET of a path
  no route takes, unpaired, is the web app's own file or 404, and a GET of `/api/` plus a name no
  route takes is 404 JSON, each checked **in its headers as well as its body**; (d) for each route
  not on the list, a request with no cookie is refused by the level and `handle` never runs (a spy
  on each route's `handle`, as the file does today for PAIRING-43), and the same for `/ws`, **over
  all three ways in of PAIRING-69**: https, network http, and loopback http through a proxy or
  with a foreign Host. The build also changes `who: 'anyone'` to `'paired'` on the routes
  PAIRING-70 does not list: control.ts (`/api/plugins`, `/api/maps-built/`,
  `/api/plugin-notices/`), problem-routes.ts (`/api/problems`, `/api/problems/page`,
  `/api/problems/reported`), guide-routes.ts (`/api/guides`, `/api/guides/icon/`),
  update-routes.ts, uninstall.ts, pack-routes.ts, file-routes.ts (`/local-assets/`, `/registry/`),
  network-access.ts (`GET /api/network`; `POST /api/network` as PAIRING-82 says), `GET /api/disc`,
  `/healthz` (to `pc`), and the `WS_MESSAGE_WHO` rows. Proved by: that test, with a deliberate
  extra `who: 'anyone'` route in a temporary run failing it.

## What the unpaired device is shown

- **PAIRING-72** An unpaired device that finds Mabel has a primary
  device gets one page, whatever address it opened, and it is **the page a Home Screen icon opens**.
  Under its head (PAIRING-130), and the offer of PAIRING-100 where it is made, is where the
  eight digits (PAIRING-75) are entered, with its hint and button (PAIRING-131), and under them the help
  (PAIRING-134; the maintainer, 2026-12-29). The field is shown only where the page is https, and where it isn't
  (plain http) it says why in its place: "Open this page at its secure address to type a code."
  It shows no game, no plugin, no setting, no device name and no
  navigation to any of them: the app's bar, tabs and Settings are not drawn. Its help names the
  address for the PC itself, http://localhost:<port> (the PC's own browser is the PC only at that address,
  PAIRING-73; the PC serves http and https on one port, so the port is the one the page was opened
  on, and a page whose address shows none says its scheme's own, 443 for https and 80 for http). It has no link to the certificate
  steps (PAIRING-04): a page that loaded over https has already got past the certificate, and one
  that could not never loads. It asks the PC nothing but PAIRING-70's list and opens no
  WebSocket. **It learns that something changed:** it asks `GET /api/pairing` whenever its socket
  closes or cannot open, and on a slow timer (every 3 seconds, as PAIRING-40's page does) while it
  is unpaired, so a device the PC then pairs leaves it without a reload; and on an `unpaired`
  answer it **drops the state it holds**: the player's data on the device (custom pins and notes,
  completed pins, events, chat, the last game) and the page's kept packs and meshes, so a removed
  device with the PC off doesn't say "Last played" again; the device's own preferences and its own
  AI key stay, and it is never done by reloading, for with no primary device a reload claims. While
  the PC hasn't answered the page says "Connecting to your PC…", and every request it makes here
  is given up on after a few seconds and taken for no answer (the app is let in, to say the PC is
  off). A link's code is spent here only when the device is unpaired with a primary device existing:
  on the PC itself, with no primary device, or with the PC unreachable, the code stays for the app,
  which says its refusal (PAIRING-42). A `#carry=` in the address is taken off, unstored. The
  page's failure reports start only once the app is let in. **It never claims by itself.**
  PAIRING-59 says only the app's own opening claims, and only when this page's own opening read saw
  Mabel with no primary device: after a failed opening read, "no primary device" sends the app to
  this page, and while the app's own claim is on its way, a read that began before it settled
  is ignored. With the timer above, a guest's phone left on this page would otherwise become the
  primary device seconds after a factory reset. When the answer says Mabel has no primary device, the
  page says only "Mabel was reset. Reload this page to make this device the primary device." with
  a Reload button, and sends no claim; a reload is the opening that claims. The page is the app's own,
  drawn from `PairingViewSchema`'s `unpaired` answer, so an icon that holds an older copy still
  ends on it. Proved by: a web test that renders the app with the unpaired answer and finds the
  field and the help under it, and no bar, no Settings and no request but `/api/pairing`; a test on
  plain http that finds the field hidden with its reason; a test of Remove under an open paired
  page (the socket closes, the page asks `/api/pairing`, finds `unpaired`, and shows the page with
  none of the old state); and a test of a factory reset under an open unpaired page that sends no
  claim and says it was reset; and PAIRING-71's refusals for all the rest. (The door is
  `panels/PairingGate.tsx` over `hooks/usePairingGate.ts`, tested in `panels/UnpairedPage.test.tsx`
  and, through the real `App`, in `App.test.tsx`; the app is not mounted for an unpaired device, so
  it has no socket.)
- **PAIRING-100** The unpaired page, opened at the PC's IP address over https, looks by itself for
  the PC's `.local` name: it asks the PC for its one https name (PAIRING-05) and tries it from this
  device, with no press. **A name this device can open is recommended above the code**, directly under the page's
  head (PAIRING-130): "Pair at your PC’s name instead. It keeps working if the PC’s address
  changes.", then **Open <name>**, the main button, and **Stay here and pair**, the plain one. **A
  name that can't be opened, or doesn't answer in 3 seconds, is not mentioned.** Finding it opens
  nothing: only the press does.
  - **Nothing moves under a finger.** While it looks, the page keeps the line it opened with,
    "Connecting to your PC…", and is then drawn once, with the offer or without. So nobody is
    typing a code when an offer comes, and an answer after the limit changes nothing. (Drawing the
    code first would push it down the screen as the name is found, mostly well within a second.)
  - **Stay here and pair** takes the offer away, keeps what was typed, puts the focus on the code and
    is remembered for this address: the name is not looked for here again. A page left or
    reloaded with no answer asks again. So does one whose Open was pressed: that player wanted
    the name.
  - It is not looked for at a `.local` name, on plain http, with a code in the page's link
    (PAIRING-101), or on the page that says Mabel was reset, which is shown at once.
  - Only the https name the PC gives is tried, never one made from its host name: where another PC on
    the network had that first, this PC is `<pc>-2.local`, and `<pc>.local` is the other one, where the
    code would then be typed. A PC with no https name, or that gives none, is no offer. An IPv6
    address is an IP address here too.
  - Open is a step in the browser's history, so Back returns when the name, tried as the page opened,
    can't be reached any more.
  - What an older page kept when its Check or × was pressed doesn't count as staying: Check was for
    the name.
  - **A device that went past the browser's warning at the IP address, and doesn't trust Mabel's
    certificate, is offered nothing:** that yes was for the address alone, so the try at the name
    fails. That is as it should be: at the name it would meet the warning again. The page can't tell
    this from a name that isn't found, so it says neither. With the certificate installed the offer
    comes.

  The device's cookie belongs to the address it was given on (PAIRING-10), so a move after pairing
  loses the pairing: that is why it is asked first (#978). (**Decided, the maintainer, 2026-12-31,
  #1349:** "change the pairing page to recommend the redirect if it works over pairing first & dont
  ask for the check just do it in the background & then ask about the redirect or not"; it replaces
  the offer with a Check button and a ×, and its line for a name out of reach.) Proved by: web tests of
  each of these through the real door, but the certificate; `tools/ui-check-host-switch.mjs`, in
  Chromium and WebKit under the page's own policy, at two phones' sizes and an iPad's.
- **PAIRING-101** A link's code (a scanned QR code) is spent where the link was opened, at once
  (PAIRING-42), and the name of PAIRING-100 is looked for only when there is no code in the link. **No
  code is ever put into another address:** the move to the `.local` name carries nothing after the
  path and query, so no code (half typed or whole), no settings, and no cookie or key, which belong
  to the address they were given on (carrying one would be a new way to hand out a key). The try of
  a name carries no cookie either. A code sent while it looks (a link opened in the same tab) ends
  the look, with no offer after it; while a typed code is on its way the name can't be opened, the
  offer stays where it is, and a refusal leaves both open again. (the
  lead's decision, #978, 2026-12-28; #1349) Proved by: web tests that a link's code is spent at once
  and no name looked for, that the address the move opens holds the name, the path and the query and
  nothing else, that a code sent while it looks ends the look, that Open does nothing while a code is
  being sent, and that the try is sent without credentials.
- **PAIRING-146** On a device paired at the PC's IP address, primary or not, Settings → Share looks for
  the `.local` name as PAIRING-100 does, each time it is opened and whether or not the player stayed
  there before. When this device can open it, the page's last row is **Open <name>**: "It keeps
  working if the PC’s address changes. You pair this device once more there."; on the primary device
  the second sentence is "You pair once more there, and make this the primary device again on the
  PC." It is a link to the name with nothing in it but the path, so Back returns, and this address
  stays paired. It comes last because it comes late: nothing is under it to move. Nothing is said when
  the name can't be opened, and nothing asked at a `.local` name or on the PC's own page. (#1349; the
  way back to an offer that pairing first took away) Proved by: web tests of the row, its words on
  both kinds of device, its address, and each place it isn't.
- **PAIRING-130** The page an unpaired device is shown starts with the app: its icon, its name
  ("Mabel") and a short heading ("Pair this device"), one under the other in the middle, above
  the offer and the code field, and not on the page that says Mabel was reset. It is not in the middle of a sentence. (the
  lead session, #983, 2026-12-29) Proved by: a web test that the first thing in the page is the icon
  (the app's own `/icon.svg`, which an unpaired device may fetch), the name and the heading, before
  the field.
- **PAIRING-131** On the unpaired page the code is entered in eight boxes, one a digit, in two groups
  of four as the PC shows it, under "Enter the code shown on your PC". They are together as wide as
  the help below, with a **Pair** button of that width under them. The boxes show one real field,
  which that line names to a screen reader: it brings up a phone's number pad and takes its code
  autofill, a pasted "1234 5678" or "12345678" (a whole code takes the place of what was there), and
  backspace. The field's own text, caret and ground can't be seen, but the field itself isn't made
  invisible: iOS would offer no Paste on it. Digits of any script count (an Arabic keypad's,
  full-width ones); anything else is dropped, and so is what follows the eighth. While the field has
  the focus one box has an accent edge: the next to fill, the last when all are full, or a filled
  one that was tapped, whose digit the next key replaces. Pair is dimmed, and does nothing, until the
  eight digits are in, and then the accent colour; nothing is sent until it or Enter is pressed, and nothing again until the PC has answered, so
  a code of the wrong shape can't be and has no message. What the PC refuses is said directly under
  the boxes, as an alert, and the digits stay to be corrected. The boxes and Pair are at least 44 px
  high, Pair's word reads in both states, and the field's text is at least 16 px (iOS zooms the page
  into a smaller one). (the maintainer, 2026-12-29, from a picture: "each code has a box", "we need
  to hint at what to do"; it replaces a row each for the label, the field and its button, #983)
  Proved by: web tests of the field, its name, the boxes, Pair's state, a paste and a refusal; and
  `tools/ui-check-unpaired.mjs`, which types and pastes a code and measures the boxes, Pair and its
  contrast in Chromium and WebKit, at a phone's, a small phone's, a tablet's and a phone on its
  side's size, and a phone's at 200%.
- **PAIRING-134** Under the code's boxes and Pair, and set off from them, the unpaired page has its
  help, always there: three questions, all closed at
  first. Each is a full-width button of 44 px or more with a chevron, worked by key too; pressing
  one opens its answer and closes any other, and pressing the open one closes it. An answer doesn't
  repeat its question's words:
  - **How do I pair?** As bullet points: On your PC, open Mabel / Go to Settings→Share / Press
    Add a device / Type the code here and press Pair. Over plain http, where there are no boxes, the
    last is: Open the address it shows, follow the steps, and type the code there.
  - **Why am I seeing this?** Only devices you’ve paired can open Mabel. This one is new to your
    PC, or was removed from it. A Home Screen icon you deleted and added again counts as new.
  - **How do I stop seeing it?** Pair once, and it won’t come back. Then, on a line of its own:
    Using the PC itself? Open http://localhost:<port> there instead.

  "Settings→Share" has no spaces round its arrow, and it, "Add a device" and the address never
  break over a line they would fit on. Turning sharing off and Make primary aren't here: they are Settings' on the PC.
  (the maintainer, 2026-12-29: "a mix bag between how to pair, why am I seeing this & how do i not
  see this"; "I want bullet points for instructions here"; "drop the i icon, keep the help visible,
  on load have the accordian collapsed & drop 'Type the code from the PC.' under the text field")
  Proved by: web tests of the words, the buttons' states, all closed at first and one answer at a
  time; and `tools/ui-check-unpaired.mjs`, which opens each answer by key and measures the page.
- **PAIRING-135** What stands in for the app before a device is let in (the unpaired page, with or
  without its field, the page that says Mabel was reset, and "Connecting to your PC…") is in the
  middle of the screen, across and down. When it is taller than the screen it starts at the top and
  scrolls to its end, with nothing cut off, and it never runs off sideways, a phone's page at 200%
  (195 px wide) included. (the maintainer,
  2026-12-29: "center it (horizontal/vertical)") Proved by: `tools/ui-check-unpaired.mjs` on each
  of the four.
- **PAIRING-132** A code the PC will not take gets one line, the same for a code that was never
  made, one that was used, one cancelled and one that ran out, so a guesser learns nothing: "That
  code didn't work. Check the eight digits, or get a new code on the PC." The PC gives the same
  status and the same text for each. It replaces PAIRING-11's "This pairing code has expired or
  was used." (the lead session, #983, 2026-12-29) Proved by: a daemon test that a wrong code and a
  spent code get an identical status and body, and that the body is this line; web tests that the
  page and the refused banner show what the PC sent.
- **PAIRING-133** A code that came in a link (a scanned QR code) and is refused says "That code
  didn't work. Get a new code on the PC." on the unpaired page: somebody who scanned a link never
  saw eight digits to check. The PC's answer is unchanged (PAIRING-132: one status and one text for
  a wrong, used, cancelled or expired code); the page chooses its line from how the code came, so
  it depends only on what the device sent and tells a guesser nothing. A typed code's refusal, and
  any other reason (a slow-down, PAIRING-77), are said in the PC's own words as before; the in-app
  refused banner for a link opened in a paired app is not changed. (the lead session, #983,
  2026-12-29) Proved by: web tests that the link's refusal is the shorter line and a typed one the
  PC's, and that another reason is relayed; and `tests/pairing-refused-words.test.ts`, which holds
  the web's copy of the PC's line to the daemon's.
- **PAIRING-73** The PC's own browser is unchanged **at the PC's own
  address**: a request from this computer, to `localhost` or `127.0.0.1`, is `pc` (PAIRING-10) and
  reaches everything as today, with no cookie and no pairing, including with no primary device. It is
  not unchanged when the PC's browser opens Mabel by its network name or address (the
  `.local` name, the PC's IP, the https link): that request comes through the network side and is
  an unpaired device like any other, so it gets PAIRING-72's page, which says to open
  `http://localhost:<port>/`. With no primary device yet (a new install, or after a factory reset),
  the first device to load Mabel still claims it (PAIRING-59), whether it is the PC's browser
  or a phone: while there is no primary device, an unpaired device is let reach the app's own files
  (item 1) and `GET /api/pairing` and `POST /api/pairing/claim`, and **nothing else**; the claim
  pairs it (cookie, and the primary device record), and only then does it read anything. A second
  device, or a second claim at once, finds the primary device exists and gets PAIRING-72's page.
  Proved by: the existing claim tests (`claim.test.ts`) keep passing; a daemon test with no primary
  device in which an unpaired device's GET of `/api/plugins` and `/ws` are refused before and
  after another device's claim, while its own claim succeeds and the same two then work; and one
  test row in which a request from this computer to its own network name gets the unpaired
  refusal while the same request to `localhost` is `pc`.

## Closing, and getting back in

- **PAIRING-74** Removing a device, and a factory reset, close the
  device's open connections at once, and what it opens next is refused. PAIRING-14 and PAIRING-62
  already close its WebSocket and its kept HTTP connections (`closeSockets`); what is new is what
  follows: the page that reconnects at once (PAIRING-40) is no longer "unpaired, viewing only"
  (PAIRING-14's last sentence) but gets the upgrade refusal of PAIRING-69 and PAIRING-72's page,
  which it finds because it asks `GET /api/pairing` when its socket closes (PAIRING-72). "At once"
  is measured on the server: the daemon destroys the socket **before it writes the answer** to
  the Remove or the reset (the order at the client is not promised), and nothing sent on it
  afterwards is delivered. Proved by: daemon tests that open a paired socket and an open HTTP
  connection, and (one test) remove its device and (another) factory-reset: the server's own
  record shows the socket destroyed before the response is written, the next `/ws` upgrade is
  refused, and `GET /api/plugins` with the old cookie is refused; and PAIRING-72's test of Remove
  under an open page.
- **PAIRING-83** A code's 15 minutes (PAIRING-11, 75) are read on both clocks, and the code ends
  when either says they are over (#941). The monotonic clock stops while the PC sleeps on Linux
  (`performance.now` is libuv's `uv_hrtime`, `CLOCK_MONOTONIC`, which does not count suspend), so
  a code made, then a night's sleep, would have been alive on waking while the wall clock had moved
  on. A wall clock stepped forward ends a code early (the safe side: Add a device makes another),
  and one stepped back changes nothing, for the monotonic clock still ends it. Whether Windows'
  counter runs in sleep is not documented by Node, so nothing relies on it. Proved by: store tests
  that move only the wall clock by 15 minutes and find the code refused and gone from the list,
  that move only the monotonic clock and find the same, and that step the wall clock back an hour
  and find the code still ends on the monotonic clock.
- **PAIRING-75** A Home Screen icon can be paired from inside itself, by
  typing a short code. An iPad's icon has its own cookies and no address bar, so a link opened in
  Safari reaches the browser and not an icon that is already there. Add a device (the PC's page, the
  primary device's page, `mabel pairing`: PAIRING-11, 60) makes, beside the code's link, a
  short code of **eight digits** (decided by the lead, 2026-12-28; shown as "1234 5678"), and **a
  code, both halves, lasts 15 minutes** and works once (`CODE_LIFETIME_MS` goes from 5 minutes to
  15: pairing an iPad ran out of time twice on 2026-12-28; the cap of PAIRING-77 on typed codes is
  what makes the longer time safe). The short code is a second secret held for the same pending
  code, spent through the same `POST /api/pairing/pair` as `{ code }` (the route tells a typed
  code from a link's by its shape, as `CODE_PATTERN` does for the link's), so one spend pairs the
  device and ends both, and it takes the digits with or without a space after the fourth. It pairs
  the page it is typed into: the cookie is set in that page's own browser or icon, which is the
  point. Proved by: daemon tests that add a device, spend its short code from an address with no
  cookie and find the device paired and the link's code dead (and the other way round), and that
  a code made 14 minutes ago works and one made 16 does not (on an injected clock).
  - _(not built: slice C, #929) The rest of the web half of PAIRING-75, built with PAIRING-72's page:
    the unpaired page has the field for the
    eight digits as its first line (it says the PC's own words on a refusal, `CODE_REFUSED`, or a
    slow-down, PAIRING-77), and a web test types the digits into that page and finds the paired page
    after the answer. Until then a typed code can be made and spent, but no page shows or takes it._
- **PAIRING-115** Add a device shows the short code as the PC made it (`shortCode` of `POST
  /api/pairing/add`, "1234 5678", four and four), a digit to a box, in the second step of its page
  (PAIRING-141; until 2026-12-29 a line under a QR code). It is shown only on that page
  (PAIRING-76), and the page sends nothing new for it: the code is not in a URL, a request or a
  log. Proved by: a web test that finds the digits in their boxes, and nowhere in the QR code or an
  address. (the lead's decision, #988, 2026-12-29)
  - Once wrong tries have used up the typed half (`typedUsedUp` of the code's entry in `pending`),
    the digits are not shown (PAIRING-142). Leaving the page or closing Settings drops the code from
    the page's memory, so coming back shows Add a device, not the old digits (#983, review of #987).
- **PAIRING-76** The short code is shown only on the page that pressed Add a device and in
  `mabel pairing`'s terminal, never in
  the Devices list, a log, `GET /api/pairing`, `mabel status` or a report (PAIRING-22). The PC
  stores it hashed, as it stores the link's code, but that protects nothing for eight digits (ten
  to the eighth hashes can be tried in seconds by whoever reads the file): it is not offered as
  protection. What protects an eight-digit code is PAIRING-77's cap and the code's short life.
  Proved by: PAIRING-22's existing test of what logs and answers hold, run with a short code
  made.
- **PAIRING-77** Guessing a short code is limited as the link's codes
  are, and more tightly. The numbers are the code's (`packages/daemon/src/pairing/store.ts`,
  PAIRING-26): **`WRONG_CODES_ALLOWED` = 5** wrong codes from one address (the socket's remote
  address) in **`WRONG_CODE_WINDOW_MS` = 10 minutes** slow that address until the window ends,
  with HTTP 429 "Too many wrong pairing codes from this device: try again in N minutes", whether
  the next code is right or not; at most 1024 addresses are remembered
  (`MAX_THROTTLED_ADDRESSES`), the oldest forgotten first. That is the **address limit**, and it
  is kept apart from the cap below. A typed and a linked code count in the same address tally.
  Eight digits are far fewer than a link's 128 bits and the tally is by address, so the pending
  code also has a **cap**: after **5 wrong typed codes in total from any addresses** while it
  waits, the **typed half** ends (the link keeps working, and the PC's answer for that
  code says its typed half is used up, `typedUsedUp`). The cap
  never ends the link, so five wrong tries by anyone on the Wi-Fi can't stop the owner pairing;
  and a try that is refused with 429, and a wrong code of the link's shape (not eight digits),
  **do not count** towards the cap; nor does a right code whose typed half is used up (it is
  refused, but it is a match, and spends none of the other waiting codes' tries). A wrong typed
  code counts against every pending code. The numbers (5, 5 and 10 minutes) are each asserted by a
  test. Proved by: `store-typed-code.test.ts`, with the two apart: (a) the cap on
  its own, with the address limit made large: five wrong typed codes from five addresses end the
  typed half and the link still pairs; a sixth, right typed code is refused; (b) the address limit
  on its own, with the cap made large: the sixth wrong code from one address is slowed (429), the
  window ends it, **and a new code made after the five is still refused to that address**, so the
  test fails if the limit is removed; (c) a 429-refused try and a link-shaped wrong code leave the
  cap's count where it was.
  - _(not built: slice C, #929) The web half of PAIRING-77: the page that made the code is told
    "The typed code was used up: scan the code instead" when `typedUsedUp` is true, and offers a new
    one. Slice C builds it, with the code on the Add a device page and the field on the unpaired
    page (PAIRING-75)._
- **PAIRING-78** After an update, a device that only ever viewed lands on
  PAIRING-72's page, and the release notes say so. Such a device holds no record (a viewer was
  never paired: no cookie, nothing in `pairing.json`), so nothing is migrated and nothing is
  removed: it is unpaired by the new rule, and its next request is refused. The line the build adds
  to the release's notes (`release-notes/<version>.md`, `.claude/rules/commits-and-releases.md`) is: "Open
  Mabel on the PC first. Only a paired device can open Mabel now. A phone or tablet that
  only looked, with no pairing, now shows 'Pair this device': on the PC choose Settings,
  Share with another device, Add a device, and scan the code or type its short code." An installed
  copy that updates through `updates.md` shows the same line in what it says about the build.
  Proved by: a daemon test with a `pairing.json` from the previous version (a device, a primary
  device) in which the paired device still works and a request with no cookie does not
  (`http/only-paired-update.test.ts`). **The line is a step done by hand**: the person who cuts the
  first release that holds this rule puts it in its notes. No check in
  `tools/release-manifest.mjs` requires it, because a check on every tag message would hold every
  later release to a line that is only true of this one.
- **PAIRING-79** The primary device can be moved to another paired device
  from the PC itself, without a factory reset (the pick, with the lead's findings 5 and 7). Today
  losing the primary device leaves only the reset (PAIRING-60, 62). The PC's own page (Settings →
  Share with another device → Devices) gets **Make primary** on every paired device that is not the
  primary one, and `mabel pairing main <id>` does the same in a terminal on the PC; **`mabel
  pairing list`** prints every device (name, last seen, main, id), and `mabel pairing main`
  with no id prints that list. The route is `POST /api/pairing/main`, level **pc**: the PC alone,
  not the primary device (so a lost or broken primary device is not needed to replace it) and not any
  paired device. The dialog shows each device's last seen as well as its name (an iPad's Safari and
  its Home Screen icon have the same name, so the name alone doesn't say which is which). It asks
  first, in a Settings popup (SETTINGS-160 to 162, 585): "Make <device name> the primary device?",
  its last seen, what goes ("<old primary's name> is no longer the primary device.") and what stays
  ("<old primary's name> stays paired."), with Cancel on the left, the default, and Make primary on the
  right; Escape closes only the popup; a press not confirmed changes nothing. While the PC
  answers, Make primary is disabled and Cancel does nothing. A refusal (the 404, the 409, a failed
  write) is said in the open popup in the PC's words (SETTINGS-432), not in the page's error, and
  is gone when the popup is opened again. On Yes the PC writes one record in `pairing.json` that names the
  new primary device (the write is one: if it fails nothing changes and the player is told), and in
  that same write **cancels every pending code**; it then **closes both devices' connections**, so
  their pages ask again and show their new level (PAIRING-40, 72, 74). The old primary device stays a
  paired device with no managing rights (PAIRING-60). With **no primary device yet** (the primary device
  was the PC's own browser, or after a reset) Make primary takes the claim for the chosen device. After
  it a second popup offers **Remove** for the old device next, since a lost device is the reason
  for moving the primary one; its Remove stays disabled for the first second it is up, so a
  double-click on Make primary can't unpair the old device. An id that is no longer paired is refused ("That device isn't paired
  any more."). When the primary device is the PC's own browser (no device record), Make primary still
  works and the PC's browser stops being the primary device; it is still the PC and manages everything
  (PAIRING-10). Proved by: pairing tests with three devices: only the PC may use the route (an
  unpaired device, a paired device and the primary device each get `ONLY_PC`), the record changes in
  one write that also cancels the pending codes, a failed write changes nothing, both devices'
  sockets close, the old primary device is refused `/api/pairing/add` after and the new one allowed,
  an id removed in between is refused, with no primary device the chosen one is the primary device, the
  dialog's No sends nothing and its Yes offers Remove; and the command's list prints name, last
  seen, main and id.

- **PAIRING-110** (PAIRING-79's follow-ups, #967) A move of the primary device never unpairs the device
  it demoted: the old primary device that was unseen for over 400 days stays listed in the very
  answer that says "<name> stays paired.", and the move is never turned into a 500 by a second
  write (the 400-day clean-up) that fails after the move was saved. **Chosen:** the clean-up spares
  the demoted device until it is next seen, removed or the PC restarts, so the answer is one write.
  Proved by: a store test with the old primary device unseen for 401 days.
- **PAIRING-111** `POST /api/pairing/main` answers `{ view, before }`: `view` is the PC's view as
  before, and `before` is who the primary device was as the PC saw it at the move, `{ id, name }` (the
  name as the list shows it, nothing else) or `null` when there was none or it was the PC's own
  browser. The dialog's offer to Remove the old primary device names that device, not whoever its own
  list held before the press, so a move made in a terminal in between does not point Remove at
  the wrong device. Proved by: a route test of the answer, a dialog test whose list is stale.
- **PAIRING-112** `mabel pairing main <id>` for the device that already is the primary device
  says "<name> is already the primary device." at once, without asking, and exits 0 (nothing changed,
  so nothing is wrong). Proved by: a command test that fails if it asks.
- **PAIRING-113** A request made by the primary device whose body is still on its way when the PC moves
  the primary device makes no pending code and changes nothing: the move closes the old primary device's
  connections (PAIRING-79), so the request is cut, not answered. Proved by: a route test with a
  body held open across the move (it fails if the old primary device's connections stay open).

- **PAIRING-82** **Decided (the maintainer, 2026-12-28):** "if turned off,
  only visible via localhost/127.0.0.1. The UI is currently read only without a pairing token,
  which was not the goal: it should have no access without a pairing token, and this toggle
  controls whether the UI is visible outside of the machine." So the network switch (Settings →
  Share with another device, NETWORK-01 to 06) means exactly two things. **Off:** Mabel is
  reachable from this computer only (127.0.0.1 and ::1), as today. **On:** other devices can
  connect, and only a paired device gets anything (PAIRING-69). The author's consequences (the
  lead settled them, 2026-12-28: paired or the PC only):
  1. `POST /api/network` is for a paired device or the PC, never an unpaired device: turning the
     switch **off** is **paired** (or the PC), and turning it **on** stays the PC's alone by its
     body (NETWORK-10: nothing else can reach it while the switch is off). NETWORK-04's "taken
     from any device that can connect" is replaced.
  2. The landing page has no switch-off button; what is open is the **route**: PAIRING-03 has plain
     http answer `POST /api/network` with `{ "lan": false }` (`networkHttpRoutes`) to any device.
     That route goes from the landing's list, and an unpaired device can't turn the sharing off: it
     is done in Settings, on the PC or a paired device. PAIRING-72's page doesn't say so (it did
     until the maintainer cut its help to pairing, 2026-12-29, PAIRING-134). A paired device's Settings keeps its switch, and
     still says turning it off disconnects that device too (NETWORK-04's second half).
  Proved by: `route-levels.test.ts` has `POST /api/network` as `paired` (an unpaired device with no
  cookie is refused and the switch is not turned off; the PC and a paired device may), `{ lan: true
  }` from a paired device still refused by its body; a test that `networkHttpRoutes` holds no
  `POST /api/network` and a plain-http POST of `{ lan: false }` from the network is the landing
  page.

## Where the old words are

- **PAIRING-80** Every place that says an unpaired device may view, or
  that "any device on the network can see" what Mabel shows, says the new rule: nothing without
  pairing. The places found by `grep -rnIi` on 2026-12-28 (the build PR re-runs it and removes this
  list's last line only when each is fixed):
  - **PRINCIPLES.md** 5 "Closed until you open it" (line 111-112: "changing plugins, builds or
    updates is limited to devices you paired"; it must say that opening Mabel is too, and its
    "Held by" cites NETWORK-01 to 03 and PAIRING-16, which becomes PAIRING-69 to 71), and
    `tests/principles.test.ts:123`, which pins "any device on the home network, paired or not
    (PAIRING-16)" in the WINGAME-18 table of windows-memory.md.
  - **README.md** line 81-83 ("anyone on your network can see what Mabel shows; only a device you
    pair on the PC can install plugins or build maps").
  - **The website**: `tools/site/sections.mjs:97` ("Any device on your network can look. Only a device
    you add can install plugins or build maps…") and, where the pages are built from it, the built
    site text; `tools/site/sections.mjs:14` and `:92` ("Let other devices on this network connect")
    stay true but are read with it.
  - **Words the app shows**: `packages/sdk/src/pairing.ts:76` (the https page's security note,
    "Any device on your Wi-Fi can see what Mabel shows and change pins and notes; only devices
    you pair can install plugins or build maps", also copied into `packages/daemon/src/cli/commands.test.ts:153`
    and `docs/specs/pairing.md:1269-1271`), `packages/web/src/panels/ConnectCard.tsx:40-41`
    ("Devices on your network can now see your game", "Devices on your network can see your game:
    this PC keeps it that way."; with `docs/specs/first-run.md:21, 22, 111, 174`), and
    PAIRING-17's Settings text ("Only a paired device can change plugins or build maps", pairing.md).
  - **Code comments that state the old rule**: `packages/daemon/src/http/ws-session.ts:45-49, 260`
    ("any screen on the network may change pins and overlays"), `routes.ts` (`Who`'s comment cites
    PAIRING-16), `tls/certificate-reset.ts:13`, `server-access.test.ts:17`.
  - **Specs** (this folder): pairing.md lines 6, 34, 205, 323, 582, 590, 654, 728, 1056, 1092 (PAIRING-16's
    text, replaced), 1165, 1271; network-access.md:42 and NETWORK-04 (any device may turn it off, PAIRING-82); windows-memory.md:155, 174;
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
  - **PAIRING-26's own words** ("Pairing codes and device secrets are at least 128 bits"), and the
    accepted IPv6 risk that rests on them (pairing.md, "Wrong codes from IPv6 privacy addresses.
    Accepted (2026-12-18)": the slowing counts by address, and a device on IPv6 can take a new
    one). An eight-digit typed code is not 128 bits, so PAIRING-26 says what holds for it
    instead: the cap of PAIRING-77, not the number of bits, and the accepted risk is re-read for
    it: a device that changes address can no longer start the five tries over, because the cap
    counts all addresses together.
  Proved by: a test that greps the files above for the retired sentences ("may view", "can see what
  Mabel shows", "Any device on your network can look", "paired or not (PAIRING-16)") and finds
  none outside this spec's own history lines (`tests/only-paired-words.test.ts`). Not covered by
  that test, because they are the maintainer's: the `.claude/` files in the last-but-one item, and
  PAIRING-16's and PAIRING-17's own text, which stay as decided and are replaced by this spec's
  ids.

## An iPad that reads as a Mac (#983)

An iPad's Safari sends a Mac's `User-Agent`, so the Devices list read "Mac · Safari" for it
(PAIRING-13). **Decided (the lead, 2026-12-29):** the page sends one more word of its own, whether
it has a touch screen, in the two bodies it already posts, and the PC picks between its own fixed
labels with it.

- **PAIRING-120** The body of `POST /api/pairing/claim` and of `POST /api/pairing/pair` may carry
  `touch`, one optional boolean, and nothing else beyond what each took before (`code` for the
  pair). The schema is strict: a `touch` that is not a boolean (`"yes"`, `1`, `null`) or any other
  extra key is a 400 "invalid body", as any malformed body is, and pairs or claims nothing.
- **PAIRING-121** `touch` matters only when the `User-Agent` says Macintosh: with `touch: true` the
  device's name reads "iPad" in place of "Mac" ("iPad · Safari"). A Mac with `touch: false` or no
  `touch` stays "Mac"; any other system ignores it (an Android with `touch: true` reads Android).
- **PAIRING-122** `touch` decides no level: the same device is told the same by the gate (what an
  unpaired device may reach, what a paired one may) with it, without it and with a wrong one.
- **PAIRING-123** The guessed name stays the PC's own fixed words (a name the player types is
  PAIRING-137 to 140, beside it): no text of the device's is shown, with
  `touch` or without (a hostile `User-Agent` and `touch: true` read a fixed label only), and
  "iPad · Safari" and "Mac · Safari" are two names, so the Devices list's numbering of same names
  never joins an iPad and a Mac.
- **PAIRING-124** The page posts `touch` as `navigator.maxTouchPoints > 1` (a boolean, the
  landing page's own rule) in the claim and in the code it spends, and its posted bodies hold
  nothing else of the device's.

Not built, by the lead's own limit: a device paired before this reads "Mac · Safari" until it is
paired again, because a paired device sends no body to any route it already uses (its visit is
`GET /api/pairing`), so a correction would need a new route or a new input to an old one. There is
no rename today, so a name the PC made is the only kind there is; a correction can be added with
its own route and criteria.

## What goes out and to whom

(`.claude/rules/security-design.md`: every field that goes out, who controls it, who receives it.)

| Field | Who controls it | Who receives it, through what |
|---|---|---|
| The unpaired page's words and its short-code field (on an https page only) | the core (static, in the build) | any device that can connect: https, or an icon's own copy |
| The app's own files (HTML, scripts, styles, fonts, icons) | the core (the build) | any device that can connect, as today; they hold nothing of the player |
| `{ asker: 'unpaired', hasMain }` from `GET /api/pairing` | the core | the device that asked: one bit that says whether Mabel has a primary device (which tells it it may claim) |
| The refusal "Only a paired device can do this" / the 404 of an unknown `/api/` path | the core's own words | the device that asked |
| `{ ok: true }` from `/api/ping`, the build id of `/api/app-build`, the PC's names of `/api/hostnames`, and beside them `httpsName`, the one it serves https at or null (PAIRING-100) | the core; the names hold the PC's hostname, which the player chose, and `httpsName` a number after it where another PC had the name first | any device that can connect. `httpsName` tells it nothing new: it is in the certificate every https answer starts with |
| The question "who is `<pc>.local`?", for the PC's https name (PAIRING-100), asked with no press each time an unpaired page opens at an IP address, until the player stays there, and each time a paired device opens Settings → Share at one (PAIRING-146) | the name: the core, as the PC publishes it; the asking: the core | everyone on the local network, as every `.local` question is (multicast DNS). They learn that this device looks for that name, which the PC itself already announces there. A device with no multicast DNS of its own may ask its ordinary DNS server instead, which so sees the PC's name: the browser's and the system's doing, not Mabel's to choose |
| The try at that name: `GET /api/ping` over TLS, with the page's own address (scheme, IP address, port) as its `Origin`, and what the browser puts in every request (`User-Agent`, languages); no cookie, body, path or referrer of the page's | the browser; Mabel adds nothing | whatever answers at that name. The name itself is readable in the TLS greeting; the request is sent only once the answerer has shown a certificate this device trusts, so a machine that takes the name without one gets none of it, and no offer is made. One that has a certificate this device trusts for that name (another Mabel PC of the player's that took the name) would get it |
| The move: the `.local` name, the page's path and query | the core; the player, who pressed Open | the PC at that name, over TLS |
| `/healthz` (`activeGameId`, `seq`) | the core, from the live session | the PC only (level `pc`): never a device on the network |
| Mabel's certificate and the probe image | the core | any device, as today (PAIRING-30, 33) |
| The short code (eight digits) | the core, random, 15 minutes, once; stored hashed like the link's code, which adds nothing for eight digits: what protects them is the cap (PAIRING-77) | whoever reads the screen that pressed Add a device, or the PC's terminal (as the QR code's link, PAIRING-12); the device types it back over https |
| The typed code, sent back | the player, typing what the PC's screen showed | the PC over TLS only (`POST /api/pairing/pair`); never logged (PAIRING-22) |
| "Too many wrong pairing codes… try again in N minutes" and the `CODE_REFUSED` words | the core's own words | the device that sent the code |
| The device cookie, set when a code is spent | the core (a random 256-bit secret) | that device's browser or icon, `Secure; HttpOnly`, as PAIRING-26 |
| `touch`, one boolean, in the claim's and the pair's body | the device's browser (`navigator.maxTouchPoints > 1`) | the PC over TLS only; it picks "iPad" in place of "Mac" in the device's name and decides no level (PAIRING-120 to 124) |
| The confirmation of Make primary: the two devices' names | the core, from each device's own `User-Agent`, which that device controls; before it the typed name, if any (`pairing.md`, PAIRING-138, 139) | the PC's own page and `mabel pairing`'s terminal only |
| The `hello`, the live state and every broadcast of the WebSocket | the core and the game's memory, through the plugins' packs | a paired device or the PC only; never an unpaired one (PAIRING-69) |

**Anything a plugin controls is hostile.** No field above holds plugin text: the unpaired page and
every answer an unpaired device gets are the core's own, and it gets no plugin's name, id, notice
or error. What a plugin made (`/local-assets/`, `/registry/`) is refused to an unpaired device.

## Open questions for the lead

None. The lead answered all of them on 2026-12-28 (eight digits; the cap, ending the typed half
only; the network switch, PAIRING-82; the PC alone moves the primary device, with PAIRING-79's added
steps; `/healthz` at level `pc`; the app's own files served, with no guide sites in their
headers), and each is a criterion above.

## Build plan

Five slices, to brief in parallel. "Conflicts" names the files two slices both touch, so the
later one rebases on the earlier.

- **A, the PC gate** (PAIRING-69, 70, 71, 73, 74, 82). Files: every module with `who: 'anyone'`
  (`plugins/control.ts`, `problems/problem-routes.ts`, `guides/guide-routes.ts`,
  `updates/update-routes.ts`, `cli/uninstall.ts`, `http/pack-routes.ts`, `http/file-routes.ts`,
  `network/network-access.ts`, `http/http-routes.ts` (healthz, the CSP of item 1, the three ways in,
  `/ws` upgrade, `networkHttpRoutes`), `http/ws-session.ts` (`WS_MESSAGE_WHO`), `pairing/pairing.ts`
  (`askerOf`, close before answering), `tls/landing-routes.ts`), and `route-levels.test.ts`,
  `claim.test.ts`. Depends on nothing. **Conflicts:** `pairing/pairing.ts` with B and D;
  `route-levels.test.ts` with D (a new route); `http-routes.ts` with nobody else.
- **B, the typed code in the pairing store** (PAIRING-75, 76, 77). Files: `pairing/store.ts`
  (`CODE_LIFETIME_MS` 15 minutes, the eight digits, the cap and its separate address limit, 429 not
  counted), `pairing/pairing.ts` (`spend`, Add a device's answer), `pairing/cli.ts` (the terminal's
  code), `packages/sdk/src/pairing.ts` (`PairingCodeSchema`: the short code), `store.test.ts`,
  `pairing.test.ts`. Depends on nothing; C reads its answer's shape. **Conflicts:**
  `pairing/pairing.ts` with A and D; `sdk/src/pairing.ts` with C and E.
- **C, the unpaired page in the web app** (PAIRING-72, and the web halves of PAIRING-75 and 77:
  the short code on the Add a device page, the typed field on the unpaired page, and the line "The
  typed code was used up"). Files: `packages/web/src/App.tsx` and the
  shell that draws it, a new panel for the page, `hooks/usePairing.ts` (poll `GET /api/pairing` on
  socket close and a slow timer, no claim, drop held state), `connection/pairing-link.ts` (the code
  field spends through `spendPairingCode`, https only), `panels/SettingsPage.test.tsx`,
  `UpdatesSection.test.tsx`. Depends on B's code shape for the field's words and on A for the
  refusals it relies on (it can be built against the existing answers). **Conflicts:** `usePairing.ts`
  and `SharePage.tsx` with D; `sdk/src/pairing.ts` with B and E.
- **D, make the primary device** (PAIRING-79). Files: `pairing/pairing.ts` (`POST /api/pairing/main`,
  level `pc`, one write cancelling the codes, closing both sockets), `pairing/store.ts` (the
  record), `pairing/cli.ts` (`mabel pairing list` and `main`), `packages/web/src/panels/SharePage.tsx`
  and the dialog (last seen, Remove offered next), `pairing.test.ts`, `route-levels.test.ts`.
  Depends on A for `route-levels.test.ts`'s new shape. **Conflicts:** `pairing/pairing.ts` and
  `store.ts` with A and B; `SharePage.tsx` and `usePairing.ts` with C.
- **E, the words and the release note** (PAIRING-78, 80, and PAIRING-26's wording). Files:
  `PRINCIPLES.md`, `README.md`, `tools/site/faq.mjs`, `packages/sdk/src/pairing.ts:76` and its
  copy in `cli/commands.test.ts`, `ConnectCard.tsx`, the specs and docs PAIRING-80 lists,
  `tests/principles.test.ts` (the WINGAME-18 pin), `tools/release-manifest.mjs` (the line) and the
  `.claude/` files only as a proposal. Depends on A to C having decided the words. **Conflicts:**
  `sdk/src/pairing.ts` with B and C; the specs (`pairing.md`, `windows-memory.md`) with nobody
  building code.
  _Built: the words changed in every place PAIRING-80 lists but `.claude/`; the release line is a
  hand step (PAIRING-78)._

Order: A and B and D can start together (they conflict only in `pairing/pairing.ts`, so one owner
of that file merges first); C starts against the current answers; E last.
