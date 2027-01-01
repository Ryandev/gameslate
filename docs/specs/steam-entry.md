# Mabel in Steam: the app itself, at Settings, by controller (#1025)

Changed by the maintainer, 2026-12-29, before anything was built: **no page of its own for the
TV.** In their words: "the steamdeck has a touchscreen, what if, instead we focused on just making
mabel accessible via keyboard/gamepad & ensure we have a suitable layout for screensizes & then
instead just launched to the main settings page?" So one entry in Steam, in place of "Reset
Mabel pairing", opens **the app itself at Settings**, full screen with no browser bars, and
Settings and its questions work by keyboard and gamepad alone. (This replaces the four-part page,
`/tv` and `/api/tv`, the page's code and QR parts and its first draft's ids, which are gone.) The
Map, Items, Missions and the rest by gamepad come later and are not part of this.

**Built: step 1's STEAMENTRY-03 and 04, and step 3's STEAMENTRY-01, 02, 07 and 08.** The rest is in
italics (the trace asks no test of it until it is built; each names the test or check that will hold
it). **Not claimed to work until seen on a real controller and on a Steam Deck (#193).** The steps, each its own pull request: (1) Settings
by keyboard and pad, (2) the two sizes, (3) the entry, (4) Restart.

## The entry in Steam

- **STEAMENTRY-01** The gaming PC (ChimeraOS) has one Mabel entry in Steam where it had "Reset
  Mabel pairing". `gs-steam-entry shortcut add`, which `install-chimeraos.sh` and the deploy
  run, writes ChimeraOS's shortcut file for the new entry (`chimera.mabel-app.yaml`, named by
  the product name) and marks the old one's file (`chimera.mabel.yaml`, its name and command
  unchanged, since ChimeraOS knows a shortcut by both) deleted, which ChimeraOS takes out of Steam
  at its next start. The old command `gs-reset-pairing` stays, and still opens the Factory reset
  page, so a press on the old entry before then opens something; it can no longer add its entry.
  `gs-steam-entry shortcut remove` marks both deleted. Nothing restarts Steam. A change of the
  product's name must also mark the entry under the old name deleted. Held by:
  `tests/steam-entry-shortcut.test.ts`. Not seen yet: the entry in the gaming PC's own Steam.
- **STEAMENTRY-02** The entry opens **the app on the PC's own origin at Settings**
  (`http://localhost:<the unit's port>/?steam#settings`), **full screen with no address bar, tabs or
  buttons of the browser**.
  - **The browser** is WebKitGTK's own viewer, MiniBrowser, looked for at each start where
    distributions keep it (it is on no PATH): the `webkitgtk-6.0` folder, then `webkit2gtk-4.1`,
    under `/usr/lib`, `/usr/libexec` and `/usr/lib/<arch>`, as Arch, Fedora and Ubuntu package it.
    Only the 6.0 one has been seen working. Where there is none, GNOME Web opens instead **with
    its bar**, and adding the entry says so: with its own settings and profile, so its first-run
    question is not asked, the last run's tabs don't come back and the player's own browser is
    untouched.
  - **What the app keeps on that screen lasts** between starts, in a folder of its own that only
    this user can open (`~/.local/share/mabel/steam-browser`, 0700). No cookie is kept: the
    daemon knows the PC by its being this computer (PAIRING-59), after a Factory reset too.
  - **A link out of the app is not followed.** MiniBrowser would open a second window over the app,
    which a controller can't close. The page says where it leads instead ("Open this on your phone
    or computer: github.com/…", ten seconds), only when it was opened by the entry (`?steam`): a
    phone or an ordinary browser follows its links as before. A link whose address holds more
    than a place (a problem report, with its text) says to open it in Mabel elsewhere, and
    counts as not pressed. Not covered: links inside a guide the player added, a page of its own
    that the app can't see into.
  - The entry opens the app only when the port's listener is Mabel's own service. When it can't
    (stopped, still starting, another program's port, no port named) it says why in a page of its
    own words on the TV and how to close it, as PAIRING-19's shortcut does.
  - The browser is the process Steam started, so ending that one ends all of it.

  The focus on the first button is STEAMENTRY-03's. Held by: `tests/steam-entry-shortcut.test.ts`,
  `packages/web/src/hooks/useSteamEntryLinks.test.tsx` and `claim.test.ts` (PAIRING-59, 62).
  **Seen** headless on the gaming PC (2026-12-29, WebKitGTK 2.48.3): the app at Settings
  over the whole screen with no bars, its settings kept between starts, the page for a stopped
  Mabel, GNOME Web with its bar, and no process left once the entry's was stopped. With
  STEAMENTRY-03 in, at 1280 x 800 and at 1920 x 1080, by the arrows, Enter and Escape alone: the
  first button outlined as it opens, Escape on the front page staying there, the pages, a choice, the
  Factory reset question (on Cancel, closed by Escape) and a device's code reached, and links in the
  bar above the page and in About opening no window and saying where they lead.
  **A controller:** the page gets an ordinary pad (an Xbox 360 one, simulated inside the browser's
  own process), listed only from its first press, which it finds already held. It never gets Steam
  Input's own virtual pad: libmanette 0.2, which every WebKitGTK browser reads pads through, leaves
  that one out by its id. So Settings must work by the arrows, Enter and Escape alone, which Steam's
  layouts can send. The old reset page, in GNOME Web with the same library, was worked by D-pad from
  Steam on that PC (the maintainer, 2026-12-25); whether by the pad or by Steam's keys isn't known.
  **Not seen:** a real controller in MiniBrowser, and Steam's own Exit Game.

## Settings by keyboard and gamepad alone

- **STEAMENTRY-03** Settings, and every pop-up on it, is worked with a
  keyboard or a gamepad alone. The arrows, the D-pad or the left stick (past half) move the
  focus to the next control in that direction; Enter or A presses the one in focus; Escape or B
  goes back (closes the pop-up, or goes up a page). The focus is always drawn, a ring that can be
  seen from a couch, on every control, and it keeps 3:1 against what is behind it (a dark outline on
  a light band, so a pale card and a dark one alike); a control the focus moves to is scrolled into view. The links and buttons of the banners
  above the page (the bar's "Settings → Plugins" button) are in the same focus order, before the
  page's own; the entry still starts on the page's first button. A link in a line of words draws its ring
  inside its own padded box, so it covers none of the words beside it (`tools/ui-check-ring.mjs`
  measures it on the bar's "Settings → Plugins" button, which stands in a sentence on the no-game page,
  in both engines, and that it covers no word of the line it stands in; the games-list link stands alone in its line and
  uses the outside ring, so that check judges nothing there, and the run fails if the bar's button was not measured;
  each of the page's questions is opened in turn, so its step buttons, Copy and the two under "Still stuck?" are measured too).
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
  a touch or a mouse press says otherwise. A page whose body is still loading puts the first
  control in focus when it comes, and the breadcrumb never has it. _(the lead, #1073, 2026-12-29)_
- **STEAMENTRY-15** When a pairing code comes up in Share ("Add a device", PAIRING-141), the QR
  code, the eight digits, their words and Done are wholly on the screen at **1280 x 800** at once,
  its two steps side by side: Done ends at least 8 px above the bottom of the window, never flush on
  the edge. On a phone (390 wide) the steps are one over the other and the page scrolls: opened, it
  shows the first step whole, and Done scrolled to is clear of the edge. The QR code is never under
  180 px a side, so it scans. For a key or a controller Done is in focus with its ring; with the
  digits used up (PAIRING-142) it is **Make a new code**. Held by the page's tests and
  `tools/ui-check-add-device.mjs` (both engines; its judge is tested in
  `tests/ui-check-add-device.test.ts`).
  _(the lead, #1073, 2026-12-29; the room at the bottom, #1075; the two steps, the maintainer,
  2026-12-29)_
- **STEAMENTRY-16** An arrow key moves the focus to the nearest row (or column) in its direction,
  and in it to the control nearest across: from the second of two buttons on a row,
  Down is the button under them, to its left, never a wider one below that. Up and Down never move to a control beside the one
  in focus (on the same line, a few px taller or shorter) while any control lies on another line that way. Right and Left move along their line only: with nothing beside the
  control in focus they move nowhere, not to a button on a lower line. _(the lead, #1073, 2026-12-29; #1088 round 4)_

- **STEAMENTRY-17** A held Enter (or Space) presses nothing in Settings after its first press: a
  repeated key press (`event.repeat`) never activates a control of the page or of a question over it,
  since a browser clicks the focused button for every repeat and the control in focus may be one the
  page has just put there (STEAMENTRY-14, 15); a controller's A arrives as Enter from Steam's layouts.
  _(the lead, #1075, 2026-12-29)_

- **STEAMENTRY-18** Every page of Settings opened by a key or a controller (in the Steam entry and in
  an ordinary browser alike) has its first control in focus, ringed, once the page has loaded, and
  every control of it can be reached by the arrows and pressed. A page with no control to press
  (Storage with no map to delete) has the way back in focus, so a key always has somewhere to
  start and Escape and B go back; a control that arrives takes the focus from it, and nothing
  the player has moved to is taken. The maintainer's words: "gamepad didn't work on the
  settings->storage". Held by `packages/web/src/panels/SettingsByKeys.test.tsx` (each page, both
  ways in) and `tools/ui-check-steam-settings.mjs` (1280 x 800 and 1920 x 1080, both engines, by keys
  alone). _(the maintainer, #1088, 2026-12-29)_
- **STEAMENTRY-19** On opening, the focus goes to the first item of Settings' list (in an ordinary browser too, where the cog that opened it has had the focus until then), never to a toast
  or banner above it; the toast stays reachable by moving up from the first item, a key pressed
  with nothing in focus goes to the first item and not to the toast, and a toast that arrives later
  never takes the focus. The maintainer's words: "ON first load the active element is the toast
  notification, make it the first item in the list if you can". Held by the same test and check.
  _(the maintainer, #1088, 2026-12-29)_
- **STEAMENTRY-20** After a switch is pressed by a key or a controller the focus stays on that switch,
  also when the page draws it again from the PC's answer (the switch is disabled while the PC
  answers, or a new one replaces it): the same control, or the one of the same words in the same
  place, takes the focus back when nothing else has it, the press was lately and the page is the
  same. A press by a finger forces nothing. The maintainer's words: "when toggling permissions the
  active element reset to the top". Held by the same test (a switch disabled during the answer,
  and one redrawn) and check (the network switch, its answer from the PC). _(the maintainer, #1088,
  2026-12-29)_

- **STEAMENTRY-22** In the Steam entry (`?steam`) a short, quiet sound plays when a switch goes on and
  a different one when it goes off: two notes rising for on, two falling for off, made in the page
  (WebAudio, no sound file), at about a twentieth of full volume. It plays when the switch is drawn
  in its new state, which is the PC's answer (the pages draw a switch from what the PC says),
  and not when it is pressed; a switch the PC changed by itself, with no press lately, makes none,
  and a phone or an ordinary browser never makes any. The page makes and wakes its audio context at the
  first key or click, since a browser may allow sound only after a real one; where audio can't start
  the switch works as before, silently. The maintainer's words: "I think we need an audio clue for
  toggles". Held by `packages/web/src/gamepad/switchSound.test.tsx` and `tools/ui-check-steam-sound.mjs`
  (the PC's answer held for 0.9 s, so the sound is told from one at the press; at both sizes, both engines; its judge is tested in `tests/ui-check-steam-sound.test.ts`); **every
  test of sound runs muted**: a fake context records the notes asked for and makes none, and the check
  replaces the page's before it starts. Not claimed to be heard until the maintainer has heard it in
  Steam: that a controller's A alone lets WebKitGTK play it is not proved (#1088). _(the maintainer,
  #1088, 2026-12-29)_
- **STEAMENTRY-27** Share, Add a device and Help are worked by the
  arrows and Enter, and so by a controller: from the switch, Down reaches the i, then Add a device,
  then each device; an opened device's buttons are reached and pressed; in the name field Escape or
  B puts the field away with nothing saved, and the page stays. The digits on Add a device are
  larger on a TV (1920 x 1080) than on a small screen. Held by page tests and
  `tools/ui-check-add-device.mjs`. (the maintainer, 2026-12-29)
- **STEAMENTRY-28** **A double press never does what wasn't asked.** A press of Enter, Space or a
  controller's A on the control the page itself has just put in focus (the first control of a page a
  key opened, or the row a page going back returns to) is ignored for 300 ms after the page placed
  it, measured on the monotonic clock: the second press of a double press on a game row does not
  press that game's "Build" or turn "Let Mabel read this game" off. A press after the 300 ms
  works as ever, and a finger's or mouse's click is never held. A page reached before its list had
  loaded takes the focus from the crumb the page before it placed (#1100). Held by
  `packages/web/src/panels/SettingsDoublePress.test.tsx` and `SettingsPagesInside.test.tsx`; jsdom
  can't draw, so the look of it is the demo's. _(the lead, #1100, 2026-12-29)_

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

- **STEAMENTRY-07** **ChimeraOS** gets the entry from `install-chimeraos.sh` and the deploy
  (STEAMENTRY-01). **Any other Linux install** (`deploy/linux/install-release.sh`) offers to add the
  entry where Steam is, and adds it so Steam is never disturbed:
  - Steam keeps its non-Steam entries in `userdata/<id>/config/shortcuts.vdf`, **a file it
    rewrites when it closes**, so an entry written while Steam runs is lost. The entry is added
    **only when Steam is not running** (looked at again just before the file is replaced); when it
    is, that is said ("Steam is open. Close it, then run: …/gs-steam-entry shortcut add") and
    nothing is added. **Steam is never closed or restarted.**
  - The file is copied first (`shortcuts.vdf.mabel-backup`, kept: the list as it was before the
    last change), the new one written beside it and moved into place in one step. Every other entry
    keeps its bytes and its order, which is checked before the move; after a removal the ones
    behind it move up a number, as Steam numbers them. A file that can't be read to its last byte,
    or that changed meanwhile, is left alone and the reason said; with several accounts, one
    unreadable list stops all of them.
  - The entry is the command `~/.local/share/mabel/gs-steam-entry` under the product's name, in
    the list of every account that has signed in here. `gs-steam-entry shortcut remove` (in the last
    of SETTINGS-770's commands) takes out only that entry, the same way, again only while Steam is
    closed. It is known by its command alone: a player can rename it in Steam.
  - It asks first ("Add Mabel to Steam so it opens from the TV?"), the answer defaulting to
    no; a run with no terminal to ask at adds nothing and says how to. Once it is there it isn't
    asked again. Nothing about Steam can fail the install.
  - Steam as a Flatpak can't start a program outside it, so nothing is offered there.

  Held by: `tests/steam-entry-steam.test.ts` (made-up Steam folders and lists),
  `tests/steam-entry-shortcut.test.ts` (the question) and `tests/linux-install.test.ts` (the
  install). Not seen yet: a real Steam reading the list it wrote; the Steam Deck is #193's.
- **STEAMENTRY-23** **The entry has its own pictures in Steam's library:** the icon (256 x 256), the
  library tile (600 x 900), the wide tile (920 x 430), the picture across its page (1920 x 620) and
  the logo over that (clear behind). `tools/make-steam-art.mjs` lays them out from
  Mabel's own designs (`tools/steam-art/`: the icon, the wordmark and the logo of the two), with the
  map inside the icon as the backdrop: nothing else is drawn, and no game's picture is among them. A
  test fails when a design changes and they aren't made again. The pictures say "mabel" while the
  entry's title is still the product name of `gs-steam-entry`, which changes with the rename. They are in the
  web app's folder (`web/steam`), which every bundle, install and deploy already brings before the
  entry is added. The entry itself names the icon; the
  other four are **copied** into each account's `config/grid`, where Steam looks for them by the
  entry's number. Copied, not linked, so nothing Steam writes there reaches the app's own folder
  (decided by the lead, 2026-12-29); the links an earlier build left are replaced.
  - **The player's own pictures stay.** `steam-pictures.json` in the app's data folder keeps the
    sha256 of what was written, per account. Only a file whose bytes still match is replaced or
    removed; with any other picture there under that name, of any kind, ours isn't put in. Steam's
    `.json` beside them (where a logo was moved to) is no picture. A file also counts as ours when
    its bytes equal a picture present in the app's `web/steam` and its name is one of the five
    Steam looks for (the next three criteria); a picture whose bytes differ from every one of those
    is the player's and is never replaced or removed.
  - **The number is the one in Steam's list**, never worked out again, so the pictures still match
    after the entry or the product is renamed. ChimeraOS adds the entry only at Steam's next start,
    so there it is the number ChimeraOS will give it (its command and name).
  - **ChimeraOS's shortcut file names only the icon.** For the other four its code deletes the
    player's own picture and links ours at every start. The icon has a milder form of that: no file
    is deleted, but ChimeraOS sets the entry's icon back to ours at every start, over one the player
    chose in Steam.
  - **An update refreshes them** wherever the entry is, and so does `shortcut add`; one of ours
    the player deleted comes back then. An entry added before it had pictures gets the four, but no
    icon outside ChimeraOS. An account that first signs in later gets them at the next update.
  - **They never stop anything:** a failure is said, the other accounts go on, and the add, the
    update or `shortcut remove` (which takes out only ours) still ends well.

  Held by: `tests/steam-art.test.ts` and both script tests. Not seen yet: the pictures in a real
  Steam. _(the maintainer, 2026-12-29: "no icon for gameslate though")_
- **STEAMENTRY-24** **A lost record doesn't leave ours behind.** With `steam-pictures.json` gone,
  a picture in `grid` whose bytes equal one we ship, under one of the five names, is ours: an
  update writes the record again (so a later update replaces them), and a removal takes them out.
  A picture of any other bytes under those names stays.
- **STEAMENTRY-25** **A damaged record is named once and replaced.** The run says the record is
  damaged, moves it to `steam-pictures.json.damaged` (kept to look at; an older one there is
  replaced by the move itself, so a move that fails leaves it where it was) and goes on as with a lost
  record. A record that can't be moved aside (or read) never fails the run: it is said, and the pictures
  are left as they are. Chosen so a damaged file doesn't stay damaged and
  refuse every later run; the cost is that pictures of an older version, whose bytes no longer
  match what we ship, are taken for the player's and stay.
- **STEAMENTRY-26** **An uninstall that can't run its Node still takes ours out.** On ChimeraOS
  the shell, with no Node, takes from every account's `grid` the files named like the entry's
  five whose bytes equal a shipped picture, and no other.
  Held by: `tests/steam-entry-steam.test.ts`.
- **STEAMENTRY-08** **A PC with no browser for it.** SteamOS's game mode has no browser, and the
  Deck's desktop has no GNOME Web by default. Where neither MiniBrowser nor GNOME Web is installed,
  on SteamOS or any other Linux, the entry **is not offered** and that is said: "This PC has no
  browser Mabel can use, so it can't be opened from Steam here." With one, SteamOS is offered it
  as any Linux is. Which browser the entry could use on a Deck instead (a Flatpak, the one the player
  already has) is for #193 to find on a Deck; nothing is claimed about it. Held by: both script
  tests.
- _STEAMENTRY-09 (not built: #1025) **Windows has the tray** (TRAY-13 and the tray's other
  items) and is not in this ticket: no entry is added for it. Held by: no test (a statement of
  what is left out)._

## Restart

- **STEAMENTRY-10** **Restart Mabel** is a row of the Danger zone (SETTINGS-421), for the primary
  device and the PC; on any other paired device it is there, greyed, and a tap says who may, as
  Factory reset's (SETTINGS-848). It asks first, with Cancel first and focused: "Restart Mabel?"
  says what goes (live data, for a few seconds; a map being built starts again the next time Mabel
  sees its game) and what stays (the game runs on, untouched; the devices stay paired). On yes the
  page sends `POST /api/restart` with `{}`: **level primary** (PAIRING-60), taken **only from
  Mabel's own page** (`fromOwnPage`) after the Host allowlist, as JSON with an empty object and
  nothing else. Another site, an Origin of `null`, another Host, a form or a body that says more
  restarts nothing. Held by: `restart-routes.test.ts`, `RestartRow.test.tsx`,
  `route-levels.test.ts`. _(Who may press: the lead, 2027-01-01, #1350; until then it was the
  PC's own page on Linux only.)_
- **STEAMENTRY-29** **What a restart is.** Mabel answers, closes everything through its one stop,
  and ends with the status it is started again on (75): it starts no program, signals nothing and
  calls no `systemctl`. What started it starts it again: systemd by the unit's `Restart=on-failure`,
  on Windows the launcher. So it is offered only where that is so. Linux: the unit carries a line of
  our own (`MABEL_STARTS_AGAIN=unit`) **and** systemd says this process is the one it started
  (`SYSTEMD_EXEC_PID`, systemd 248 or later); a unit installed before the line, a Mabel started by
  hand and a child of either get no row. Windows: our launcher started it (`MABEL_APP_DIR`). The
  page learns one boolean (`GET /api/restart`: `{ offered }`), with no unit's name and no path.
  Closing may take 10 seconds at most, and a part that fails to close is logged; the process ends
  all the same.
- **STEAMENTRY-30** **One stop at a time.** The tray, the updater, the signals and the page's press
  go through the same stop (`cli/stop.ts`), which runs once. A second restart is refused. **Quit,
  a signal and an uninstall win** over a restart at every moment until the process ends: Mabel
  then ends for good.
- **STEAMENTRY-31** **When a restart is refused**, the tray's included, with nothing stopped: in the
  first 30 seconds of this Mabel; while an uninstall is under way; on Windows, while an update's
  first start isn't confirmed (ending then, the launcher takes the build for one that didn't start
  and puts the one before back, UPDATES-21), and while a look at the disk is still held after 2
  seconds (ending then, Mabel has to be killed, and the launcher starts only a Mabel that ended
  with its status). Each is one fixed sentence of ours, in the popup or, for the tray, in a message
  box that carries only the sentence's number. Once a restart is agreed, no new
  look at the disk starts. An update's own restart isn't refused: it waits until none of these holds,
  one wait at a time and one line in the log, and at each try asks again whether it is still to be
  done: a build discarded since, or replaced by a newer one, ends the wait, and a game being read
  holds up the one Mabel does by itself, not Install now. A press meanwhile is told what holds
  Mabel, and may restart it. The log gets one line for a restart, with no name, address or path.
- **STEAMENTRY-32** **The page waits for Mabel to come back.** It says "Restarting…" until its live
  connection has closed **and** opened again after the press; the old connection still standing is
  no return. After a minute it says so: that Mabel isn't back yet, or, when the connection never
  closed, that Mabel didn't restart. It carries on by itself whenever Mabel does come back. An
  answer that is lost counts as a yes, since Mabel may be on its way down. Closed while it waits,
  nothing opens by itself afterwards; the row shows how it stands. Whether the row is there at all
  is asked once more when that answer is lost.
- **What a game started through `mabel run` loses in a restart:** the live data of the seconds
  Mabel is away, and nothing of its own: the wrapper that started the game isn't Mabel's service
  and runs on, asks for the new Mabel at each tick and says again what it reads. A "Not now" to the
  question whether Mabel may read a game is kept in memory only, so it is asked again; Allow and
  Never are kept in a file. (Read in `launch-wrapper.ts` and `consent-desk.ts`; not seen in play.)

## The first pairing, and a reset, from the TV

- _STEAMENTRY-11 (not built: #1025) **The PC opening the app makes the PC the primary device**
  (PAIRING-59: the first to load claims): the entry's own page is the first load, so on a new PC
  it claims, which lets the network be turned on and the code be shown (FIRSTRUN-04), by Share
  with another device → Add a device on the page, worked by the pad. **A phone then becomes
  the primary device by Make primary** (PAIRING-79, on the PC's own page, pad-reachable and asking
  first, Cancel focused); until then the PC's own browser is the primary device and still manages
  everything (PAIRING-10). The page says this where the code is shown ("This PC is the primary
  device until you make a phone the primary one"). Held by: the Settings tests with a fake pad that
  take a new PC from the claim, through the network on and Add a device's code, to Make primary on
  a paired phone, each press by the pad; and the existing pairing tests, which this changes
  none of._
- _STEAMENTRY-12 (not built: #1025) **After a Factory reset from the TV the page ends where a
  pad can work: in Settings.** The reset is the page's own Factory reset (SETTINGS-422, the
  question with Cancel first), not the old reset page's. PAIRING-65's browser opener does not
  run for it (that is for the tray, `mabel pairing reset` and the old Steam shortcut, and
  the old shortcut's page, which is retired with this entry), so **no second window opens and
  nothing loads a page after 8 seconds**. The page stays on Settings, claims again as the PC
  as any load with no primary device does (PAIRING-59, 72), and says PAIRING-65's own first-boot
  words ("Mabel was reset. This device is now the primary device.", or that another device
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
| `GET /api/restart`: `{ offered }`, one boolean | the core | a paired device or the PC |
| `POST /api/restart` with `{}` | the player, after a question | the PC; level primary; Origin and Host checked; answered with `{ restarting: true }` or one of the core's fixed sentences |
| The pairing code and the device list | as `pairing.md` has them (the core; a device's name is made from its `User-Agent`, which that device controls) | the PC's own screen, as Settings shows them today; **a code on a TV can be read by anyone in the room** (they could on the PC's own screen too, wider in a living room): it lasts as today, 15 minutes and one use (PAIRING-77's cap), and Cancel ends it |

**Anything a plugin controls is hostile.** This adds no plugin text to any screen, and no
pairing or setting goes to a plugin. **The receiver may be a plugin's author:** none of this goes
to a plugin or to a report (REPORTS-). **What this does not stop.** Anyone who can see the TV
while a code is shown can pair a device in its 15 minutes and one use. Anyone signed in to the
PC reaches loopback, and loopback is the PC (PAIRING-10).

## Open points (the lead's pick given)

1. _(Settled, 2027-01-01, #1350: Restart is on Windows too, SETTINGS-421.)_
2. _(Settled, 2027-01-01, #1350: the PC says it in one boolean, STEAMENTRY-29.)_
3. **The bar:** settled by the lead's headless run (MiniBrowser, full screen); what is still not
   seen is listed in STEAMENTRY-02 and claimed by nothing.
