# GameSlate's page on the TV (#1025)

Decided by the maintainer on 2026-12-29: one entry in Steam, in place of "Reset GameSlate pairing",
that opens one page on the PC, worked with a gamepad alone. The lead's order the same day: this
spec and one picture of the page at 1920x1080 first; the picture goes to the maintainer before
anything is built. **Nothing here is built**, so every criterion is in italics (the trace asks no
test of it until it is built; each says which test or check will hold it). It is **not claimed
to work on a Steam Deck until seen on one (#193)**.

Today the TV offers one thing, the Factory reset page (PAIRING-19, 62, 68). On a PC under a TV
everything else is done from the phone or tablet, and that stays. But the first pairing then
needs a browser on the PC, awkward with a controller, and a lost main device leaves only wiping
everything. Maps, permissions, plugins, spoilers and the rest stay on the phone; **nothing of
the game itself is on this page.**

## The entry in Steam

- _TVPAGE-01 (not built: #1025) The gaming PC (ChimeraOS) has one GameSlate entry in Steam where
  it had "Reset GameSlate pairing". The install writes ChimeraOS's shortcut file for the new
  entry (`chimera.gameslate-tv.yaml`, named by the product name) and marks the old one's file
  (`chimera.gameslate.yaml`, its name and command unchanged, since ChimeraOS knows a shortcut by
  its command and name) deleted, which ChimeraOS takes out of Steam at its next start, the way
  uninstall does (`uninstall.md`, PAIRING-19). The old command `gs-reset-pairing` stays as a
  forwarder to the new page until Steam has dropped the old entry, so a press on it still opens
  something. Uninstall marks both deleted. Nothing restarts Steam. Held by: a test of the
  script run against a stand-in shortcuts folder (the new file written, the old one marked
  deleted, run twice the same, `remove` marks both, an installed old file taken out), in
  `tests/tv-page-shortcut.test.ts`._
- _TVPAGE-02 (not built: #1025) The page is the PC's own only (PAIRING-10, 43): `GET /tv`, level
  PC. Another device, paired or not, gets "Only GameSlate on the PC itself can do this" over
  https, and over plain http the landing page, as every path does (PAIRING-03). The shortcut
  opens it as PAIRING-19's does: in a private GNOME Web with its own settings, only when the
  port's listener is GameSlate's own service, and when it cannot (stopped, another program's
  port, no port named) a page of its own words says why and how to close it. Held by: the route
  table test (`tests/route-levels.test.ts`, PAIRING-43) with the new rows, a route test of the
  refusals for a phone, a paired device and the main device, and the script test of the three
  refusals._

## Worked with a gamepad alone

- _TVPAGE-03 (not built: #1025) Everything on the page can be done with a gamepad and nothing
  else: the D-pad or the left stick (past half) moves the focus to the next or previous button
  in the order of the page, top to bottom, left to right; A presses the focused button; B backs
  out of a question (to its safe answer) or, with none open, does nothing. Keys do the same
  (arrows, Enter, Escape). The rules are PAIRING-68's, unchanged: nothing is read while the page
  is hidden or unfocused; a button held when the page loads, shows again or gains focus does
  nothing until it is let go; **a press in the first half second after the page opens, shows
  again or regains focus is ignored** (the A that launched the entry never answers); a pad the
  browser lists late must let go first; an A in the frame that moved the focus is dropped;
  B wins over A. The focus is always drawn, a ring that can be seen from a couch. The page's
  pad code is the Factory reset page's, moved to one module both read, so the rules are held once.
  Held by: `tests/tv-page-pad.test.ts` (a fake `getGamepads` and animation frame, PAIRING-68's
  rows over the whole page: stick and D-pad move through every button, A presses, B backs out,
  the settle, the held button, the late pad, hidden and unfocused), and a headless run on the
  gaming PC (the lead's) that does 1, 3 and 4 of the next section with a pad alone._

## What the page holds

Four parts, top to bottom. The picture of the page on first open is the maintainer's to see
before the build.

### 1. Pair a phone or tablet

- _TVPAGE-04 (not built: #1025) **Pair a phone or tablet** is a part of the page with two buttons, **Show a code**, the
  first thing in focus, and **Set up a phone first** (TVPAGE-18), under the words "A phone that
  has never been here? Press Set up a phone first." While GameSlate has a main device and lets
  other devices in, a press of Show a code asks the PC for
  a code (`POST /api/pairing/add`, the route Settings uses) and the page then shows the QR code
  of the https link and, beside it, the eight digits ("1234 5678", PAIRING-75, 115), both large
  enough to read from a couch: the digits at least 96 px high and the QR code at least 360 px
  square at 1920x1080. **No code is made when the page opens.** Once a code is up, the focus is on **Cancel** and
  the other button reads **New code**. The code lasts as it does now:
  15 minutes and one use. It is gone from the page when it runs out, when it has been used (the
  page says the device is paired, and the list below shows it), when the player presses Cancel
  or asks for another (the first is cancelled), and when the page closes or is hidden for good
  (the page asks `POST /api/pairing/cancel` as it leaves; if that is lost the code still ends at
  15 minutes). The digits are drawn as text and the QR code as shapes in the page, from the
  link the PC made: nothing is fetched from anywhere else. While the code is up the page asks the
  PC every 2 seconds (`GET /api/pairing`) and ends the code (a cancel, then the page says so) the
  moment a device is paired or a main device appears (TVPAGE-16). The page says under the code, in
  words: "Anyone in the room can read this code. It works once, for 15 minutes." Held by:
  `tests/tv-page.test.ts` (no add on load; the add on a press; the digits and the QR code from
  the answer; the cancel on leaving, on Cancel, on another, on use; the expiry on an injected
  clock; the words; the focus on Cancel and "New code" once a code is up), and `tools/ui-check-tv-page.mjs` at 1920x1080 (the sizes, the digits
  inside the screen, in both engines)._
- _TVPAGE-05 (not built: #1025) **A code on a TV can be read by anyone in the room**, or by a
  camera or a stream of the screen. The spec says so (the security table below), the page says
  so under the code (TVPAGE-04), and the code's life is not lengthened for the TV: 15 minutes,
  once, PAIRING-77's cap of five wrong tries in all, and the address limit. A phone on the
  same Wi-Fi is the only thing the code is for; the entry is the player's to leave closed.
  Held by: the words in TVPAGE-04's test, and the code's life by the existing pairing tests,
  which this page does not change._

- _TVPAGE-16 (not built: #1025) **The first pairing: no main device yet** (a new PC, or after a
  Factory reset). With the network on and no main device, a phone that opens GameSlate's link
  **claims** the main place and does not spend a code (PAIRING-59, 72), so a code made now
  would stay good, with its digits on the TV, after the claim. **Chosen: the page makes no
  code while there is no main device.** Show a code shows the set-up link's QR code (TVPAGE-18,
  nothing secret in it) and says "The first phone to open this becomes the main device."; the
  page asks `GET /api/pairing` every 2 seconds, and when a main device appears says "<name> is
  the main device now." and goes back to its buttons, the list below showing it. Why: nothing is
  made that could be read off the TV and spent later, and the first phone in is the main
  device, as PAIRING-59 and the lead's order on Factory reset (TVPAGE-10) want. Held by: page
  tests (no `POST /api/pairing/add` with no main device, the set-up QR code and the words, the
  poll that finds a claim, the words after it) and a fake `GET /api/pairing` answering
  `main: 'none'` then `'device'`._
- _TVPAGE-17 (not built: #1025) **Other devices aren't let in.** `POST /api/pairing/add` answers
  409 when the network is off, and turning it on is refused while there is no main device
  (`NO_MAIN_TO_LET_IN`), which from a couch is a dead end. **The page has its own way through, a
  question a pad can answer:** Show a code with the network off asks "Let other devices on this
  network connect?" (with, when there is no main device, "This PC's own browser becomes the
  main device until you make a phone the main one."), with "Not now" first and focused, then
  "Let them connect". On yes the page does what the PC's own page does (FIRSTRUN-04): with no main
  device it claims for the PC (`POST /api/pairing/claim`), then turns the network on (`POST
  /api/network {"lan":true}`), then goes on as TVPAGE-04: the PC is a main device now, so the code is made. Both routes are the ones the PC's own page uses; the page
  adds none. A refusal is said in the question in the PC's words and changes nothing. The PC
  is the main device after that until the player presses Make main on a phone (TVPAGE-08), which
  PAIRING-79 allows. Why: the check that no random device on the network may become the main one
  stays whole, because the claim here is the PC's own. Held by: page tests (the question and its
  safe answer; no claim and no network call on "Not now"; claim, then the network, then the
  code on yes, in that order; a refusal said; with a main device no claim is sent)._
- _TVPAGE-18 (not built: #1025) **A phone that has never been here** meets GameSlate's
  certificate first (PAIRING-31): the pairing QR code is the https link. The Connect card shows
  two codes for this, set up and then pair (SETTINGS-790, FIRSTRUN-08), and **this page does too,
  by the player's choice, each its own button:** **Set up a phone first** shows the QR code of the
  set-up page (`link` of `GET /api/network`: the plain http landing page, no secret in it, no
  time limit) with "Scan this first. Then press Show a code."; **Show a code** shows the pairing
  code (TVPAGE-04). The page shows neither until asked, and never both at once. While no
  device is paired the words under the buttons say "A phone that has never been here? Press Set up
  a phone first." and with a device paired they say nothing, since a second phone may be set up
  all the same by the button. Why: a phone that has the certificate would waste a press on a
  forced first code, and one that hasn't can't pair from the second code alone. Held by: page
  tests (neither on opening; the set-up QR code from the network answer; the code from the add
  answer; one at a time; the words by whether a device is paired)._

### 2. How it is

- _TVPAGE-06 (not built: #1025) The page says whether GameSlate is running and which game it is
  reading, by the game's title, or "No game is being read." It asks the PC every 5 seconds
  (`GET /api/tv`, new, level PC, read only, and with the pairing GETs' own checks, `fromOwnPage`:
  `{ game: string | null }`). The title is the one the
  core knows the game by (the plugin's title for it), drawn as text (never as markup), cut to 60
  characters with "…", and nothing else of the game (no state, place or progress) is asked or
  shown. When the PC does not answer the page says "GameSlate isn't answering." and keeps asking;
  that is also what shows while it restarts (TVPAGE-09). Held by: a route test (level PC, the
  refusals, the title cut at 60, a title carrying markup and a very long one, no other field, a foreign Origin
  refused),
  and a page test (running, a game, none, not answering, the title set as text)._

### 3. Paired devices

- _TVPAGE-07 (not built: #1025) The page lists the paired devices from the PC's own view
  (`GET /api/pairing`, which answers the PC its devices): each one's name as Settings numbers
  them ("Mac · Safari", "Mac · Safari 2", SETTINGS-741; the numbering is copied into the page
  and a test fails when the copy and Settings' differ), whether it is the main device, and
  when it was last seen, in Settings' words ("Last seen …", "Connected now"). Where the PC's own
  browser is the main device the page says so, as the Factory reset page does. With nothing
  paired it says "No device is paired yet." **Four device rows are shown at 1920x1080; with more
  the list scrolls inside its box, and a pad reaches the last one**: moving the focus to a button
  scrolls it into view. Names are drawn as text: a device's name is made by
  the core from the device's own `User-Agent` and anything not on the core's list reads "Device"
  (pairing.md, "A device being paired is not trusted yet"), but the page draws it as text all the same. Held by: a page test (the list, the
  numbering, main, last seen, the PC as main, empty, a name that is markup) a test with twelve devices in which the pad reaches the last row's buttons, and a drift test of
  the numbering against `numberedDevices`._
- _TVPAGE-08 (not built: #1025) **Make main** (on every device that is not the main one) and
  **Remove** (on each) ask first, and each question **starts on the safe answer**, so a stray
  press does nothing. Make main asks Settings' question ("Make <name> the main device?", what goes
  and what stays, PAIRING-79) with Cancel first and focused, then "Make main"; it posts
  `POST /api/pairing/main` (level PC, as Settings uses). Remove asks "Remove <name>?" with what
  goes and "Every other paired device stays paired." (SETTINGS-742), with Cancel first and
  focused, then "Remove"; it posts `POST /api/pairing/remove`. B or Escape is Cancel and
  changes nothing; while the PC answers both buttons are disabled; a refusal or a failed write
  is said in the question in the PC's words and changes nothing; the list is read again after
  (the old main device stays paired, as PAIRING-79 says). The press settle (TVPAGE-03) applies
  to the question's own buttons from the moment it opens. Held by: page tests (each question
  opens on its safe answer; B cancels; nothing is sent on Cancel; the right post on yes; a
  refusal said; a press in the settle half second after opening the question is ignored) and
  the PC route tests that already hold these routes._

### 4. Restart and Factory reset

- _TVPAGE-09 (not built: #1025) **Restart GameSlate** asks first ("Restart GameSlate? Your
  phones and tablets reconnect by themselves in a few seconds. A game being read is read
  again.") and starts on "Not now". On "Restart" it posts `POST /api/restart` (new, level PC, **taken only from GameSlate's own
  page: the Origin check (`fromOwnPage`) and the Host allowlist the pairing POSTs have**, so
  another site open in the PC's own browser cannot restart it; and which can restart **only GameSlate's own service**: it answers, then ends the daemon with the
  exit status the unit restarts on (`Restart=on-failure`, `deploy/gameslate.service`), and
  runs no other program, signals no other process, calls no `systemctl` and never touches
  Steam. Where the daemon is not under that unit it answers that it cannot restart and does
  nothing). The page then says "Restarting…", asks until GameSlate answers, and loads itself
  again; if it has not come back within a minute it says so and that the PC may be restarted
  instead. Held by: a route test (level PC and the refusals; the answer then the exit with the
  restart's status on a fake exit; nothing run, nothing spawned; refused with no unit; a foreign
  Origin and a foreign Host each refused with nothing restarted), a page
  test (the question, Not now first, the wait and the reload on an injected clock), and
  `tests/route-levels.test.ts`._
- _TVPAGE-10 (not built: #1025) **Factory reset** is PAIRING-18's question and route as they
  are: "Factory reset GameSlate? Every device is removed, including the main one. The next
  device to open GameSlate becomes the main device." (PAIRING-62), "Keep them" first and
  focused, then "Remove them all", posting `POST /api/pairing/reset`. Its answers are the
  Factory reset page's: reset, nothing changed, couldn't be reset, or didn't answer and can't
  tell. **After a reset the page stays here**
  (it does not load GameSlate's own page, which PAIRING-65 has the Factory reset page do after 8
  seconds for the PC's desktop and which stays so there): it says "GameSlate was reset. Every
  device is removed, including the main one. The next device to open GameSlate becomes the main
  device." and goes on to the first-pairing view (TVPAGE-16), so the first phone in becomes the
  main device and not the PC. Why: on a TV the PC's own page can't be worked with a pad, and the
  PC claiming would leave the player's phone not the main one. Held by: the Factory reset page's tests
  (`reset-page.test.ts`, which move to this page's file) run against the new page, and the
  press settle of TVPAGE-03._

## What the page may do

- _TVPAGE-11 (not built: #1025) The page's own script and style are allowed by hash and nothing
  else is: `default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; connect-src
  'self'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, with
  `Cross-Origin-Opener-Policy: same-origin` and `Cache-Control: no-store`: no page may frame it
  or keep a handle on it. It draws everything it was told by the PC (names, a title, a code)
  through `textContent` or shapes it builds itself, never as markup. It makes requests only to
  its own origin and only to the routes below. Held by: a test of the headers and the hashes
  (as `reset-page.test.ts` does), a test that its script holds no `innerHTML` and no `eval`,
  and a test that a name and a title carrying markup are drawn as text._
- _TVPAGE-12 (not built: #1025) The page uses only these routes, each the PC's own (PAIRING-10,
  43), the ones Settings uses where they exist: `GET /tv` (the page), `GET /api/pairing`,
  `POST /api/pairing/add`, `/cancel`, `/claim`, `/main`, `/remove`, `/reset`, `GET` and `POST
  /api/network` (the set-up link, and the network on, TVPAGE-17, 18), and two new ones, `GET
  /api/tv` and `POST /api/restart`. The PAIRING-16 table gains the two new rows and the page's
  row, and each new route is taken only from GameSlate's own page (Origin and Host checked). A phone, paired or not, and the main device get the refusal they get today. Held by:
  `tests/route-levels.test.ts` (the table) and a test that the page's script names no other
  path._

## Putting it on a PC

- _TVPAGE-13 (not built: #1025) **ChimeraOS** gets the entry from `install-chimeraos.sh` and
  the Linux install (TVPAGE-01). **Any other Linux install** (`deploy/linux/install-release.sh`)
  offers to add the entry where Steam is, and adds it so Steam is never disturbed:
  - Steam keeps its non-Steam entries in `userdata/<id>/config/shortcuts.vdf`, **a file it
    rewrites when it closes**, so an entry written while Steam runs is lost. The install adds the
    entry **only when Steam is not running**; when it is, it says so plainly ("Steam is open.
    Close it, then run `gs-tv-page shortcut add`") and adds nothing. **It never closes or
    restarts Steam.**
  - It copies the file first (`shortcuts.vdf.gameslate-backup`, kept), writes the new file beside
    it and moves it into place in one step, and keeps every entry already in it. If the file
    cannot be read as Steam's format it changes nothing and says why.
  - The entry is the command `gs-tv-page` under the product's name. `gs-tv-page shortcut remove`
    (and uninstall) takes out only that entry, by its command and name, the same way, again only
    while Steam is closed.
  - It asks first ("Add GameSlate to Steam so the TV can pair and reset it?"), the answer
    defaulting to no; a run with no one to ask adds nothing.
  Held by: a script test against a stand-in Steam folder (add; add twice; every other entry kept
  byte for byte; Steam running adds nothing; an unreadable file changes nothing; remove takes
  out only ours), in `tests/tv-page-steam.test.ts`; and the Steam Deck run of #193, not claimed
  until seen._
- _TVPAGE-14 (not built: #1025) **SteamOS.** Game mode has no browser, and the Deck's desktop has
  no GNOME Web by default, so the page has nothing to open in. The install **does not offer the
  entry** on SteamOS unless GNOME Web is installed (`epiphany` on the path), and says so
  plainly: "This PC has no GNOME Web, so the TV page isn't offered here." Which browser the
  entry could use on a Deck instead (a Flatpak, the one the player already has) is for #193 to
  find on a Deck; nothing is claimed about it. Held by: a script test of the three answers
  (GNOME Web present: offered; absent: the sentence and nothing written; SteamOS with it: as
  ChimeraOS)._
- _TVPAGE-15 (not built: #1025) **Windows has the tray** (TRAY-13 and the tray's other items) and
  is not in this ticket: no page, no entry and no route is added for it, and the new routes
  answer Windows exactly as on Linux. Held by: no test (a statement of what is left out)._

## What leaves the PC (`security-design.md`)

**Nothing leaves the PC.** The page and its routes are the PC's own, over loopback, to the PC's
own browser on the PC's own screen. The fields below are what the page shows or sends, and who
controls them.

| Field | Who controls it | Who receives it, through what |
|---|---|---|
| The page (its text, style and script) | the core (static, in the build) | the PC's own browser, `GET /tv`, loopback only |
| The pairing code (the https link's fragment as a QR code, and the eight digits) | the core (random, 15 minutes, once) | **whoever can see the TV**, and a camera or a screen share that sees it, then the PC over TLS from the phone that reads it. This is the same exposure as the PC's own screen showing Add a device, wider in a living room: the page says so (TVPAGE-04, 05), and the life is not longer than today's |
| The set-up link's QR code (the plain http landing page, no code in it) | the core: the PC's `.local` name and port | whoever can see the TV; the page holds nothing secret, as the landing page itself is open to any device on the network |
| Each paired device's name | the core, made from the device's own `User-Agent`, which that device controls (a fixed list of words; anything else is "Device") | the PC's screen, drawn as text |
| A device's last seen and whether it is the main one | the core | the PC's screen |
| The game's title, and whether one is read | the core, from the game's pack or plugin: **a plugin's text, so hostile**: drawn as text, cut to 60 characters, never markup, never sent anywhere | the PC's screen |
| That GameSlate runs, or restarts | the core | the PC's screen |
| The answer of a question (yes or no; a device id) | the player, with the pad | the PC's own routes (loopback), nothing else |
| Error and refusal text | the core's own words | the PC's screen |

**Anything a plugin controls is hostile.** The one plugin-controlled field is the game's title:
it is drawn as text, cut to a length, and goes nowhere (no request, no report, no log). No
device list, code or setting goes to a plugin. **The receiver may be a plugin's author:** none
of this goes to a plugin or to a report (REPORTS-).

**What this does not stop.** Anyone who can see the TV while a code is shown can pair a device
within the code's 15 minutes and one use; the player closes the page, or presses Cancel, to end
it sooner. Anyone signed in to the PC reaches loopback, and loopback is the PC (PAIRING-10); that
is the same for every PC route.

## Open questions (the lead's pick given, for the maintainer)

1. **Restart on a PC with no unit** (GameSlate run by hand): pick: it says it cannot restart and
   does nothing, rather than starting a second copy.
2. **The entry's name** while the product is still "GameSlate": pick: the product name, which
   follows the rename when it comes, as the install writes it from the one place.
3. **A Steam Deck's browser** (TVPAGE-14): pick: not offered until seen on a Deck (#193).
