# Mabel in the Windows tray

On Windows, Mabel runs with no window of its own: its icon sits in the notification area (the
tray, by the clock; Windows 11 puts a new icon under the ^ arrow until the player pins it), and
the browser page stays the only real UI. The tray is a way in, and a way to restart or quit.

## Decided (the maintainer, 2026-12-18)

- **On Windows, Mabel lives in the tray.** No console window stays open. The browser UI stays
  the only real UI; the tray is just a way in.
- **Left-click** opens Mabel in the default browser.
- **Right-click menu**, in this order: a status line that can't be clicked ("Watching `<game's
  display name>`" or "Waiting for a game"); **Open Mabel**; **Restart Mabel** (stop and
  start in one: it re-finds the game and reloads plugins); **Quit Mabel**.
- **No "Start with Windows" item.**
- **On the first run**, Mabel opens the laptop's own browser by itself. Under #17's pairing,
  that browser is normally the first device to load Mabel, and so becomes the primary device
  (PAIRING-59, decided 2026-12-22, #194: the first device to load it from anywhere on the network
  is the primary; nothing is carried in the opened address).
- **Double-clicking `Mabel.cmd` while Mabel runs opens Mabel in the browser**
  (2026-12-18): before, the second copy found the port taken and said so only in the log, so the
  tester saw nothing happen.
- **"Reset pairing…"** (renamed **"Factory reset…"** on 2026-12-22, #194, with its message box:
  see TRAY-13) comes later, with #17, and isn't built now (#17's 2026-12-12 design already
  says Windows gets a tray app for its reset). _Built with pairing (2026-12-18, TRAY-13): pairing's
  2026-12-18 decisions put it in the tray (`pairing.md`), as the item before Quit, asking in a
  message box first (PAIRING-18)._
- **Built with koffi** (already Mabel's, `docs/specs/windows-memory.md`): user32 and shell32
  called directly. No new dependency, and no PowerShell or VBScript: a PowerShell helper was
  turned down for the player's experience, and VBScript is being retired by Microsoft.

## How it's built

- **No window:** `Mabel.cmd`, double-clicked, starts itself again under Windows' own console
  host with `--headless` (`conhost.exe --headless cmd.exe /c Mabel.cmd --hidden`), which
  draws no window, and returns; the copy that stays runs the update swap and the daemon as
  before, its output in `Mabel.log`. Chosen over the daemon hiding its own console: on
  Windows 11 the console is Windows Terminal's (measured on the laptop: the default terminal is
  delegated to it), and `ShowWindow(GetConsoleWindow())` doesn't hide Terminal's window. Chosen
  over Node starting the daemon detached: a detached Node has no console, so the `cmd.exe` that
  must stay to swap updates (a running build's folder can't be moved) would give the daemon a
  new, visible one. What the player sees: the double-click's console flashes open and shut (the
  time Node takes to ask the port, below, and `cmd.exe` to run one `start`), then the icon
  appears when Mabel is up.
- **A second double-click** (TRAY-14): before it starts the hidden copy, the visible one runs
  `mabel open`, which asks Mabel's port on 127.0.0.1 for `/api/hostnames`. Only a
  Mabel answers that with this computer's own names (the route the web app already uses to
  find Mabel by name), so no new route. A Mabel there is opened in the browser as the
  tray's Open does, and the copy exits 0 (never 75, which `Mabel.cmd` takes as "start
  again"), starting nothing: no second daemon, no second icon. A refused connection starts
  Mabel as before. An answer that proves it isn't Mabel (another web server, a program
  that doesn't speak HTTP) is said in the window, which waits for a key as the launcher's other
  failed starts do, and in `Mabel.log`; so is no answer in 10 s (or a dropped connection),
  said as that and not as another program, since a busy or restarting Mabel gives it too. A
  browser that won't start stops the window as well. Asked in the visible copy, not the hidden one: the hidden copy moves
  `Mabel.log` aside first, and the running Mabel still writes it. A log Windows won't
  let it write (a Mabel from the same folder, on another port, holds it open: measured on the
  laptop) is said in the window under the message. Mabel listens only
  once its plugins are loaded, so a double-click while it is still starting (before its icon
  appears) finds the port free and starts a second copy, whose daemon fails to listen, as before,
  in the log: still one Mabel, but no browser opens. Linux is unchanged: the gaming PC's daemon runs under systemd, which never
  starts two, and nothing there runs `mabel open`.
- **The message loop** runs on a worker thread of its own (`tray/worker.ts`), which owns the
  hidden window and blocks in `GetMessageW`: the daemon's event loop never waits on it, nor on a
  menu held open (`TrackPopupMenu` runs a loop of its own, so a timer pump on the daemon's thread
  would stall the daemon while the menu is open). koffi loads in the worker (proved on the
  laptop, 2026-12-18). A 500 ms timer on the window brings the loop back to JavaScript: Node
  can't end a thread waiting inside `GetMessageW`, so without it `process.exit` (a crash) hung
  for ever (measured on the laptop: still running after 60 s). The daemon's thread reaches the window with `PostMessageW` (to close it)
  and writes the status line into a shared buffer the menu reads when it opens.
- **A hidden top-level window, not a message-only one:** Explorer broadcasts `TaskbarCreated` when
  the taskbar restarts (or starts after Mabel, at sign-in), and a message-only window gets no
  broadcasts, so the icon would be lost. The window is never shown and is a tool window (no
  taskbar button).
- **Restart** is the daemon's own shutdown with exit code 75, which `Mabel.cmd` already takes
  as "start again" (for an update, UPDATES-16): the next daemon starts only once the last has
  exited, so the port is free and there are never two.
- **Factory reset's question** (the old "Reset pairing's") is `MessageBoxW`, owned by the hidden window and shown on the
  tray's thread, so the daemon never waits on it. Asked in the window, not the daemon: a Reset
  posted by another program asks the player too. The box's own loop still runs the window's
  messages (the heartbeat, a click on the icon), so a second Reset while it's open is turned away.

## Criteria

### The tray (`packages/daemon/src/tray*.ts`, `deploy/windows/Mabel.cmd`)

- **TRAY-01** Double-clicking `Mabel.cmd` leaves no window open: it starts Mabel with no
  console window and closes its own.
- **TRAY-02** While Mabel runs, its icon (the app's own) is in the tray with the tooltip
  "Mabel". A left click on it, or Enter on it from the keyboard, opens Mabel's page in
  the default browser, at `http://localhost:<port>/` (NETWORK-11).
- **TRAY-03** A right click (or the menu key) on the icon opens its menu: the status line, which
  can't be clicked (greyed), a separator, then **Open Mabel** (the default item, drawn
  bold), **Connect a phone or tablet** (FIRSTRUN-03), **Restart Mabel**, **Factory reset…** (TRAY-13) and **Quit Mabel**, in that
  order (it was "Reset pairing…" until the maintainer renamed it on 2026-12-22, #194). There is no "Start with
  Windows" item. The menu opens at the icon, on a scaled screen too. A click outside the menu
  closes it, choosing nothing. _(The menu at the icon: the maintainer's report, 2026-12-18, of it
  opening in the screen's bottom-right corner at 150%: the tray's thread wasn't DPI aware, so
  Explorer's point in physical pixels was taken as scaled ones.)_
- **TRAY-04** The status line reads "Watching `<display name>`" while Mabel reads a game (the
  name its plugin gives, "Watching Castlevania: Symphony of the Night"), else "Waiting for a
  game"; it is at most a second old when the menu opens.
- **TRAY-05** **Restart Mabel** stops Mabel as Quit does and starts it again from the same
  folder: it finds the game again and loads the plugins again, on the same port, with one
  Mabel running after it, never two. A second Restart while it stops does nothing, and a Quit then
  quits (STEAMENTRY-30). A Restart that can't be now is refused in a message box that says why
  (STEAMENTRY-31).
- **TRAY-06** **Quit Mabel** stops Mabel with the same shutdown as before the tray (its
  readers, timers and server stopped), takes the icon out of the tray, and leaves no Mabel
  process running. Mabel stopping any other way (a crash, a stop before the tray is up) still
  ends its process: the tray's thread never holds it open.
- **TRAY-07** On its first start on the account (no Mabel settings yet), Mabel opens its
  page in the laptop's browser by itself; later starts and restarts don't (the tray's Open
  does). It opens the page and nothing more: no token or secret is in the address, and that
  browser's load is what makes it the primary if no device has loaded Mabel first
  (PAIRING-59; decided 2026-12-22, #194). A start after a Factory reset (TRAY-13) opens
  nothing: the settings exist, and the next device to load Mabel becomes the primary.
- **TRAY-08** The daemon keeps streaming while the menu is open: the tray's window and its message
  loop run on a thread of their own.
- **TRAY-09** A tray that can't be made (koffi or the icon missing, a window or menu Windows
  refuses) never stops Mabel: it runs on, and its log says what failed and where to open
  Mabel. An icon Windows won't add yet (the taskbar not up at sign-in) is said in the log and
  added when the taskbar starts.
- **TRAY-10** The icon is the web app's own (`packages/web/public/icon.svg`), drawn at the tray's
  and Explorer's sizes into `deploy/windows/mabel.ico` by `tools/make-app-icons.mjs`, never
  by hand (up to 40 px from `deploy/windows/icon-small.svg`, the same icon without its fine lines), and shipped beside the bundle in the zip (`app\mabel.ico`).
- **TRAY-11** With no window, everything Mabel and its launcher say goes to `Mabel.log` in
  Mabel's folder, and the start before is kept as `Mabel.previous.log`, so the tester can
  still send "the text" back (`README-tester.txt` says where). Nothing waits for a key press
  with no window to press it in.
- **TRAY-12** CI's Windows job starts the zip's `Mabel.cmd` as a double-click does, opens the
  tray's menu and reads it back, checks it opens at the icon (Explorer's own rectangle for it),
  chooses Restart in it with the arrow keys and Enter (as a click
  chooses it), posts Restart and Quit to its window, and checks one new Mabel after each
  Restart and none after Quit; posts Factory reset, reads its message box back, and answers it No
  (nothing is reset) and then Yes (`Mabel.log` says it's reset); then a Node with the tray up exits at once
  (`tools/windows-tray-check.mjs`). The binding itself makes a window, takes a posted command and
  ends its loop (`tray-user32.test.ts`, with CI's koffi.node and the zip's).

- **TRAY-14** Double-clicking `Mabel.cmd` while a Mabel answers on its port opens that
  Mabel's page in the default browser (TRAY-02's address) and starts nothing more: one
  daemon, one icon, and an exit no launcher takes as a crash or a restart. When another program
  holds the port, the double-click's window says so (the port, what answered) and waits for a
  key, and `Mabel.log` says the same; nothing starts. A Mabel is told from another program
  by its own answer to `/api/hostnames` (this computer's names), never by the port alone; no
  answer in time is said as no answer ("if Mabel's icon is in the tray, it may be busy"),
  never as another program. A browser that won't start keeps the window open, saying so. CI's
  Windows job double-clicks the zip's `Mabel.cmd` again while it runs and once on a port a
  throwaway listener holds (`tools/windows-tray-check.mjs`, steps `second` and `held`).

- **TRAY-13** The menu offers **Factory reset…** (PAIRING-18). Chosen, or posted to the tray's
  window, it first asks in a Windows message box, "Factory reset": "Factory reset Mabel?
  Every device is removed, including the primary one. The next device to open Mabel becomes the
  primary device.", with Yes and No, No the default. Yes removes every paired device, the primary
  and every pending code and closes their connections, as the page's Factory reset does
  (PAIRING-62); Mabel is then fresh, and the next device to load it becomes the primary
  (PAIRING-59): every entry point resets the same way, the primary device too (the maintainer,
  2026-12-22, decision 7). It needs no device's page: it is for a player who has no access to the primary.
  No changes nothing, and so does Mabel stopping while the box is open. A reset whose file can't be written
  changes nothing either: every device stays paired and connected. A second reset while the box is open asks
  nothing more. A box Windows won't show is said in `Mabel.log` and resets nothing. A reset
  that fails resets nothing and Mabel runs on: why goes to `Mabel.log`, and the tray
  says so in a second message box, "Factory reset": "Mabel couldn't be reset: see its log.",
  with OK. That box holds only those words of the core's, never the error's own text. A
  second failure while it's open adds no box, only its line in the log.

  _Changed 2026-12-22, the maintainer, #194 (decisions 4 and 5): this was "Reset pairing…", "Remove
  every paired device and pending code? Each device would have to be added again.", which kept
  the PC's own browser the primary; the failure box said "Pairing couldn't be reset: see
  Mabel's log." Built 2026-12-23 with PAIRING-62.
  (The failure's box added 2026-12-18, a follow-up to the tray's reset: a player who pressed Yes
  saw nothing when the reset failed.)_

- _**TRAY-15** (not built: PAIRING-65, after #221) After a Yes that worked, the tray opens the PC's
  browser at `http://localhost:<port>/` once, with the first-boot notice (PAIRING-65), unless
  there is no display or a game runs, when it opens nothing and says the link in `Mabel.log`
  (PAIRING-52, 54). Split from TRAY-13 on 2026-12-23: it needs the Os opener of #221._

## Security design (`.claude/rules/security-design.md`)

Nothing new leaves the laptop. What crosses a boundary:

| What | Controlled by | Goes to, through |
|---|---|---|
| The status line's game name | the plugin's manifest (its game's title) | the tray's menu on this laptop's screen, as text (`AppendMenuW`), never run or opened |
| The page Open, the first run and a second double-click open | the core (`http://localhost:<port>/`, NETWORK-11) | the laptop's browser, through `explorer.exe`; never a URL from a plugin or the network |
| A second double-click's question, and what answered it (TRAY-14) | the core asks: a GET of `/api/hostnames` on 127.0.0.1, carrying nothing; any program on the port answers | the answer only decides "Mabel or not": the page opened is the core's own address, never one from the answer. A program that isn't Mabel has its HTTP status, or the names it sent (at most 16 KiB read), written as text in the window and `Mabel.log` |
| Messages to the tray's window | any program running as the player (Windows lets one post to another's window) | Open, Restart, Factory reset or Quit: what the player could do by hand; the window takes no data, only the four menu ids, and the daemon's "Factory reset failed" (TRAY-13), which carries nothing either: posted by another program, it can show only the core's fixed message. Factory reset, posted, still asks in its message box, which guards against a mistaken click, not against such a program: it can answer the box too |
| `Mabel.log` | the daemon's output: plugin text (hostile: a plugin may write what it read into an error), folder paths with the user name | Mabel's own folder (never readable by plugins: WINDOWS-07), and whoever the tester sends it to, by hand; the README says it holds plugins' messages and paths, and that sending only the lines about the problem is fine |

- **Anything a plugin controls is hostile.** A plugin's game title reaches the menu as text only,
  cut to 256 characters; menus don't interpret it.
- **Another program posting to the window** can open the page, restart or quit Mabel, and
  Factory reset: its message box guards against a mistaken click, not against a program, which
  can answer the box as well. A program running as the player can do all of that already (end
  the process, open a URL, post to `/api/pairing/reset` on loopback, which is the PC), so this
  opens nothing new. The reset removes every device, the primary one too, and lets none in; the
  next device to load Mabel becomes the primary device (PAIRING-59, and "Not covered" in
  `pairing.md`).

## Not in this slice

Start at login (decided against: no "Start with Windows" item); a
notification when the icon is first hidden under the ^
arrow.
