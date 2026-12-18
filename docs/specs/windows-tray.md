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
- **On the first run**, GameSlate opens the laptop's own browser by itself. Under #17's pairing
  (not built yet), that browser becomes the primary device.
- **"Reset pairing…"** comes later, with #17, and isn't built now (#17's 2026-12-12 design already
  says Windows gets a tray app for its reset).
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
  time `cmd.exe` takes to run one `start`), then the icon appears when GameSlate is up.
- **The message loop** runs on a worker thread of its own (`tray-worker.ts`), which owns the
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

## Criteria

### The tray (`packages/daemon/src/tray*.ts`, `deploy/windows/GameSlate.cmd`)

- **TRAY-01** Double-clicking `GameSlate.cmd` leaves no window open: it starts GameSlate with no
  console window and closes its own.
- **TRAY-02** While GameSlate runs, its icon (the app's own) is in the tray with the tooltip
  "GameSlate". A left click on it, or Enter on it from the keyboard, opens GameSlate's page in
  the default browser (the same address its QR code gives, WINDOWS-13).
- **TRAY-03** A right click (or the menu key) on the icon opens its menu: the status line, which
  can't be clicked (greyed), a separator, then **Open GameSlate** (the default item, drawn
  bold), **Restart GameSlate** and **Quit GameSlate**, in that order. There is no "Start with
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
  does).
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
  Restart and none after Quit; then a Node with the tray up exits at once
  (`tools/windows-tray-check.mjs`). The binding itself makes a window, takes a posted command and
  ends its loop (`tray-user32.test.ts`, with CI's koffi.node and the zip's).

_TRAY-13 (not built: comes with #17's pairing) The menu offers "Reset pairing…", which returns the
PC to unclaimed when the primary device is lost._

## Security design (`.claude/rules/security-design.md`)

Nothing new leaves the laptop. What crosses a boundary:

| What | Controlled by | Goes to, through |
|---|---|---|
| The status line's game name | the plugin's manifest (its game's title) | the tray's menu on this laptop's screen, as text (`AppendMenuW`), never run or opened |
| The page Open and the first run open | the core (the daemon's own LAN address, as WINDOWS-13) | the laptop's browser, through `explorer.exe`; never a URL from a plugin or the network |
| Messages to the tray's window | any program running as the player (Windows lets one post to another's window) | Open, Restart or Quit: what the player could do by hand; the window takes no data, only the three menu ids |
| `GameSlate.log` | the daemon's output: plugin text (hostile: a plugin may write what it read into an error), folder paths with the user name | GameSlate's own folder (never readable by plugins: WINDOWS-07), and whoever the tester sends it to, by hand; the README says it holds plugins' messages and paths, and that sending only the lines about the problem is fine |

- **Anything a plugin controls is hostile.** A plugin's game title reaches the menu as text only,
  cut to 256 characters; menus don't interpret it.
- **Another program posting to the window** can open the page, restart or quit GameSlate. A
  program running as the player can do that already (end the process, open a URL), so this
  opens nothing new.

## Not in this slice

"Reset pairing…" (TRAY-13, #17); start at login (decided against: no "Start with Windows" item);
a second double-click while GameSlate runs finds the port taken and stops, saying so in the log
only (it could open the page instead); a notification when the icon is first hidden under the ^
arrow.
