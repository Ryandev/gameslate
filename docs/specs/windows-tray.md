# GameSlate in the Windows tray

On Windows, GameSlate runs with no window of its own: its icon sits in the notification area (the
tray, by the clock; Windows 11 puts a new icon under the ^ arrow until the player pins it), and
the browser page stays the only real UI. The tray is a way in, and a way to restart or quit.

## Decided (the maintainer, 2026-12-18)

- **On Windows, GameSlate lives in the tray.** No console window stays open. The browser UI stays
  the only real UI; the tray is just a way in.
- **Left-click** opens GameSlate in the default browser.
- **Right-click menu**, in this order: a status line that can't be clicked ("Watching `<game's
  display name>`" or "Waiting for a game"); **Open GameSlate**; **Restart GameSlate** (stop and
  start in one: it re-finds the game and reloads plugins); **Quit GameSlate**.
- **No "Start with Windows" item.**
- **On the first run**, GameSlate opens the laptop's own browser by itself. Under #17's pairing,
  that browser is normally the first device to load GameSlate, and so becomes the primary device
  (PAIRING-59, decided 2026-12-22, #194: the first device to load it from anywhere on the network
  is the primary; nothing is carried in the opened address).
- **Double-clicking `GameSlate.cmd` while GameSlate runs opens GameSlate in the browser**
  (2026-12-18): before, the second copy found the port taken and said so only in the log, so the
  tester saw nothing happen.
- **"Reset pairing…"** (renamed **"Factory reset…"** on 2026-12-22, #194, with its message box:
  see TRAY-13) comes later, with #17, and isn't built now (#17's 2026-12-12 design already
  says Windows gets a tray app for its reset). _Built with pairing (2026-12-18, TRAY-13): pairing's
  2026-12-18 decisions put it in the tray (`pairing.md`), as the item before Quit, asking in a
  message box first (PAIRING-18)._
- **Built with koffi** (already GameSlate's, `docs/specs/windows-memory.md`): user32 and shell32
  called directly. No new dependency, and no PowerShell or VBScript: a PowerShell helper was
  turned down for the player's experience, and VBScript is being retired by Microsoft.

## How it's built

- **No window:** `GameSlate.cmd`, double-clicked, starts itself again under Windows' own console
  host with `--headless` (`conhost.exe --headless cmd.exe /c GameSlate.cmd --hidden`), which
  draws no window, and returns; the copy that stays runs the update swap and the daemon as
  before, its output in `GameSlate.log`. Chosen over the daemon hiding its own console: on
  Windows 11 the console is Windows Terminal's (measured on the laptop: the default terminal is
  delegated to it), and `ShowWindow(GetConsoleWindow())` doesn't hide Terminal's window. Chosen
  over Node starting the daemon detached: a detached Node has no console, so the `cmd.exe` that
  must stay to swap updates (a running build's folder can't be moved) would give the daemon a
  new, visible one. What the player sees: the double-click's console flashes open and shut (the
  time Node takes to ask the port, below, and `cmd.exe` to run one `start`), then the icon
  appears when GameSlate is up.
- **A second double-click** (TRAY-14): before it starts the hidden copy, the visible one runs
  `gameslate open`, which asks GameSlate's port on 127.0.0.1 for `/api/hostnames`. Only a
  GameSlate answers that with this computer's own names (the route the web app already uses to
  find GameSlate by name), so no new route. A GameSlate there is opened in the browser as the
  tray's Open does, and the copy exits 0 (never 75, which `GameSlate.cmd` takes as "start
  again"), starting nothing: no second daemon, no second icon. A refused connection starts
  GameSlate as before. An answer that proves it isn't GameSlate (another web server, a program
  that doesn't speak HTTP) is said in the window, which waits for a key as the launcher's other
  failed starts do, and in `GameSlate.log`; so is no answer in 10 s (or a dropped connection),
  said as that and not as another program, since a busy or restarting GameSlate gives it too. A
  browser that won't start stops the window as well. Asked in the visible copy, not the hidden one: the hidden copy moves
  `GameSlate.log` aside first, and the running GameSlate still writes it. A log Windows won't
  let it write (a GameSlate from the same folder, on another port, holds it open: measured on the
  laptop) is said in the window under the message. GameSlate listens only
  once its plugins are loaded, so a double-click while it is still starting (before its icon
  appears) finds the port free and starts a second copy, whose daemon fails to listen, as before,
  in the log: still one GameSlate, but no browser opens. Linux is unchanged: the gaming PC's daemon runs under systemd, which never
  starts two, and nothing there runs `gameslate open`.
- **The message loop** runs on a worker thread of its own (`tray/worker.ts`), which owns the
  hidden window and blocks in `GetMessageW`: the daemon's event loop never waits on it, nor on a
  menu held open (`TrackPopupMenu` runs a loop of its own, so a timer pump on the daemon's thread
  would stall the daemon while the menu is open). koffi loads in the worker (proved on the
  laptop, 2026-12-18). A 500 ms timer on the window brings the loop back to JavaScript: Node
  can't end a thread waiting inside `GetMessageW`, so without it `process.exit` (a crash) hung
  for ever (measured on the laptop: still running after 60 s). The daemon's thread reaches the window with `PostMessageW` (to close it)
  and writes the status line into a shared buffer the menu reads when it opens.
- **A hidden top-level window, not a message-only one:** Explorer broadcasts `TaskbarCreated` when
  the taskbar restarts (or starts after GameSlate, at sign-in), and a message-only window gets no
  broadcasts, so the icon would be lost. The window is never shown and is a tool window (no
  taskbar button).
- **Restart** is the daemon's own shutdown with exit code 75, which `GameSlate.cmd` already takes
  as "start again" (for an update, UPDATES-16): the next daemon starts only once the last has
  exited, so the port is free and there are never two.
- **Factory reset's question** (the old "Reset pairing's") is `MessageBoxW`, owned by the hidden window and shown on the
  tray's thread, so the daemon never waits on it. Asked in the window, not the daemon: a Reset
  posted by another program asks the player too. The box's own loop still runs the window's
  messages (the heartbeat, a click on the icon), so a second Reset while it's open is turned away.

## Criteria

### The tray (`packages/daemon/src/tray*.ts`, `deploy/windows/GameSlate.cmd`)

- **TRAY-01** Double-clicking `GameSlate.cmd` leaves no window open: it starts GameSlate with no
  console window and closes its own.
- **TRAY-02** While GameSlate runs, its icon (the app's own) is in the tray with the tooltip
  "GameSlate". A left click on it, or Enter on it from the keyboard, opens GameSlate's page in
  the default browser, at `http://localhost:<port>/` (NETWORK-11).
- **TRAY-03** A right click (or the menu key) on the icon opens its menu: the status line, which
  can't be clicked (greyed), a separator, then **Open GameSlate** (the default item, drawn
  bold), **Connect a phone or tablet** (FIRSTRUN-03), **Restart GameSlate**, **Factory reset…** (TRAY-13) and **Quit GameSlate**, in that
  order (it was "Reset pairing…" until the maintainer renamed it on 2026-12-22, #194). There is no "Start with
  Windows" item. The menu opens at the icon, on a scaled screen too. A click outside the menu
  closes it, choosing nothing. _(The menu at the icon: the maintainer's report, 2026-12-18, of it
  opening in the screen's bottom-right corner at 150%: the tray's thread wasn't DPI aware, so
  Explorer's point in physical pixels was taken as scaled ones.)_
- **TRAY-04** The status line reads "Watching `<display name>`" while GameSlate reads a game (the
  name its plugin gives, "Watching Castlevania: Symphony of the Night"), else "Waiting for a
  game"; it is at most a second old when the menu opens.
- **TRAY-05** **Restart GameSlate** stops GameSlate as Quit does and starts it again from the same
  folder: it finds the game again and loads the plugins again, on the same port, with one
  GameSlate running after it, never two. A second Restart or Quit while it stops does nothing.
- **TRAY-06** **Quit GameSlate** stops GameSlate with the same shutdown as before the tray (its
  readers, timers and server stopped), takes the icon out of the tray, and leaves no GameSlate
  process running. GameSlate stopping any other way (a crash, a stop before the tray is up) still
  ends its process: the tray's thread never holds it open.
- **TRAY-07** On its first start on the account (no GameSlate settings yet), GameSlate opens its
  page in the laptop's browser by itself; later starts and restarts don't (the tray's Open
  does). It opens the page and nothing more: no token or secret is in the address, and that
  browser's load is what makes it the primary if no device has loaded GameSlate first
  (PAIRING-59; decided 2026-12-22, #194). A start after a Factory reset (TRAY-13) opens
  nothing: the settings exist, and the next device to load GameSlate becomes the primary.
- **TRAY-08** The daemon keeps streaming while the menu is open: the tray's window and its message
  loop run on a thread of their own.
- **TRAY-09** A tray that can't be made (koffi or the icon missing, a window or menu Windows
  refuses) never stops GameSlate: it runs on, and its log says what failed and where to open
  GameSlate. An icon Windows won't add yet (the taskbar not up at sign-in) is said in the log and
  added when the taskbar starts.
- **TRAY-10** The icon is the web app's own (`packages/web/public/icon.svg`), drawn at the tray's
  and Explorer's sizes into `deploy/windows/gameslate.ico` by `tools/make-app-icons.mjs`, never
  by hand, and shipped beside the bundle in the zip (`app\gameslate.ico`).
- **TRAY-11** With no window, everything GameSlate and its launcher say goes to `GameSlate.log` in
  GameSlate's folder, and the start before is kept as `GameSlate.previous.log`, so the tester can
  still send "the text" back (`README-tester.txt` says where). Nothing waits for a key press
  with no window to press it in.
- **TRAY-12** CI's Windows job starts the zip's `GameSlate.cmd` as a double-click does, opens the
  tray's menu and reads it back, checks it opens at the icon (Explorer's own rectangle for it),
  chooses Restart in it with the arrow keys and Enter (as a click
  chooses it), posts Restart and Quit to its window, and checks one new GameSlate after each
  Restart and none after Quit; posts Factory reset, reads its message box back, and answers it No
  (nothing is reset) and then Yes (`GameSlate.log` says it's reset); then a Node with the tray up exits at once
  (`tools/windows-tray-check.mjs`). The binding itself makes a window, takes a posted command and
  ends its loop (`tray-user32.test.ts`, with CI's koffi.node and the zip's).

- **TRAY-14** Double-clicking `GameSlate.cmd` while a GameSlate answers on its port opens that
  GameSlate's page in the default browser (TRAY-02's address) and starts nothing more: one
  daemon, one icon, and an exit no launcher takes as a crash or a restart. When another program
  holds the port, the double-click's window says so (the port, what answered) and waits for a
  key, and `GameSlate.log` says the same; nothing starts. A GameSlate is told from another program
  by its own answer to `/api/hostnames` (this computer's names), never by the port alone; no
  answer in time is said as no answer ("if GameSlate's icon is in the tray, it may be busy"),
  never as another program. A browser that won't start keeps the window open, saying so. CI's
  Windows job double-clicks the zip's `GameSlate.cmd` again while it runs and once on a port a
  throwaway listener holds (`tools/windows-tray-check.mjs`, steps `second` and `held`).

- **TRAY-13** The menu offers **Factory reset…** (PAIRING-18). Chosen, or posted to the tray's
  window, it first asks in a Windows message box, "Factory reset": "Factory reset GameSlate?
  Every device is removed, including the primary one. The next device to open GameSlate becomes the
  primary device.", with Yes and No, No the default. Yes removes every paired device, the primary
  and every pending code and closes their connections, as the page's Factory reset does
  (PAIRING-62); GameSlate is then fresh, and the next device to load it becomes the primary
  (PAIRING-59): every entry point resets the same way, the primary device too (the maintainer,
  2026-12-22, decision 7). It needs no device's page: it is for a player who has no access to the primary.
  No changes nothing, and so does GameSlate stopping while the box is open. A reset whose file can't be written
  changes nothing either: every device stays paired and connected. A second reset while the box is open asks
  nothing more. A box Windows won't show is said in `GameSlate.log` and resets nothing. A reset
  that fails resets nothing and GameSlate runs on: why goes to `GameSlate.log`, and the tray
  says so in a second message box, "Factory reset": "GameSlate couldn't be reset: see its log.",
  with OK. That box holds only those words of the core's, never the error's own text. A
  second failure while it's open adds no box, only its line in the log.

  _Changed 2026-12-22, the maintainer, #194 (decisions 4 and 5): this was "Reset pairing…", "Remove
  every paired device and pending code? Each device would have to be added again.", which kept
  the PC's own browser the primary; the failure box said "Pairing couldn't be reset: see
  GameSlate's log." Built 2026-12-23 with PAIRING-62.
  (The failure's box added 2026-12-18, a follow-up to the tray's reset: a player who pressed Yes
  saw nothing when the reset failed.)_

- _**TRAY-15** (not built: PAIRING-65, after #221) After a Yes that worked, the tray opens the PC's
  browser at `http://localhost:<port>/` once, with the first-boot notice (PAIRING-65), unless
  there is no display or a game runs, when it opens nothing and says the link in `GameSlate.log`
  (PAIRING-52, 54). Split from TRAY-13 on 2026-12-23: it needs the Os opener of #221._

## Security design (`.claude/rules/security-design.md`)

Nothing new leaves the laptop. What crosses a boundary:

| What | Controlled by | Goes to, through |
|---|---|---|
| The status line's game name | the plugin's manifest (its game's title) | the tray's menu on this laptop's screen, as text (`AppendMenuW`), never run or opened |
| The page Open, the first run and a second double-click open | the core (`http://localhost:<port>/`, NETWORK-11) | the laptop's browser, through `explorer.exe`; never a URL from a plugin or the network |
| A second double-click's question, and what answered it (TRAY-14) | the core asks: a GET of `/api/hostnames` on 127.0.0.1, carrying nothing; any program on the port answers | the answer only decides "GameSlate or not": the page opened is the core's own address, never one from the answer. A program that isn't GameSlate has its HTTP status, or the names it sent (at most 16 KiB read), written as text in the window and `GameSlate.log` |
| Messages to the tray's window | any program running as the player (Windows lets one post to another's window) | Open, Restart, Factory reset or Quit: what the player could do by hand; the window takes no data, only the four menu ids, and the daemon's "Factory reset failed" (TRAY-13), which carries nothing either: posted by another program, it can show only the core's fixed message. Factory reset, posted, still asks in its message box, which guards against a mistaken click, not against such a program: it can answer the box too |
| `GameSlate.log` | the daemon's output: plugin text (hostile: a plugin may write what it read into an error), folder paths with the user name | GameSlate's own folder (never readable by plugins: WINDOWS-07), and whoever the tester sends it to, by hand; the README says it holds plugins' messages and paths, and that sending only the lines about the problem is fine |

- **Anything a plugin controls is hostile.** A plugin's game title reaches the menu as text only,
  cut to 256 characters; menus don't interpret it.
- **Another program posting to the window** can open the page, restart or quit GameSlate, and
  Factory reset: its message box guards against a mistaken click, not against a program, which
  can answer the box as well. A program running as the player can do all of that already (end
  the process, open a URL, post to `/api/pairing/reset` on loopback, which is the PC), so this
  opens nothing new. The reset removes every device, the primary one too, and lets none in; the
  next device to load GameSlate becomes the primary device (PAIRING-59, and "Not covered" in
  `pairing.md`).

## Not in this slice

Start at login (decided against: no "Start with Windows" item); a
notification when the icon is first hidden under the ^
arrow.
