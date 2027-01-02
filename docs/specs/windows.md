# Mabel on a Windows laptop: game folders and the tester's zip

The first Windows target is a tester's Windows 10 laptop: Castlevania: Symphony of the Night in
RetroArch, their phone as the second screen, on their own home network (**Decided** by the
maintainer, 2026-12-16, #21). The game is read straight from the emulator's memory, and only so
(`docs/specs/windows-memory.md`, decided by the maintainer 2026-12-18): RetroArch's network
commands (`docs/specs/netcmd.md`) aren't used on Windows, so the setup leaves RetroArch alone
(**Decided**, the maintainer, 2026-12-18; what it loses: a RetroArch run as administrator isn't
read, WINMEM-07). This spec is steps 4 and 5 of the spike's build order:
the daemon judges Windows folders, and a zip the tester unpacks and runs. Mabel ships its own
Node (**Decided**, 2026-12-13, #23). Signed updates, off until the tester turns them on, are
`docs/specs/updates.md` (**Decided**, the maintainer, 2026-12-17, #37: a root key and a release
key).

Why step 4: under Windows Node the daemon refused the PlayStation plugin ("asks to read …/ps1:
not a resolved path"), because the folder checks took `C:\…` for an unresolved path, and the
never-readable list named only Linux places (the spike, 2026-12-16).

## Criteria

### Game folders on Windows (`packages/daemon/src/game-folders/windows-rule.ts`, `game-folders/game-folders.ts`)

- **WINDOWS-01** On Windows a plugin's folders are judged by the same rule as on Linux
  (SETTINGS-40..43) over Windows paths: `~/Games/PSX` in a manifest is `C:\Users\<you>\Games\PSX`,
  a drive-letter path with either slash is a resolved path, and the PlayStation plugin loads.
- **WINDOWS-02** Windows paths are judged in any letter case: `C:\USERS\<you>\.SSH` is `~/.ssh`,
  and `c:\users\<you>\games` is a game folder.
- **WINDOWS-03** A folder is judged where Windows says it leads: symbolic links and junctions
  followed (one to a folder not made yet, to where it would lead), short names (`PROGRA~1`) made
  long, `..` taken as Windows takes it, all by Windows' own resolution (the final path of an
  opened handle); the parts not made yet are kept as written. A part that is there but that
  Windows gives no drive path (a volume mounted with no letter, a shadow copy) can't be read,
  never taken as not made yet. A game folder that is a junction to `.ssh` is `.ssh`.
- **WINDOWS-04** A network folder is never read: a UNC path (`\\server\share`), a device or
  long-path form (`\\?\`, `\\.\`), a drive-relative path (`C:Games`), a name with a stream
  (`file:stream`) or a device's name (`NUL`, `COM1.txt`), or a folder that leads to a share (a
  link to one, a drive mapped to one: measured, Windows resolves a mapped `Z:\` to
  `\\host\share`) can't be read, so a plugin asking for one is refused as for any folder that
  can't be read (SETTINGS-43), saying "on a network share" or "not a plain folder path". A
  manifest's folder or subfolder written with a backslash, a stream or wildcard character, a
  name ending in a dot or a space, or a device's name is refused the same way on Windows, so
  `~/Games/a\..\.hidden` never reaches the rule as a path the manifest check didn't see.
- **WINDOWS-05** Never readable on Windows, nor any folder holding one, in any letter case and
  wherever a link puts it: the home folder (`%USERPROFILE%`) itself; `AppData` whole (`Roaming`,
  `Local`, `LocalLow`, and wherever `%APPDATA%` and `%LOCALAPPDATA%` point when moved, the
  defaults kept too), named more closely where it's a web browser's profile (Chrome, Edge,
  Brave, Chromium, Vivaldi, Opera, Firefox) or Windows' saved logins and keys
  (`Microsoft\Credentials`, `Protect`, `Vault`, `Crypto`, `SystemCertificates`, under either);
  and any account's `AppData` or `.ssh` under a `Users` folder.
- **WINDOWS-06** Never readable on Windows: Steam's `config` and `userdata` in Steam's own folder
  (`%ProgramFiles(x86)%\Steam`, `%ProgramFiles%\Steam`) and in any folder named `Steam`
  anywhere, and a folder named Steam itself (its `ssfn` login files sit at its top), as the Wine
  rule holds inside `drive_c` (SETTINGS-41); a game in Steam's own library
  (`Steam\steamapps\common\<game>`) stays a game folder.
- **WINDOWS-07** Never readable on Windows: `~/.ssh`, `~/.gnupg`, Mabel's own config, data
  and cache (`~/.config/mabel`, `~/.local/share/mabel`, `~/.cache/mabel`) and the
  folder the tester's zip was unpacked to (`MABEL_APP_DIR`, set by its launcher); the
  player's own files (`~/Documents`, `Desktop`, `Downloads`, `Pictures`, `OneDrive`, and
  `%OneDrive%`); Windows' own folders (`%SystemRoot%`, `%ProgramData%\Microsoft`, every
  drive's `$Recycle.Bin` and `System Volume Information`); and a drive's root (it holds the
  recycle bin), so a game folder led to a whole drive is left out.
- **WINDOWS-08** The PC names a Windows folder as on Linux: `~/Games/PSX` (forward slashes, the
  folder's own letter case) inside the home folder, else only its last part; where a page draws it in
  full (FILES-38) it reads as Windows writes it, `C:\Users\…\Games\PSX`; the full path goes
  to the log.
- **WINDOWS-09** A map build checks its folder again where Windows says it leads now, the same
  way it was judged, so a folder checked on Windows isn't refused as "leads elsewhere" for a
  letter-case or short-name difference, and one swapped for a link since is. A file's identity
  (device and file id) is compared whole, as 64-bit numbers: Windows has no no-follow open, so
  on Windows that comparison is the guard against a swap.
- **WINDOWS-10** On Linux nothing changes: the same folders, the same verdicts and the same
  words (the SETTINGS-40..43 and 52 tests, unchanged), and the same phone address.

### The tester's zip (`tools/package-windows-tester.mjs`, `deploy/windows/`)

- **WINDOWS-11** The zip carries Node for Windows at the version pinned in
  `deploy/windows/node.json` (the project's major, 24), from nodejs.org's release zip, checked
  against the pinned sha256 when the zip is built: a download that differs stops the build and
  nothing is written.
- **WINDOWS-27** Mabel runs as `app\Mabel.exe`, so Windows' firewall prompt, Task
  Manager, the tray and the process list name Mabel, not "Node.js JavaScript Runtime"
  (publisher Node.js), which they named while it ran in its own copy of `node.exe` (the
  maintainer, 2026-12-18, choosing #23's single executable over renaming `node.exe`).
  `Mabel.exe` is the pinned `node.exe` made into a Node single executable application (Node
  24's route: a blob from `--experimental-sea-config`, put in as the `NODE_SEA_BLOB` resource,
  and the fuse flipped; `tools/windows-exe.mjs`). Its blob holds only `deploy/windows/sea-main.cjs`,
  which imports `mabel.mjs` from beside the exe: Node 24 runs only a CommonJS script from an
  exe, and the bundle is an ES module that finds `koffi.node`, its WebAssembly, its threads'
  entry and its source map from its own path, so it, and every file beside it, stays a file in
  `app\` as before; an app update still replaces `app\` whole. Its version resource says
  Mabel (description, product and company Mabel, file name `Mabel.exe`, the
  package's version), every string of Node's replaced but one comment naming the Node it runs
  on; its icon is `deploy/windows/mabel.ico`. resedit (MIT) writes the resources and the
  blob in one pass, so neither undoes the other. **Node's Authenticode signature is dropped:**
  a changed file can't keep it, and Node's docs have it removed before the blob goes in; this
  build is unsigned anyway (UPDATES-22, #23), so Windows shows the publisher as unknown. Node's
  licence goes beside it as `app\node.LICENSE`. Nothing else of Node's zip ships (no `node.exe`).
  `koffi.node` loads in it because it delay-loads `node.exe` (`windows-memory.md`, WINMEM-13).
  CI checks it on both images: the smoke test reads the exe's description, the tray check finds
  the tray's process is the folder's own `app\Mabel.exe` described as Mabel, and the
  launcher check runs builds made the same way from the runner's Node.
- **WINDOWS-28** The blob is made by the same Node version the exe is made from (Node's docs
  require it): on Windows the zip's own `node.exe`, on Linux x64 the same version's
  `linux-x64.tar.gz`, pinned beside the Windows zip in `deploy/windows/node.json` (`linux`: its
  file and sha256) and refused when its sha256 differs. The blob has no code cache or snapshot,
  so the one made on Linux is byte for byte the one made on Windows (measured 2026-12-18), and
  the same tree still gives the same zip. Any other machine stops the build, naming it.
- **WINDOWS-12** The zip carries the daemon bundle and its WebAssembly, koffi's native file and its
  licence (WINMEM-10), the web app, the plugins
  `yarn build` fetched as `plugins.lock.json` pins them, `Mabel.exe` (WINDOWS-27), the
  licences (Node's included), the
  launcher, the setup script and its `.cmd` (WINDOWS-21) and `README-tester.txt`, under one
  `Mabel-<version>/` folder, with its sha256 written beside it (sent to the tester apart
  from the zip); a missing piece stops the build naming it.
- **WINDOWS-13** `Mabel.cmd` starts Mabel with the zip's own Node, web app and plugins,
  with no window (it lives in the tray: `windows-tray.md`, replacing "in its own window, closing
  it stops Mabel" on 2026-12-18); once Mabel listens on its first start (TRAY-07), and whenever the tray's Open is
  chosen, Mabel itself opens `http://localhost:<port>/` in the laptop's browser, which
  answers whether or not other devices may connect (NETWORK-11; until 2026-12-18 it opened the
  phone link). Settings → Share with another device → Add a device on that page draws the
  address the PC gives (NETWORK-10, PAIRING-141). On Windows that link is the Wi-Fi's or Ethernet's
  address, never a virtual adapter's (`vEthernet`, VirtualBox, VMware), a VPN's (Tailscale,
  ZeroTier, WireGuard, NordLynx) or a link-local `169.254` one.
- **WINDOWS-14** The setup script (`Setup-Mabel.ps1`) asks the player before each change, in
  plain words, and makes no change they say no to; with `-WhatIf` it says what it would do and
  changes nothing. Only the firewall commands run elevated (Windows asks), with no path or text
  of the player's built into a command (only the step's name is passed).
- _WINDOWS-15 (inbound rules blocking UDP 55355 and RetroArch's program) is withdrawn and its id
  stays unused: Mabel no longer turns RetroArch's port on (the maintainer, 2026-12-18).
  An earlier setup's rules are taken back by WINDOWS-25._
- _WINDOWS-16 (turning on RetroArch's network commands in `retroarch.cfg`, after a backup) is
  withdrawn and its id stays unused, for the same reason; an earlier setup's change is put back by
  WINDOWS-25._
- _WINDOWS-17 (the setup's firewall rules for the phone: TCP 4310 allowed on Private networks,
  `node.exe` blocked on Public and Domain) is withdrawn and its id stays unused: Mabel
  answers only this computer until Settings lets other devices connect, and Windows asks itself
  then (`network-access.md`, NETWORK-15; the maintainer, 2026-12-18). An earlier setup's rules
  are removed by `-Undo` (WINDOWS-19)._
- _WINDOWS-18 (the setup's disc step, which set `MABEL_NETCMD_DISC`) is withdrawn and its id
  stays unused: Mabel finds the disc by itself (`windows-installer.md`, DISC-01..06, decided
  2026-12-18)._
- **WINDOWS-19** `Setup-Mabel.ps1 -Undo` reverses each change, each with a yes, in this order:
  an earlier setup's RetroArch changes, as WINDOWS-25 takes them back; Mabel's phone rules
  removed; the disc setting cleared, under its old name or its new one (`MABEL_NETCMD_DISC`,
  `MABEL_DISC`).
- **WINDOWS-20** `README-tester.txt` (`deploy/windows/README-tester.md` in the repo) says in plain words what Mabel does, what the zip's setup
  changed (nothing of RetroArch's, and what it offers to put back from an earlier setup) and how
  to undo each change (by `-Undo` and by hand), that a RetroArch run as administrator can't be
  read and what to do about it (WINMEM-07's words), that the player needs their own disc dump, that PCSX-ReARMed needs no BIOS, that
  the zip isn't signed (Windows may warn), that updates are on unless turned off and each check
  tells GitHub the laptop's address, how to put the build before an update back, and that a log sent back
  may hold folder paths with their user name.

### Found on the first Windows 11 run (2026-12-17, #21)

- **WINDOWS-21** The zip carries `Setup-Mabel.cmd`, which runs `Setup-Mabel.ps1` beside
  it in Windows PowerShell with `-ExecutionPolicy Bypass` for that run only, passing on its
  arguments (`Setup-Mabel.cmd -Undo`), and keeps its window open when the script fails. Why:
  Explorer's Extract All marks every file unpacked from a downloaded zip as from the Internet
  (measured: each file gets the zip's `Zone.Identifier`, ZoneId=3), and PowerShell's policies
  (Restricted, the client default; RemoteSigned; AllSigned) all refuse the unsigned, marked
  script; on Windows 11 build 26300 "Run with PowerShell" runs `powershell.exe -file` with no
  bypass, so its window closes on the refusal. The README says to double-click
  `Setup-Mabel.cmd` (since 2026-12-18, the installer's README says it only to undo an earlier
  setup, `windows-installer.md`), that Windows may ask "Open File - Security Warning … The publisher could
  not be verified" (it does for a marked `.cmd`, measured) and to choose Run, and that the `.cmd`
  turns PowerShell's signed-script check off for that one run. A Group Policy execution policy
  still wins over it. The zip's `Mabel.exe` runs from a marked folder (measured: `Mabel.cmd`
  starts it, not Explorer, so no prompt; Smart App Control off).
- _WINDOWS-22 (starting a RetroArch never started once, so it writes the `retroarch.cfg` the
  setup changed) is withdrawn and its id stays unused: the setup no longer changes that file (the
  maintainer, 2026-12-18)._
- _WINDOWS-23 (the setup naming a Public network and how to make it Private) is withdrawn and
  its id stays unused, with WINDOWS-17: Mabel reads no network type (the maintainer,
  2026-12-18, `network-access.md`); the switch's note says to turn it off on public Wi-Fi
  (NETWORK-13)._
- **WINDOWS-24** CI runs a `windows-latest` job on every push: the daemon's Windows folder tests
  (`windows-folders.test.ts`, which judges through `game-folders/game-folders.ts` with the Windows host;
  `game-folders.test.ts` is the Linux rule on a Linux disk, and fails on Windows by design,
  measured on the first run) and the setup script's tests in Windows PowerShell
  (`MABEL_WINDOWS_LIVE=1`), then `yarn build && yarn package:windows`, then the zip unpacked
  with `Expand-Archive` and started with its own `Mabel.exe` on a port the system gives,
  with a home folder of its own (`tools/windows-smoke.mjs`): GET `/` answers 200 with the page,
  it's stopped, and Windows reads the exe's description as Mabel (WINDOWS-27). `windows-latest` is a server edition of Windows, not Windows 10: it is the cover for
  the tester's Windows 10 until the tester runs the zip there.

### Windows 10, and what stands in for it (the maintainer, 2026-12-18)

- **WINDOWS-26** Every Windows CI job (WINDOWS-24's folder rules, setup script, zip, smoke test
  and tray check; WINMEM-11's direct reads; TRAY-12 and 14; UPDATES-16's launcher) runs on two
  images, `windows-latest` and `windows-2022` (Windows Server 2022, the nearest GitHub image to
  Windows 10's core: both are NT 10.0, and Server 2022 is build 20348 against Windows 10's
  19045), each leg to its end (`fail-fast: false`, no leg allowed to fail). A check that fails
  only on 2022 is taken as a Windows 10 risk: fixed, or said to the tester in plain words,
  never skipped.

  Tested on Windows 10 itself: nothing yet. Stood in for by Server 2022 and the latest server
  image: the daemon, koffi's reads, the tray (its menu, `conhost --headless`, the DPI awareness
  it asks for), the launcher and the setup script under Windows PowerShell 5.1. Not covered by
  either: a desktop edition's own parts (Smart App Control, SmartScreen's prompt on a
  downloaded file, a home user's Defender settings, the Wi-Fi profile prompt), and the tester's
  own RetroArch build. The laptop runs of 2026-12-17 and 18 were Windows 11.

  Found on the first 2022 run (2026-12-18): there, as on Windows 10, a new tray icon goes among
  the icons under the taskbar's ^ button, where Explorer gives it no rectangle while they're out
  of sight, so the tray check's "menu at the icon" step had no icon to click. The check now
  clicks the ^ button to show them, clicks the icon there, and hides them again; a taskbar with
  neither the icon's rectangle nor a ^ button fails the step. The README says Windows (not only
  Windows 11) may put the icon under the ^ arrow.

### The whole path, with the published releases (the lead, 2027-01-01)

- **WINDOWS-29** `.github/workflows/windows-path-published.yml` takes a player's whole path on both
  images, by hand or when a change touches its own scripts: the published 2.5.0, and in a run of its own
  2.6.0, is installed with no question into the folder every player gets and started as Setup's last page
  starts it; its page is opened in Edge, and a page on this computer makes it the primary device; the
  installer's plugins arrive; a stand-in phone pairs; Freedoom's maps are built; one plugin's switch is
  moved and one pin marked done; Mabel is quit from the tray and started from the Start menu. Then updates
  are switched on and nothing else is pressed: it must become the newest published release, one Mabel
  running, the open page the new one by itself, and the plugins, switches, paired devices, maps and marks
  all as they were, after another restart too. The uninstall leaves no process, no entry in Windows' Apps
  list and no app. A part that isn't there before the update fails the run: nothing was compared. Where
  the release it starts from is still the newest, the run installs nothing and warns that the update was
  not seen, and its job is named so. It publishes nothing and holds no key.

  Not seen by it: Setup's own pages (the install is silent), whether the browser window Mabel opens by
  itself shows (its log says it opens one, and the claim may be that page's), a press on the Updates
  switch (the page's request is sent in its place), SmartScreen, Windows' firewall question, a real
  phone, a real game, a desktop edition of Windows.

- **WINDOWS-30** `.github/workflows/windows-path.yml`, by hand or when a change touches what it runs
  (a new plugin pin alone doesn't), shows the next release before it is one. Each run builds 2.6.0's
  source as 999.0.1 and the branch's code as 999.0.2, to trust a root key made in that run: the key,
  its statement and one older plugin (WINDOWS-31) are all that differs from a release's build.
  github.com on that machine is a server of its own, which gives these builds as Mabel's releases
  and hands every other request on to the real one. 999.0.1 is installed and set up as in
  WINDOWS-29, and must become 999.0.2 by itself with nothing lost. Then, switched off and started
  again with a newer version out and the plugins' daily check due, it asks GitHub for nothing at
  all; a request counts from the moment it comes, answered or not. Switched on, the plugins' check
  comes, and it fetches 999.0.3, whose start fails: 999.0.2 is put back, Settings says so and
  nothing is lost. Started again it looks, is told of 999.0.3 once more, and doesn't fetch it. The
  signing keys are in the script's memory only. The https certificate's key is in a temporary folder
  on that machine until the end of the run. Nothing built is uploaded.

  The list of paths that starts it holds every tool file it loads, Mabel's updater, its installer and the
  Windows folder. The rest of Mabel, which it builds too, doesn't start it: by hand before a release
  (`docs/signing.md`).

  Not seen by it: the release workflow's own signing, and what WINDOWS-29 doesn't see.

- **WINDOWS-31** After that update nothing is pressed for the plugins. What each newer version on
  the new Mabel's own list adds is read from the two manifests: a folder or file line, a download, a
  program of its own. At the first check after the start, a plugin whose newer version adds none of
  these is at that version (PLUGINS-111), new games read inside an emulator and all; one that adds
  any waits, and asks for just those; none is past its version on the list. So that there is always
  one that adds nothing, 999.0.1 lists Dreamcast at 0.3.5. A release newer than the list is seen by
  the check a day later, and installed by the one a day after that; a runner can't wait a day, so
  Mabel is quit and the times it saved are moved back 25 hours, twice. Each of those checks is
  judged by the version GitHub named newest at it: one published while the run goes on starts a day
  of its own, nothing installs that wasn't due, and a newer one that Mabel neither installs nor has
  waiting fails the run, unless the list takes it back. GitHub must have been asked about every
  plugin but those updated with Mabel alone. A plugin that waits for a yes stays until it is given,
  as the page sends it, and is then at the version it was given for. After that no plugin is older
  than on the new Mabel's list. No plugin that runs another version than it was installed as says on
  its page that it gets no updates. The run warns of a part it couldn't see: nothing to say yes to,
  or no release newer than the list.

- **WINDOWS-34** The same run reads Settings → Updates in Edge at each state it can reach
  (UPDATES-40 to 45, 48). At each, the plugins' line must say what the PC's own plugin list does: it may
  be missing for 10 seconds after the rest, and one that differs fails once the list has said the same for
  15 seconds, for a check that goes on changes the list between two reads of the page. No warning may
  stand but the one named here. Switched on, after the update: "Up to date.", "What's new in 999.0.2", and no button but
  Check now. Switched off: the same. After 999.0.3 was put back: that it didn't start, and Try again,
  through a check that fails, whose own line is under it, and the next good one (UPDATES-26). Pressed, Try
  again fetches it once more, and it is put back and said again. Then the switch is turned off by a press
  on the page, and Check now finds 999.0.4, which is today's code again: "Mabel 999.0.4 is available.",
  "What's new in 999.0.4" and Install, and it hadn't been fetched when the page said so (one look).
  Install pressed, the page left open comes back by itself on 999.0.4 with "What's new in 999.0.4", no
  Install, the switch still off and nothing lost.

  Not seen by it: the yes a release may ask for.

- **WINDOWS-35** What holds an update, with three more builds of the branch's code (999.1.1 to 999.1.3).
  The game is made on the machine: a PlayStation disc with every byte written by the script, a plugin for
  it, added from its address on the stand-in for github.com, and a copy of Node named `retroarch.exe` with
  the console's memory in its own. None of it holds anything of a real game, and it stays there. First,
  with no game, the page says "Ready when you are" and its three questions open one at a time, the setup
  one on the Windows steps (SHELL-57 to 59, 76, 78); and a stand-in phone pairs by the eight digits, a
  wrong one refused first (PAIRING-75). The game started, the page asks to read it, nothing is read
  before Allow is pressed there, and then the tray names it. With it read, Check now fetches 999.1.2 and
  the page says "Mabel 999.1.2 installs once you stop playing.", with no button; four minutes on it still
  waits. The game closed, it installs by itself and the page says "Up to date." Last, a newer release of
  the plugin waits on one day's check and installs on the next's (PLUGINS-101), the saved times moved.

  Not seen by it: a real game or a real emulator, and "Waiting for <game>…" (FIRSTRUN-22), which passes
  too quickly to be read.

- **WINDOWS-36** An install that Windows refuses, in the same run: a program sits in Mabel's `app` folder,
  so the launcher can't move it and starts the version before. Settings → Updates says "Mabel 999.1.3
  didn't install. You still have 999.1.2.", to close any window open in Mabel's folder, and Try again, and
  says so still four minutes on, after the next check, which GitHub must have been asked for
  (UPDATES-43). The program gone, Try again installs it.

  Not seen by it: a refusal by anything else (a security program, a full disk), and the sentence after a
  second check, which comes a day later.

- **WINDOWS-32** What Setup does about updates, with the same kind of build. A plain first install
  has "Keep Mabel up to date" ticked and leaves no `updates-start-off`; started with nothing
  pressed, updates are on for Mabel and its plugins, and still are after a restart. Run again,
  unticked or not, over updates on and over updates off, Setup writes no such file, and Mabel's
  record of the switch stays byte for byte. A first install with the box unticked leaves the file,
  empty, and a second Setup leaves it there, unticked again or not; updates are off for both, after
  a restart too. Switched on in Settings, they stay on with the file still there, and after one more
  unticked Setup: a saved answer wins (UPDATES-08). The uninstall removes the file. Installed again
  unticked after updates were on, they are off for both, though a silent uninstall keeps the
  plugins' older answer: the box is the last thing that person said. Last, the published 2.6.0 is
  installed and left untouched: its updates are off, and it saves that, so under today's Setup they stay
  off for Mabel and its plugins, until the switch on the page is pressed once (the lead, 2027-01-02: a
  saved off can't be told from a person's no). Before the unticked first
  install the run also removes the player's own folders, so that it is a first one.

- **WINDOWS-33** Setup's own pages, pressed by an account made on the machine for the run, which
  Windows lists in "Users" alone. Plainly: Install, then Finish with "Run Mabel now" on the page,
  and Mabel answers and runs as that account. It is pressed as a screen reader presses
  (INSTALLER-16) on a first install, and both so and with the mouse over a running Mabel, which
  Setup closes first. With Windows' own service for it switched off, Setup can't ask which programs
  run: it says Mabel seems to be running, and installs once Mabel is closed. Advanced install on a
  second Setup doesn't offer "Keep Mabel up to date"; on a first one it does, ticked. Each page is
  kept as a picture.

  Not seen by it: the browser opening by itself and the tray's icon, for the desktop there is another
  account's; SmartScreen, for a file made on the machine isn't marked as downloaded; an
  administrator's question, which Setup never asks; a desktop edition of Windows.

### RetroArch left alone (the maintainer, 2026-12-18)

- **WINDOWS-25** The setup never turns RetroArch's network commands on, never starts RetroArch,
  never copies or writes `retroarch.cfg` but to put back what an earlier setup changed, and adds
  no firewall rule (NETWORK-15; until 2026-12-18 it added the phone's). When an earlier setup's changes are there (its record of the
  `retroarch.cfg` it changed, or its RetroArch block rules), a normal run says so first, says
  Mabel no longer uses them, and offers them back, each with a yes: the three settings put
  back to the values recorded before that setup's first change (a setting that wasn't there is
  removed; every other line as the player has it now), only while RetroArch is closed (checked
  again just before writing); then the block rules removed, only once no `retroarch.cfg` has
  `network_cmd_enable = "true"`: not the recorded one (read before its record is dropped, so a
  port that was on before that setup, and is put back on, keeps them), nor one in the places
  that setup looked (`%APPDATA%\RetroArch`, `C:\RetroArch-Win64`, `C:\RetroArch`, Steam's
  RetroArch), which it may have changed without a record left; and only with RetroArch closed
  (an elevated RetroArch's folder can't be read). While one has, or RetroArch is open, the
  rules stay and the setup says why. Before the question it says a `retroarch.cfg` given to an
  earlier setup by `-RetroArchCfg` is one it can't know of, to check first. A record whose file
  is gone is said and dropped; one without the three recorded values fails, writing nothing. The dated backup that
  setup made is left beside the file, and the setup says so. `-Undo` takes them back the same
  way (WINDOWS-19). Why put the three settings back rather than copy the backup over: the backup
  is as old as the first setup, and the player's RetroArch settings since would be lost.

## Security design (`.claude/rules/security-design.md`)

Nothing new leaves the laptop. What crosses a boundary in this slice:

| What | Controlled by | Goes to, through |
|---|---|---|
| A folder a plugin asks for (`~/…` in its manifest) | the plugin (hostile) | judged by the core (WINDOWS-01..09); a refused one only names itself in Settings, as on Linux |
| Where a folder leads (links, junctions, short names) | the player's own disk, and anything else running as the player | Windows' own resolution; the judged path is what's read |
| `%APPDATA%`, `%LOCALAPPDATA%`, `%ProgramFiles%`, `%SystemRoot%`, `%ProgramData%` | the player's environment | more never-readable places, never fewer: the home-folder defaults stay listed whatever they say |
| The page the laptop's browser opens | the core (`http://localhost:<port>/`, NETWORK-11) | the laptop's browser, through `explorer.exe`, only when the launcher asks (`MABEL_OPEN_PAGE=1`) or the tray's Open is chosen; never a URL from a plugin or the network |
| Mabel's port (4310) | the core, and the player's switch (`network-access.md`) | this computer only, until the switch lets other devices connect; then whoever Windows' own prompt and the network let in (NETWORK-13) |
| RetroArch's command port (55355) | RetroArch (1.22.2 binds every network) | not turned on by Mabel any more, and not used on Windows (WINMEM-12). An earlier setup's port and rules come off together, the rules only once the port is off (WINDOWS-25) |
| A log the tester sends back | the daemon's log (`Mabel.log` in its folder, TRAY-11): plugin text, folder paths with the user name | whoever they send it to, by hand; the README says what it may hold |
| `retroarch.cfg` lines | the earlier setup's record (three fixed keys, the values it found before its first change; the file's path it changed) | that file, only to put the three keys back (WINDOWS-25); the record is the player's own file under `~/.config/mabel` |
| PowerShell's execution policy (WINDOWS-21) | the player's machine | lifted for the setup's own run only (`-ExecutionPolicy Bypass` in `Setup-Mabel.cmd`, as the elevated firewall steps already did); the machine's policy is unchanged, and Group Policy still wins |
| Firewall rules | the setup script (fixed names) | removed only: an earlier setup's RetroArch and phone rules, through an elevated PowerShell the player approves, given only a step's name |
| `MABEL_DISC` (`MABEL_NETCMD_DISC` before 2026-12-18) | the player | their account's environment; the setup no longer sets it (the disc is found by itself, DISC-01), its `-Undo` clears either name; the daemon reads the disc to identify it, and looks for its game in RetroArch's and DuckStation's memory (WINMEM-05) |
| `koffi.node` beside the bundle | koffi's source, built by this repository's CI (WINMEM-09) | the zip, checked by sha256 when it's packed (WINMEM-10) |
| The zip | the maintainer's build (pinned Node by sha256, made into `Mabel.exe` with only our own resources and script added; pinned plugins by sha256) | the tester, by hand; its sha256 beside it |

- **Anything a plugin controls is hostile.** A plugin names folders (`~/…`); the core decides.
  On Windows its asset code can't name a share, a device or a stream (WINDOWS-04), can't reach
  AppData, Windows' saved logins, browser profiles, Steam's logins, `.ssh` or Windows' own folders
  (WINDOWS-05..07), and a junction or link leading there is followed first (WINDOWS-03). Plugins
  can't create links: their code runs sandboxed with no file access.
- **Reach, compared with Linux.** No systemd unit hides the never-readable places on Windows
  (`InaccessiblePaths` on Linux), so the path rule is the only boundary for asset code; recorded
  in `docs/plugin-architecture.md` as the Windows daemon's residual risk. A hard link the player's
  own account makes into a game folder is beyond any path check, as on Linux (SETTINGS-52).
- **Letter case.** Windows matches names in any case; the rule folds case one character at a
  time as NTFS compares names (through upper case), never changing a name's length, so a
  never-readable place can't be dodged by spelling. A folder set case-sensitive (WSL's
  per-folder flag) is judged as if it weren't: `GAMES` beside `Games` is a game folder too. Both
  are under the same home folder, so nothing outside the rule becomes readable.
- **The setup script** changes only what it names, each with a yes. It no longer turns
  RetroArch's port on (M11: on 1.22.2 the port binds every network, and `LOAD_CORE` with a
  `\\host\share` path would load code from the network), so it no longer needs rules to block
  it. An earlier setup's block rules come off only after its port does (WINDOWS-25), so a player
  who says no to putting the settings back keeps the rules that protect the port. It adds no
  rule any more (NETWORK-15): Mabel's port is closed to the network until the player's
  switch opens it. It never turns off Windows Firewall and runs elevated only for the rule
  commands that remove an earlier setup's rules.
- **Files a game folder holds.** A portable emulator on Windows keeps its settings beside its exe
  (RetroArch's `retroarch.cfg` holds a RetroAchievements token), and a game folder may hold one:
  the rule judges folders, not file names, on Linux and Windows alike. No core list of file
  names: the maintainer decided on 2026-12-17 (#38) that each plugin declares the files it
  reads and the player sees the list (`plugin-files.md`, FILES-01..16), and that spec also
  takes Windows' moved folders and Steam outside its usual places (FILES-17..21).
- **The laptop's browser keeps the page's storage under `localhost`** (the AI key among it) since
  2026-12-18 (NETWORK-11), the same on every network; before, it was kept under the network
  address it opened, which on another network may be another machine's.
- **The zip isn't Authenticode-signed.** Its updates are signed (`docs/specs/updates.md`); the
  first zip still comes by hand. The tester gets it
  from the maintainer by hand, and its sha256 by another way (a message), so the two don't
  travel together. Node inside is the exact build pinned by
  sha256 (WINDOWS-11).
- **The receiver may be the plugin's author:** no report or link leaves in this slice.

## Not in this slice

The installer is `windows-installer.md`; start at login waits for #23 (the tray app is `windows-tray.md`);
a run on Windows 10 itself (CI's `windows-latest` and `windows-2022` stand in, WINDOWS-24, 26); identification without the disc (a RAM fingerprint,
spike step 3), which is next: the game worked out from the running emulator replaces the disc
setting and the search (`windows-installer.md`); native Windows ports; a RetroArch run as administrator (WINMEM-07 says so on the
screens).
