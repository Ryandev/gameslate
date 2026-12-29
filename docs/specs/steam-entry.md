# GameSlate in Steam: the app itself, at Settings, by controller (#1025)

Changed by the maintainer, 2026-12-29, before anything was built: **no page of its own for the
TV.** In their words: "the steamdeck has a touchscreen, what if, instead we focused on just making
mabel accessible via keyboard/gamepad & ensure we have a suitable layout for screensizes & then
instead just launched to the main settings page?" So one entry in Steam, in place of "Reset
GameSlate pairing", opens **the app itself at Settings**, full screen with no browser bars, and
Settings and its questions work by keyboard and gamepad alone. (This replaces the four-part page,
`/tv` and `/api/tv`, the page's code and QR parts and its first draft's ids, which are gone.) The
Map, Items, Missions and the rest by gamepad come later and are not part of this.

**Nothing here is built**, so every criterion is in italics (the trace asks no test of it until it
is built; each names the test or check that will hold it). **Not claimed to work until seen on a
real controller and on a Steam Deck (#193).** The steps, each its own pull request: (1) Settings
by keyboard and pad, (2) the two sizes, (3) the entry, (4) Restart.

## The entry in Steam

- _STEAMENTRY-01 (not built: #1025, step 3) The gaming PC (ChimeraOS) has one GameSlate entry in
  Steam where it had "Reset GameSlate pairing". The install writes ChimeraOS's shortcut file for
  the new entry (`chimera.gameslate-app.yaml`, named by the product name) and marks the old
  one's file (`chimera.gameslate.yaml`, its name and command unchanged, since ChimeraOS knows a
  shortcut by its command and name) deleted, which ChimeraOS takes out of Steam at its next
  start, the way uninstall does (`uninstall.md`, PAIRING-19). The old command `gs-reset-pairing`
  stays as a forwarder to the new one until Steam has dropped the old entry, so a press on it
  still opens something. Uninstall marks both deleted. Nothing restarts Steam. Held by: a test of
  the script run against a stand-in shortcuts folder (the new file written, the old one marked
  deleted, run twice the same, `remove` marks both, an installed old file taken out), in
  `tests/steam-entry-shortcut.test.ts`._
- _STEAMENTRY-02 (not built: #1025, step 3) The entry opens **the app on the PC's own origin at
  Settings** (`http://localhost:<the unit's port>/#settings`), **full screen with no address bar,
  tabs or buttons of the browser**, with the focus on the first button of the page. **The browser:** the lead's headless run on the gaming PC (2026-12-29)
  found that GNOME Web's application mode closes at once there (ChimeraOS has no DynamicLauncher
  portal), and that WebKitGTK's own viewer, `/usr/lib/webkitgtk-6.0/MiniBrowser --full-screen
  "http://localhost:$port/#settings"`, fills a 1280 x 720 gamescope screen with the app at Settings
  and no address bar, tabs or buttons, with no default-browser question. The entry names
  **MiniBrowser first, checked for at each start** (a package may leave it out), and falls back to
  GNOME Web with its bar, **said in words, never claimed bar-free**: `--private-instance` with its
  own settings (`ask-for-default` off, as `gs-reset-pairing` sets it today) so its first-run
  question is not asked, the player's own browser untouched. **Not seen yet, so nothing is claimed:**
  a gamepad reaching the page in MiniBrowser, what a link out of the app does there, whether its
  storage lasts between starts (if not, the PC comes back as a new browser each time, which
  STEAMENTRY-11 must allow for), and Steam's Exit Game; the lead runs all four once step 1 has a
  build. Its links go nowhere outside the page: a link to another site (the licence links in About,
  say) opens no window, tab or other program; and **Steam's Exit Game still closes it.** The entry opens the page only when the
  port's listener is GameSlate's own service, and when it cannot (stopped, another program's
  port, no port named) it says why in a page of its own words on the TV and how to close it, as
  PAIRING-19's shortcut does. Held by: the script test of the command it runs (a stand-in
  browser records its arguments: full screen, the address; and the fallback's) and of the three
  refusals, and the lead's headless run on the PC (the bar gone, a link opening nothing, Exit
  Game closing it), which is what the claim waits on._

## Settings by keyboard and gamepad alone

- **STEAMENTRY-03** Settings, and every pop-up on it, is worked with a
  keyboard or a gamepad alone. The arrows, the D-pad or the left stick (past half) move the
  focus to the next control in that direction; Enter or A presses the one in focus; Escape or B
  goes back (closes the pop-up, or goes up a page). The focus is always drawn, a ring that can be
  seen from a couch, on every control, and it keeps 3:1 against what is behind it (a dark outline on
  a light band, so a pale card and a dark one alike); a control the focus moves to is scrolled into view. The links and buttons of the banners
  above the page (the yellow bar's "How to set up GameSlate") are in the same focus order, before the
  page's own; the entry still starts on the page's first button. A link in a line of words draws its ring
  inside its own padded box, so it covers none of the words beside it (`tools/ui-check-ring.mjs`
  measures it on the no-game bar, in both engines, and that it covers no word of the line it stands in).
  Nothing needs a pointer, and touch and mouse go on working as they do. Held by:
  `packages/web/src/panels/SettingsPad.test.tsx` (through Settings itself: the arrow keys move the
  focus down and up the page and stop at its ends, with nothing focused an arrow takes the first
  control, Escape goes back a page and on the list is left to the shell, a question's arrows reach
  its other button and Escape closes it, a text field keeps its arrows, a sheet's Escape closes
  only the sheet, the ring rule is 3 px and high contrast; and a fake `navigator.getGamepads` on
  the real clock and animation frame: the D-pad moves, A presses, B goes back), and the ring's 3:1
  against what is behind it, measured on Settings' pages in Chromium and WebKit by
  `tools/ui-check-ring.mjs` (the judge `tools/ui-check-ring-judge.mjs`, tested in
  `tests/ui-check-ring.test.ts`). Where it is drawn
  and not clipped at both sizes is step 2's `tools/ui-check-settings-size.mjs`.

- **STEAMENTRY-04** PAIRING-68's rules for stray presses hold on every
  question, and each question starts on its safe answer (SETTINGS-161: Cancel has the focus):
  **a press in the first half second after the page or a question opens, shows again or regains
  focus is ignored** (the A that launched the entry never answers one); a button held when the
  page loads, shows again or gains focus does nothing until it is let go; a pad the browser lists
  late must let go first; an A in the frame that moved the focus is dropped; B wins over A; and
  **nothing is read from the pad while the page is hidden or unfocused.** The pad is read in
  **one module** (`packages/web/src/gamepad/`, not per page), which the reset page's script
  (PAIRING-68) is retired into when the entry replaces that page (STEAMENTRY-13): the rules move,
  they do not change. Held by: `packages/web/src/gamepad/padRules.test.ts` (PAIRING-68's rows on made-up readings, the
  pad in any slot: the stick and D-pad directions, the held button at load, the half second, a
  question opening or the page showing again settling afresh, the late pad, B over A, a move with A in
  one frame), `packages/web/src/panels/SettingsPad.test.tsx` (on the real clock through Settings:
  the A that opened Settings or a question and a press in its first half second answer nothing, a
  question opens on its safe answer (Cancel, or Close on a notice), and nothing is read from the pad
  while the page is hidden or has lost the focus).

- **STEAMENTRY-14** A page opened from a row of Settings' list by a key or a controller has its
  first control in focus, ringed, so the player sees where they are without pressing a key first
  (the first control of the page's own body, not the breadcrumb or the bars above it); opened by a
  touch or a click it is as it was, with nothing outlined. Whether it was a key is the last input
  seen: a key press (a controller's moves are key presses) or the controller's A (`data-input`);
  a touch or a mouse press says otherwise. _(the lead, #1073, 2026-12-29)_
- **STEAMENTRY-15** When a pairing code comes up in Share ("Add a device"), the QR, the typed code,
  its words and Done are wholly on the screen at **1280 x 800 and on a phone (390 wide)** at once:
  Settings is one column (SETTINGS-156), so the QR is sized by the height of the screen as well as
  its width (never under 180 px, so it scans, the page scrolling where it must), and the block is scrolled into view when it appears; for a key or a
  controller Done is in focus with its ring. Held by the page's tests and
  `tools/ui-check-pair-code.mjs` (both sizes, both engines; its judge is tested in `tests/ui-check-pair-code.test.ts`).
  _(the lead, #1073, 2026-12-29)_
- **STEAMENTRY-16** An arrow key moves the focus to the nearest row (or column) in its direction,
  and in it to the control nearest across: from "Copy link", Down is "Add a device" on the next row,
  to its left, never "Factory reset…" below it. Up and Down never move to a control beside the one
  in focus (on the same line, a few px taller or shorter) while any control lies on another line that way. "Factory reset…" and the other links of the pairing
  group are drawn in the link colour of Settings' cards, readable on the dark card, and no nearer
  to land on than any other control. _(the lead, #1073, 2026-12-29)_

- **STEAMENTRY-17** A held Enter (or Space) presses nothing in Settings after its first press: a
  repeated key press (`event.repeat`) never activates a control of the page or of a question over it,
  since a browser clicks the focused button for every repeat and the control in focus may be one the
  page has just put there (STEAMENTRY-14, 15); a controller's A arrives as Enter from Steam's layouts.
  _(the lead, #1075, 2026-12-29)_

## The sizes

- _STEAMENTRY-05 (not built: #1025, step 2) Settings suits **1280 x 800** (a Steam Deck, by
  touch as well as by pad: rows at least 44 px, as THEME-05) and **1920 x 1080 seen from a
  couch**, where the text and the rows are larger (type at least 24 px and rows at least 72 px
  at that size, the values to be settled with the pictures). Nothing is cut off, hidden behind
  anything or needing a sideways scroll at either size. Held by: `tools/ui-check-settings-size.mjs`
  (measures the text and the rows, and that nothing overflows, at both sizes, in both engines),
  and the approved pictures of STEAMENTRY-06._
- _STEAMENTRY-06 (not built: #1025, step 2) **Pictures of Settings, Share with another device and
  one question (Factory reset) at both sizes go to the maintainer before step 2 merges**, and
  they are held as approved baselines (`tools/ui-baselines.mjs`) once seen. Held by: the baselines
  named with these ids in `tools/ui-demo-*.mjs`._

## Putting it on a PC

- _STEAMENTRY-07 (not built: #1025, step 3) **ChimeraOS** gets the entry from
  `install-chimeraos.sh` and the Linux install (STEAMENTRY-01). **Any other Linux install**
  (`deploy/linux/install-release.sh`) offers to add the entry where Steam is, and adds it so Steam
  is never disturbed:
  - Steam keeps its non-Steam entries in `userdata/<id>/config/shortcuts.vdf`, **a file it
    rewrites when it closes**, so an entry written while Steam runs is lost. The install adds the
    entry **only when Steam is not running**; when it is, it says so plainly ("Steam is open.
    Close it, then run `gs-steam-entry shortcut add`") and adds nothing. **It never closes or
    restarts Steam.**
  - It copies the file first (`shortcuts.vdf.gameslate-backup`, kept), writes the new file beside
    it and moves it into place in one step, and keeps every entry already in it. If the file
    cannot be read as Steam's format it changes nothing and says why.
  - The entry is the command `gs-steam-entry` under the product's name. `gs-steam-entry
    shortcut remove` (and uninstall) takes out only that entry, by its command and name, the
    same way, again only while Steam is closed.
  - It asks first ("Add GameSlate to Steam so it opens from the TV?"), the answer defaulting to
    no; a run with no one to ask adds nothing.

  Held by: a script test against a stand-in Steam folder (add; add twice; every other entry kept
  byte for byte; Steam running adds nothing; an unreadable file changes nothing; remove takes out
  only ours), in `tests/steam-entry-steam.test.ts`; and the Steam Deck run of #193, not claimed
  until seen._
- _STEAMENTRY-08 (not built: #1025, step 3) **SteamOS.** Game mode has no browser, and the Deck's
  desktop has no GNOME Web by default, so the entry has nothing to open the app in. The install
  **does not offer the entry** on SteamOS unless MiniBrowser or GNOME Web is installed (`MiniBrowser`
  or `epiphany` on the path), and says so plainly: "This PC has no browser GameSlate can use, so
  it can't be opened from Steam here." Which browser the entry could use on a Deck instead (a Flatpak, the one the
  player already has) is for #193 to find on a Deck; nothing is claimed about it. Held by: a
  script test of the three answers (either browser present: offered; absent: the sentence and nothing
  written; SteamOS with it: as ChimeraOS)._
- _STEAMENTRY-09 (not built: #1025) **Windows has the tray** (TRAY-13 and the tray's other
  items) and is not in this ticket: no entry is added for it. Held by: no test (a statement of
  what is left out)._

## Restart

- _STEAMENTRY-10 (not built: #1025, step 4) **Restart GameSlate** is a row of the Danger zone on
  the PC's own page (SETTINGS-421 says it is not built because GameSlate on Linux has no way to
  start itself again; this is that way, for the unit). It asks first ("Restart GameSlate? Your
  phones and tablets reconnect by themselves in a few seconds. A game being read is read
  again.") with Cancel first and focused. On yes the app posts `POST /api/restart`: **level PC
  (PAIRING-10, 43), taken only from GameSlate's own page: the Origin check (`fromOwnPage`) and
  the Host allowlist the pairing POSTs have**, so another site open in the PC's own browser
  cannot restart it. It can restart **only GameSlate's own service**: it answers, then ends the
  daemon with the exit status the unit restarts on (`Restart=on-failure`,
  `deploy/gameslate.service`), runs no other program, signals no other process, calls no
  `systemctl` and never touches Steam. Where the daemon is not under that unit it answers that
  it cannot restart and does nothing, and the popup says so. The page then says "Restarting…"
  and loads itself again when GameSlate answers; if it has not come back within a minute it says
  so. The row is shown on the PC's own page on Linux; Windows has the tray's Restart and gets no
  row (SETTINGS-421 is amended when this is built). Held by: a route test (level PC and the
  refusals for a phone, a paired device and the main device; the answer then the exit with the
  restart's status on a fake exit; nothing run, nothing spawned; refused with no unit; **a
  foreign Origin and a foreign Host each refused with nothing restarted**), a popup test
  (Cancel first, nothing sent on Cancel, the post on yes, the refusal said), and
  `tests/route-levels.test.ts` (the row of the PAIRING-16 table)._

## The first pairing, and a reset, from the TV

- _STEAMENTRY-11 (not built: #1025) **The PC opening the app makes the PC the main device**
  (PAIRING-59: the first to load claims): the entry's own page is the first load, so on a new PC
  it claims, which lets the network be turned on and the code be shown (FIRSTRUN-04), by Share
  with another device → Add a device on the page, worked by the pad. **A phone then becomes
  the main device by Make main** (PAIRING-79, on the PC's own page, pad-reachable and asking
  first, Cancel focused); until then the PC's own browser is the main device and still manages
  everything (PAIRING-10). The page says this where the code is shown ("This PC is the main
  device until you make a phone the main one"). Held by: the Settings tests with a fake pad that
  take a new PC from the claim, through the network on and Add a device's code, to Make main on
  a paired phone, each press by the pad; and the existing pairing tests, which this changes
  none of._
- _STEAMENTRY-12 (not built: #1025) **After a Factory reset from the TV the page ends where a
  pad can work: in Settings.** The reset is the page's own Factory reset (SETTINGS-422, the
  question with Cancel first), not the old reset page's. PAIRING-65's browser opener does not
  run for it (that is for the tray, `gameslate pairing reset` and the old Steam shortcut, and
  the old shortcut's page, which is retired with this entry), so **no second window opens and
  nothing loads a page after 8 seconds**. The page stays on Settings, claims again as the PC
  as any load with no main device does (PAIRING-59, 72), and says PAIRING-65's own first-boot
  words ("GameSlate was reset. This device is now the main device.", or that another device
  claimed first). Held by: a test that the page's reset opens nothing (a fake opener records
  none), a Settings test that after the reset the page is still Settings, claims, and shows the
  notice, with the pad alone; and PAIRING-65's own tests, unchanged for the entry points it
  names._
- _STEAMENTRY-13 (not built: #1025, step 3) **The old Factory reset page is retired** with the
  old entry: `GET /reset-pairing`, its script and `gs-reset-pairing`'s page (PAIRING-19, 68) go,
  and its words (PAIRING-62's question, the answers) are the ones the app's own question already
  has (SETTINGS-422). PAIRING-19 and 68 are amended when this is built, the pad rules moving
  to STEAMENTRY-04. Held by: the route table test (the route gone) and PAIRING-68's rows
  re-run against the pad module._

## What leaves the PC (`security-design.md`)

**Nothing leaves the PC.** The app is the PC's own page over loopback, opened in the PC's own
browser on the PC's own screen, and it shows what it already shows. This adds one route and no
field that goes anywhere.

| Field | Who controls it | Who receives it, through what |
|---|---|---|
| The app at Settings, opened by the entry | the core (static, in the build) | the PC's own browser on the PC's own screen, loopback |
| The entry's command and shortcut file | the core (the install's script, with the PC's home folder and the unit's port) | Steam (the shortcut file ChimeraOS reads, or `shortcuts.vdf`); never sent anywhere |
| The pad's buttons and stick | the player | the page, read in the browser; **nothing is sent to the controller** and nothing is sent to the PC but the pages' own requests |
| `POST /api/restart` (no body) | the player, with the pad, after a question | the PC, loopback; level PC; Origin and Host checked; restarts only GameSlate's own unit |
| The pairing code and the device list | as `pairing.md` has them (the core; a device's name is made from its `User-Agent`, which that device controls) | the PC's own screen, as Settings shows them today; **a code on a TV can be read by anyone in the room** (they could on the PC's own screen too, wider in a living room): it lasts as today, 15 minutes and one use (PAIRING-77's cap), and Cancel ends it |

**Anything a plugin controls is hostile.** This adds no plugin text to any screen, and no
pairing or setting goes to a plugin. **The receiver may be a plugin's author:** none of this goes
to a plugin or to a report (REPORTS-). **What this does not stop.** Anyone who can see the TV
while a code is shown can pair a device in its 15 minutes and one use. Anyone signed in to the
PC reaches loopback, and loopback is the PC (PAIRING-10).

## Open points (the lead's pick given)

1. **Windows' Restart** has the tray's, so the Danger zone's row is Linux only; pick: so, and
   SETTINGS-421 says "not built on Windows" when this is built.
2. **How the page knows it may offer Restart:** pick: the row shows on the PC's own page on a
   non-Windows PC (`pcOs` of `GET /api/network`, which the page already reads), and a PC not under
   the unit answers the refusal in the popup, so no new field is added.
3. **The bar:** settled by the lead's headless run (MiniBrowser, full screen); the four things not
   seen yet are listed in STEAMENTRY-02 and claimed by nothing.
