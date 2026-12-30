# Uninstalling Mabel from its own page

The player uninstalls Mabel from Settings, in the PC's own browser, as well as from Windows'
Apps list. The page names what goes, asks about the data, and hands the work to the installed
uninstaller, which stops Mabel and removes it.

A file of its own rather than more of `windows-installer.md`: it is a Settings action, a daemon
route and a web screen on every system (on Linux and macOS, for now, it says it isn't offered),
with its own threat cases. The Windows uninstaller's own behaviour stays in
`windows-installer.md` (INSTALLER-06..09 and INSTALLER-13);
this file starts it.

## Decided (the maintainer)

- **Uninstall clears what Mabel made** (2026-12-17, #23): everything Mabel wrote, not
  only the program; only what Mabel made, never the player's games, saves or emulator
  folders; the player sees the list first; the list is kept in
  one place, and a test fails when `config/daemon-paths.ts` names a folder the uninstall doesn't.
- **Uninstall happens in the browser UI too** (2026-12-18, #23): in Settings. Each thing it
  removes is named on the page before the player confirms (the app folder, the tray, the
  shortcuts, the setup's firewall rules, a RetroArch config change); it asks about Mabel's
  own data, with "keep my data" as an option; only the primary device may do it; a small step
  finishes after Mabel exits, and the installer's own uninstall does the same job, so the
  two don't drift. macOS and Linux get the same page action.
- **The certificate authority goes with it** (2026-12-18, #17): uninstalling deletes its key,
  and the last page says "On each iPhone or iPad you set up, remove the Mabel profile:
  Settings → General → VPN & Device Management → Mabel → Remove."

## How this design meets them (2026-12-18)

- **Only the primary: the PC's own page.** The PC's own browser is the primary on Windows, and
  a loopback page can do everything the primary can (`pairing.md`, decided 2026-12-18): "the
  PC" is `isThisComputer` (NETWORK-03: loopback socket, a loopback Host, no proxy header), the
  same rule as turning the network switch on. A paired phone that is a primary elsewhere (the
  gaming PC) isn't given it: no uninstall exists there yet (below), and it couldn't see the
  uninstaller's progress or Windows' Apps list.
- **The "small step after Mabel exits" is the installed uninstaller.** Inno Setup's
  uninstaller copies itself to the temporary folder and runs from there, so it outlives
  Mabel and deletes its folder; it already stops the folder's Mabel (INSTALLER-07), asks
  about the data (INSTALLER-08) and leaves nothing of the app behind. The page starts that one,
  with the player's data choice, so the page and the Apps list run the same code.
- **The firewall rules and the RetroArch change.** The installed Mabel changes only its
  folder, its shortcuts and its Apps list entry (INSTALLER-10). The two firewall rules and the
  RetroArch line #23 lists are the zip's `Setup-Mabel.cmd`'s, and undoing them needs
  administrator rights the installed Mabel never has; `windows-installer.md` already decided
  (2026-12-18, "`Setup-Mabel.ps1`") that the installer doesn't fold that undo in, for that
  reason, and that `Setup-Mabel.cmd -Undo` in the zip's folder does it. So the page names
  them under what it doesn't remove, with that command, rather than claim to remove them.
- **macOS and Linux: owed, not in this slice.** There is no uninstaller to hand to there yet
  (the gaming PC is installed by `install-chimeraos.sh`, which has none; macOS has no package,
  #22). Until one exists the page says uninstalling isn't offered on that computer yet; the
  same page action comes with the first Linux or macOS uninstaller.
- **Mabel's own data is one choice**, as INSTALLER-08 asks it: map builds, notes and pins,
  settings and logs, kept or deleted together. #23's
  2026-12-17 "keep the built maps" became "keep my data" on 2026-12-18.

> **Moved (2026-12-27, #546, SETTINGS-430 and 420 to 425):** Uninstall is no longer a page or a
> card of its own. It is a row in Settings' **Danger zone** that opens a popup (`SettingsPopup`).
> The popup is the one question, so there is no second "once more" ask; "Keep my Mabel data"
> is in the popup, ticked, and **no size** is shown (Storage shows sizes). Wherever the criteria
> below say "card" or "the button Uninstall Mabel…", read that row and its popup; the words
> they list and the POST they send are unchanged. Restart Mabel is **not built**
> (SETTINGS-421).

## How it runs on Windows

1. Settings → Danger zone → Uninstall Mabel, on the PC's own page, opens a popup that says
   what goes and what stays, with "Keep my Mabel data" ticked.
2. The popup asks "Uninstall Mabel from this computer?" with **Uninstall** and **Cancel**:
   it is the only confirmation.
3. Uninstall posts `POST /api/uninstall` `{ "keepData": true | false }`.
4. The daemon finds Mabel's uninstaller from Inno Setup's own record of the install, in
   the folder of the running `app\Mabel.exe` (`process.execPath`): the `unins<NNN>.dat`
   whose header names Mabel's AppId (`{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}`), and the
   `unins<NNN>.exe` beside it, both plain files. Read from the folder rather than Windows'
   Apps list key: `reg.exe` writes the key's paths in the console's code page, which would
   garble a user name outside it. Two records naming Mabel is an error, said as one. Never
   a path from the request. It starts that file with `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`,
   and `/REMOVEDATA` when the data isn't kept: detached, no shell, no window, no handle of
   Mabel's passed on (`stdio` ignored), its working folder the temporary folder (never the
   install folder, which it removes), with the daemon's own environment (the `USERPROFILE` the
   page's folders came from). It answers `202`.
5. The uninstaller stops the folder's Mabel as INSTALLER-07 says: the tray's Quit, which
   ends Mabel with 0, or, with no tray or no quit in 20 s, ends it. Any exit but 75 ends
   `Mabel.cmd`'s loop. Then it removes the files, the shortcuts, the Apps list entry,
   Mabel's certificates (INSTALLER-13), and the data when asked (INSTALLER-08). The worst
   case before Mabel is gone is about 27 s (20 s, the end, 5 s more, 1 s).
6. The page, already holding every screen it will show, shows the last one (UNINSTALL-08).

The uninstaller runs in Mabel's Windows job, if it has one. Mabel started from its
shortcuts or Finish (Explorer, `cmd.exe`, `conhost.exe`) has none; another launcher that puts it
in a job that kills on close isn't supported.

## What leaves the PC (`security-design.md`)

Nothing leaves the PC. What crosses a boundary:

| Field | Who controls it | Who receives it, how |
|---|---|---|
| `GET /api/uninstall` from another device: `{ here: false }` | the core | that device, over its HTTP request: it learns only that it isn't the PC |
| `GET /api/uninstall` from the PC: how Mabel runs (`installer`, `unpacked`, `unsupported`), the install folder (its full path, which holds the Windows user name), the data folders as `~\…`, a data folder an environment setting moved (as a full path), whether Mabel has its certificates, and whether an uninstall was started | the core, from the PC's own files and Inno's record in the install folder | the PC's own browser |
| `POST /api/uninstall` body `{ keepData }`, at most 1 KB, no other key | the player | the PC, from Mabel's own page on the PC only |
| Its answer: `202`, or a refusal (`403`, `400`, `409`, `415`, `413`), or `500` with one of a closed list (`not-found`, `refused`, `failed`) worded by the page | the core | the PC's own page; never Node's error text, which holds paths and the user name (that goes to `Mabel.log` only) |
| The uninstaller's path, arguments, working folder and environment | the core: Inno's record naming Mabel in `process.execPath`'s folder, a fixed argument list, the temporary folder, the daemon's environment | `unins<NNN>.exe`, started by the daemon as the player |

No plugin text, path or URL is in any of it, and no route takes a path.

## Threats

- **Another site's page in the PC's own browser.** It reaches `localhost` and passes
  `isThisComputer`. `fromOwnPage` refuses its POST (its Origin isn't Mabel's; `null` is
  refused), and the route takes only `Content-Type: application/json`, which a cross-site form
  can't send without a preflight Mabel never answers. Its GET can't be read (no CORS
  headers).
- **Documents on Mabel's own origin.** Only the web app's own HTML runs script there. The
  registry admits only `manifest.json`, `hints.json` and checked map SVGs, and asset outputs
  are written by the core from bounded fields, so a page the player is sent to under
  `localhost:<port>/registry/` or `/local-assets/` can't POST. A `sandbox` policy on those files
  is a defence still to add (not in this slice).
- **DNS rebinding.** A site that points its own name at `127.0.0.1` sends its own name as the
  Host: the handler's `allowsHost` refuses it, and `isThisComputer` would too (not a loopback
  name).
- **A proxy on the PC** (`tailscale serve`, #46): it connects from loopback, but it adds proxy
  headers, which `isThisComputer` refuses. A forwarder that adds none (`ssh -R` or `-L`,
  `tailscale serve --tcp`, `netsh portproxy`) can't be told from the PC, as NETWORK-03 says: a
  device the player shared the port with that way can uninstall Mabel and delete its data,
  as it could turn the network switch on. `pairing.md` decided that whatever reaches the PC's
  loopback is the PC; this design keeps that rule rather than add a second one for one route.
- **Another app's uninstaller.** Advanced install can put Mabel in a folder that already
  holds another Inno Setup app's `unins000.exe` (Mabel's is then `unins001.exe`). The
  daemon runs only the uninstaller whose record names Mabel's AppId, inside the running
  Mabel's folder.
- **A double click, and a second try.** Once the confirm's Uninstall is tapped the page is
  covered, so nothing on it can be tapped again. The
  daemon starts at most one uninstaller per run of Mabel: any later POST is answered `409`
  and starts nothing, so a slow uninstaller never gets a second beside it. If Mabel still
  runs 60 s after the start, the page sends the player to Windows' Apps list, not back to its
  button.
- **A program running as the player** can run the uninstaller itself or delete the folder: the
  route gives it nothing new. A replaced uninstaller is the same: anything that can write the
  install folder runs as the player already (`windows-installer.md`).
- **An update in the same moment.** A POST after Mabel has begun stopping (an update's
  install, the tray's Restart or Quit) is answered `409`. Once an uninstall has started,
  Mabel exits with 0 where it would have exited with 75, so `Mabel.cmd` neither swaps a
  build into the folder being removed nor starts Mabel again; 60 s after the start, with
  Mabel still running (the uninstall failed), that hold lifts, so updates aren't blocked
  until a restart.
- **This browser's secrets after Mabel is gone.** The AI key lives in the page's storage
  for `localhost:<port>`; whatever listens on that port later is that origin and could read it.
  So the page clears its storage once Mabel has stopped, whatever the data choice.
- **Mabel's certificate after Mabel is gone.** A kept data folder would keep its
  certificate authority's key, which every device that installed it trusts for any name
  (`pairing.md`, risk a). The uninstaller deletes the certificates whatever the data choice
  (INSTALLER-13), and the last screen says where each device removes its trust.

## Criteria (`packages/daemon/src/cli/uninstall.ts`, `packages/web/src/panels/UninstallSection.tsx`)

- **UNINSTALL-01** Settings has an **Uninstall Mabel** card, last. On a page
  the PC doesn't take as itself (`here` false: another device, or the PC's own browser on its
  network name) it only says "Uninstall Mabel on the PC itself: open Mabel from its
  tray icon, then Settings → Uninstall Mabel." and offers nothing to tap.
- **UNINSTALL-02** `GET /api/uninstall` and `POST /api/uninstall` answer only
  Mabel's own page (`fromOwnPage`) on this machine's names (`allowsHost`). The GET answers a
  request the PC doesn't take as itself `{ "here": false }` and nothing else. The POST is taken
  only from the PC itself (`isThisComputer`), only as `Content-Type: application/json`, and only
  with the body `{ "keepData": true | false }` (at most 1 KB, no other key); anything else is
  refused and starts nothing. No WebSocket message starts or answers an uninstall.
- **UNINSTALL-03** On the PC, for a Mabel the Windows installer put in
  (Inno's `unins<NNN>.dat` in the running `Mabel.exe`'s folder names Mabel, beside its
  `unins<NNN>.exe`), the row Uninstall Mabel opens a popup (SETTINGS-423, 431) whose Goes
  lists "Mabel's folder (`<folder>`)", "the tray icon", "the Start menu entry and the desktop
  icon", "its entry in Windows' Apps list", "Mabel's certificates" (when it has them) and,
  with the data not kept, the notes and pins, map builds, settings and logs and their folders;
  and that this browser's settings and AI key are cleared once Mabel has stopped; with
  a tickbox, ticked, "Keep my Mabel data", whose Stays line names that data (map builds;
  notes and pins; settings; logs) and its folders and says another copy of Mabel on this
  account uses the same data (and, with certificates, that the certificate goes either way, so
  each phone sets up again next time); no size is shown (SETTINGS-433). Below it: "If you used the zip's Setup-Mabel.cmd before, run
  `Setup-Mabel.cmd -Undo` in that folder first: it takes back its firewall rules and its
  RetroArch change.", "If Windows asked about Mabel and the network, it made a firewall rule
  for it, whichever you chose. To remove it, with administrator rights: Windows Security →
  Firewall & network protection → Advanced settings → Inbound Rules → Mabel → Delete.", and
  each data folder an environment setting moved outside the list, by its path.
- **UNINSTALL-04** The popup asks "Uninstall Mabel from this computer?" over
  the page, with **Uninstall** and **Cancel**, saying whether the data goes with it. Cancel
  changes nothing. Uninstall sends one POST and covers the page ("Uninstalling Mabel: it is
  starting."), so it can't be pressed again and the popup can't be closed under it. The cover is
  the whole window at any size, whatever the page's scroll, its text on the card's dark plate
  and reachable by scrolling when it is taller than the window (the last screen, with
  certificates, in a short or zoomed window); no click, tap or key reaches the page under it:
  the page is inert and the cover holds the focus. A start the PC refused gives the popup back, with the reason (SETTINGS-425).
- **UNINSTALL-05** The POST starts the uninstaller UNINSTALL-03 found with exactly
  `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`, and `/REMOVEDATA` when `keepData` is false,
  detached, with no shell, no window, `stdio` ignored, its working folder the temporary folder
  and the daemon's environment, and answers `202` once it has started. One that won't start is
  answered `500` with `not-found`, `refused` or `failed` (Node's text to the log only), and
  Mabel runs on. A POST after one has started, or once Mabel has begun stopping, is
  answered `409` and starts nothing.
- **UNINSTALL-06** From an uninstall's start until 60 s after it, Mabel exits
  with 0 where it would exit with 75 (an update's install, the tray's Restart), so
  `Mabel.cmd` doesn't swap a build in or start it again.
- **UNINSTALL-07** CI's Windows job (INSTALLER-11) installs Mabel, starts it
  as Finish does (from its folder), posts `{ "keepData": false }` to it from `127.0.0.1`
  (`Host: 127.0.0.1:<port>`, `Content-Type: application/json`, no Origin), checks the `202`,
  then waits, with room, until the installed Mabel has stopped and its folder (with
  `Mabel.log`), its Apps list entry and its data are gone, while a Mabel from another
  folder still runs. A second run with `{ "keepData": true }` checks the data folders stay and
  `tls\` is gone.
- **UNINSTALL-08** Every screen after the POST is in the page before it is sent:
  nothing is fetched to draw them, and the choice they name is the one sent. After the `202`:
  "Uninstalling Mabel: it is stopping." A POST whose answer is lost is unknown, never
  "nothing was uninstalled": the page asks the PC whether an uninstall started; "no" is said as
  "The PC's answer was lost, and it says no uninstall started: nothing was uninstalled.", and
  anything else goes on as after a `202`. Mabel is asked every second (`/healthz`, which
  does no work while it stops; an ask unanswered in 5 s counts as no answer). Once two asks in
  a row get no answer: "Mabel has
  stopped, and its uninstaller is removing it. You can close this tab. If Mabel is still
  in Windows' Apps list in a minute, uninstall it there.", with "Your Mabel data is kept:
  installing Mabel again picks it up." or "Your Mabel data is deleted with it."; with
  certificates, "On each iPhone or iPad you set up, remove the Mabel profile: Settings →
  General → VPN & Device Management → Mabel → Remove." and "On this PC and any computer or
  Android device where you installed Mabel's certificate, remove it from its trusted
  certificates."; and only then the page clears its own storage in this browser
  (settings and the AI key), whatever the data choice, and says so, adding that another loopback
  address the player opened Mabel at (`127.0.0.1` beside `localhost`) keeps its own until
  its site data is cleared in the browser. If Mabel still answers 60 s after
  the start (by the clock, however long each ask took): "Mabel is still running: the uninstall didn't stop it. Quit Mabel from its
  tray icon, then uninstall it from Windows' Settings → Apps → Installed apps → Mabel.",
  with no button to try again, and nothing cleared.
- **UNINSTALL-09** On Windows, a Mabel the installer didn't put in (the
  tester's zip: `<folder>\app\Mabel.exe` with no record naming Mabel there) shows no
  button: "This Mabel runs from an unpacked folder
  (`<folder>`): quit it from its tray icon and delete the folder. Your data is in `<folders>`:
  delete those too to remove it." On Linux and macOS, and for any other Mabel (a
  source checkout): "Uninstalling from this page isn't offered on this computer yet." On a PC
  that says it is not Windows, the notice also shows the commands that undo the Linux install
  (SETTINGS-770); nothing is run.
- **UNINSTALL-10** The data folders the page names and the uninstaller deletes
  are one list (`~\.config\mabel`, `~\.local\share\mabel`, `~\.cache\mabel`): a test
  fails when `config/daemon-paths.ts` names a folder Mabel keeps under the home folder outside it,
  or when the uninstaller's `DelTree`s differ from it. The runtime folder (the socket's, in the
  temporary folder) isn't on it: it holds only the socket, and the temporary folder is Windows'
  to clear.
- **UNINSTALL-11** The commands that undo the Linux install (SETTINGS-770) also remove the console
  launchers the install put in `~/.local/bin` (LINUXINSTALL-44), each only while it still equals
  what the install recorded in `launchers.sha256`; one the player changed (or whose record is
  gone) stays, and the commands print its name ("left <path>"). They run before the last command,
  which removes the record with the data folder and must stay last (SETTINGS-771). A
  `<name>.new` the install made beside a changed launcher goes the same way while it is still what
  the install recorded for it (LINUXINSTALL-49); one the player changed stays.
  (the lead, #1120)
- **UNINSTALL-12** The same line removes only a plain file that is not a link: a launcher name that
  is now a link, or not a plain file, stays whatever it points at, and the line prints "left <path>"
  for it as it does for a changed one. (the lead, #1120)
- **UNINSTALL-13** The line removes with `rm -f`, so an `rm` that asks first (an alias) doesn't
  eat the record's next line and leave the launchers in place without a word. It runs under
  `sh -c`, so a shell that isn't POSIX (fish) runs it. (the lead, #1120)
- **UNINSTALL-14** After the loop the line names every `*-mabel` and `*-mabel.new` still in
  `~/.local/bin`, whether or not the record had a line for it: a differing hand copy, a link, a
  `.new` the player changed, and all of them when the record is gone (a hand install: no error
  from a missing file). (the lead, #1120)

## Not in this slice

Uninstalling from the page on Linux, macOS or the gaming PC (owed: no uninstaller there yet; on
the gaming PC its steps include `~/.local/bin/gs-steam-entry shortcut remove`, which takes
Mabel's entry, and the "Reset Mabel pairing" one it replaced, out of Steam at its next
start, `steam-entry.md` STEAMENTRY-01);
undoing the zip setup's changes from the page, or removing the rule Windows made at its own
prompt (both need administrator rights); clearing other devices' browsers; a `sandbox` policy on
registry and local-asset files (above).
