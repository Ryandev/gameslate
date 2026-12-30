# GameSlate's Windows installer, and the disc found by itself

A tester installs GameSlate on Windows with one download, `GameSlate-<version>-Setup.exe`, and
plays: no zip to unpack, no setup script, no question about the game. The zip
(`docs/specs/windows.md`) stays: the updater installs it (`docs/specs/updates.md`), and testers who
have it keep it.

## Decided (the maintainer, 2026-12-18)

- **Inno Setup**, built in our Windows CI, as `GameSlate-<version>-Setup.exe`: off the shelf, not
  our own script. MSI or winget waits for #23. Its licence allows it: "permission is granted to
  anyone to use this software for any purpose, including commercial applications", with the
  copyright notice kept in binary redistributions (the setup's About box keeps it); jrsoftware
  asks commercial users, above USD 5,000 a year, to buy a licence, "not strictly required", and
  asks nothing of non-commercial use, which GameSlate is (read 2026-12-18,
  jrsoftware.org/files/is/license.txt and isorder.php).
- **Welcome page:** "Install" or "Advanced install…".
  - **Install:** no questions and no administrator prompt. It installs per user, into
    `{localappdata}\Programs\GameSlate` (Inno's `PrivilegesRequired=lowest`), and adds a Start
    menu entry.
  - **Advanced install:** also shows the install location and a "desktop icon" tickbox, off by
    default.
- **Both icons** (Start menu and desktop) start GameSlate and open the browser. When GameSlate is
  already running, they just open the browser (TRAY-14's `gameslate open`).
- **Last page:** a ticked "Run GameSlate now". Finish starts GameSlate, which goes to the tray
  (`windows-tray.md`), and opens the browser.
- **An uninstall entry** in Windows' Apps list. It stops GameSlate first, removes the app and its
  shortcuts, and asks whether to keep GameSlate's own data (map builds, notes, settings, logs).
  The browser UI's uninstall stays with #23 (its 2026-12-18 comment), designed in `uninstall.md`.
- **The installer asks nothing about the game.** The disc is found after install (below).
- **No firewall step in the installer.** GameSlate answers only this computer until Settings lets
  other devices connect (`network-access.md`, decided the same day); Windows asks itself then.
- **Not Authenticode-signed:** SmartScreen says "unknown publisher"; the README says what to
  click.

### What Windows' firewall prompt says (seen on the laptop, Windows 11, 2026-12-18)

GameSlate runs as `app\GameSlate.exe` (`windows.md`, WINDOWS-27), so the prompt names
GameSlate. Since the switch (`network-access.md`) it comes when "Let other devices on this
network connect" is first turned on, not at the first start. On the laptop (2026-12-18, the
installer's own build, before the switch) it came up titled "Windows Security": "Do you want to
allow public and private networks to access this app?", "Windows Firewall has blocked some
features of GameSlate on all public and private networks.", Name "GameSlate" with GameSlate's
icon, Publisher "GameSlate" (the exe's own company name: it is unsigned, so Windows vouches for
none of it), a "Show more" link, and two buttons, **Allow** and **Cancel**: no tickboxes for
Private and Public (older Windows builds show them). The switch's note (NETWORK-13) and the
README say that this prompt comes when the switch is turned on, and that Allow lets their phone
reach GameSlate (on any network, as the prompt says) while Cancel keeps phones out. Until
GameSlate.exe it named "Node.js JavaScript Runtime", publisher Node.js, which meant nothing to a
tester. Not clicked on the laptop: it changes the maintainer's firewall.

### `Setup-GameSlate.ps1` (decided here, 2026-12-18)

The installer replaces it for new testers and doesn't carry it: the phone's firewall rules give
way to Windows' own prompt (above), and the disc is found by itself. The zip keeps carrying it,
with its disc step gone and, since the switch, its phone step gone too (NETWORK-15), for the one
job left: `Setup-GameSlate.cmd -Undo` takes back what an
earlier setup did (RetroArch's settings, its firewall rules, the old disc setting), run from the
zip's folder. The installer's upgrade doesn't fold that in: it would need administrator rights
for the firewall rules, which the default install never asks for. The README tells a tester who
used the zip to run the undo there before deleting the zip.

## Criteria: the installer (`deploy/windows/GameSlate.iss`, `tools/package-windows-installer.mjs`)

- **INSTALLER-01** `tools/package-windows-installer.mjs` builds
  `release/GameSlate-<version>-Setup.exe`, with its `.sha256`, from the tester's zip (the same
  files, `GameSlate-<version>/` unpacked), with Inno Setup at the version pinned in
  `deploy/windows/innosetup.json`, downloaded from its GitHub release and checked against the
  pinned sha256: a download that differs stops the build. It runs only on Windows.
- **INSTALLER-02** The welcome page has two ways on: **Install** (the default button) and
  **Advanced install…**. Install goes straight to installing: no location, no tickbox, no ready
  page, and never an administrator prompt (`PrivilegesRequired=lowest`, no override dialog). It
  installs to `%LOCALAPPDATA%\Programs\GameSlate` and adds the Start menu entry "GameSlate".
- **INSTALLER-03** Advanced install shows the install location, then a "Create a desktop icon"
  tickbox that starts unticked, then the "Game plugins" page (PLUGINS-82), then installs.
- **INSTALLER-04** The Start menu entry and the desktop icon run `GameSlate.cmd --open`, which
  carries nothing in the address, no token (PAIRING-47, 48; decided 2026-12-22, #194): with no
  GameSlate on its port it starts GameSlate (to the tray) and the launcher, not the daemon, opens
  its page in the browser once it listens, that start only (a Restart from the tray opens nothing, TRAY-07); with one there,
  it opens that one's page and starts nothing (TRAY-14), as now (the check that the port
  answers as GameSlate's own daemon, PAIRING-56, went with the token: 2026-12-22, #194). Plain `GameSlate.cmd` still opens the
  page on the first start only.
- **INSTALLER-05** The last page has "Run GameSlate now", ticked; Finish with it ticked runs
  `GameSlate.cmd --open`, as the player (Inno's `runasoriginaluser`): it opens the PC's browser and
  nothing more (decided 2026-12-22, #194: no token, no `--setup`; PAIRING-47). Whichever device
  loads GameSlate first becomes its primary (PAIRING-59), normally that browser. A silent install
  (`/VERYSILENT`) runs nothing and opens nothing: the first device to load GameSlate becomes the
  primary, however long that takes (PAIRING-52). Setup.exe is 32-bit, so this runs in the 32-bit `cmd.exe`, where
  `System32` is `SysWOW64` and has no `conhost.exe`: the launcher starts the real one
  (`Sysnative`) there. Why: on the laptop on 2026-12-18 Finish showed "Windows cannot find
  'C:\WINDOWS\System32\conhost.exe'" and started nothing.
- **INSTALLER-06** The install adds GameSlate to Windows' Apps list for this account (its own
  uninstall key under HKCU), with its name, version, publisher and icon.
- **INSTALLER-07** The uninstaller, once the player has said yes to uninstalling, stops the
  GameSlate installed in its folder first, and only that one: a process is that GameSlate only
  when its image is exactly `<folder>\app\GameSlate.exe` (compared whole, in any letter case,
  never by a prefix or a command line); each `GameSlateTray` window such a process owns is sent
  the tray's Quit, and any such process still running after 20 s is ended (its launcher's loop
  ends with it, as the exit isn't 75). A GameSlate run from another folder (a zip) is left
  running. A GameSlate it can't stop stops the uninstall, saying how to quit it, with nothing
  removed. Then it removes the installed files, the build an update put in (`app\`, `update\`),
  the Start menu entry and the desktop icon.
- **INSTALLER-08** The uninstaller asks "Keep your GameSlate data?" (map builds, notes, settings
  and logs: `%USERPROFILE%\.config\gameslate`, `.local\share\gameslate`, `.cache\gameslate`, and
  the logs in GameSlate's folder), saying that another copy of GameSlate on this account uses the
  same data. Yes keeps them; No deletes them. A silent uninstall keeps them, unless run with
  `/REMOVEDATA`. A data folder that is a link (a junction) is removed as the link, never followed
  (Inno's `DelTree` removes a reparse point without deleting inside it). Afterwards nothing of the
  app is left: no installed file, no shortcut, no Apps list entry; the folder itself only when it
  holds kept logs.
- **INSTALLER-09** Installing over an installed GameSlate stops it as INSTALLER-07 does first,
  keeps its data and settings, and replaces its files; an update's build in `app\` is replaced by
  the installer's.
- **INSTALLER-10** The installer asks nothing about the game and changes nothing outside its
  folder, the shortcuts and its Apps list entry: no firewall rule, no environment variable, no
  administrator prompt. It doesn't carry `Setup-GameSlate.ps1`. Started elevated ("Run as
  administrator"), an interactive install refuses, saying to start it as yourself: elevated, it
  would install into the administrator account's folders and start GameSlate with its rights.
  A silent one goes on (CI's runner and an administrator's own script run elevated).
- **INSTALLER-11** CI's Windows job builds the installer on every push (both images), installs it
  silently into a folder of its own, starts the installed GameSlate with a home folder and port
  of its own, checks it answers, uninstalls it silently and checks the installed GameSlate
  stopped and nothing of it is left; and each image uploads the installer it built as the
  run's artifact `GameSlate-Setup-<image>` (`GameSlate-Setup-windows-latest`,
  `GameSlate-Setup-windows-2022`) on pushes to `main` only, so the maintainer can try it with no
  release (testers get the release's: the security table below). It starts the installed GameSlate through the 32-bit `cmd.exe`, as Finish's "Run
  GameSlate now" does (Inno's Setup.exe is a 32-bit program). The release workflow builds it on Windows from the release's zip, in a job with a
  read-only token that runs only the repo's tool and the pinned Inno Setup, and the publish job
  attaches it, with its `.sha256`, beside the zip.
- **INSTALLER-12** `README-tester.txt` gives the installer's flow: what SmartScreen says ("Windows
  protected your PC", unknown publisher) and what to click ("More info", then "Run anyway");
  Install or Advanced install; that GameSlate answers only the laptop until Settings → Share with
  another device's "Let other devices on this network connect" is turned on, and that Windows'
  firewall prompt naming GameSlate (WINDOWS-27) comes then, and what to choose; to turn
  it off on public Wi-Fi; the tray; the disc found by itself (where to put it); how to uninstall, and what
  "keep your data" keeps; and, for a tester who used the zip, `Setup-GameSlate.cmd -Undo` there
  first.
- **INSTALLER-13** The uninstaller deletes
  `%USERPROFILE%\.config\gameslate\tls` (GameSlate's certificate authority and server
  certificate, `pairing.md`) whatever the data choice, from the Apps list and from GameSlate's
  own page (`uninstall.md`) alike: a kept data folder would keep a key every device that
  installed GameSlate's certificate trusts for any name (`pairing.md`, risk a).
- **INSTALLER-14** When `tls\` is still there after the uninstaller deleted it (another program
  holds a file in it open), the uninstaller says so rather than leave the key unannounced: an
  uninstall the player runs from the Apps list shows a message naming the folder, and every
  uninstall, silent ones too (GameSlate's own page runs one, `uninstall.md`), writes a note,
  `GameSlate-certificate-key-left-behind.txt`, into the home folder naming the folder and why it
  matters (the key is trusted by every device that installed GameSlate's certificate). A later
  uninstall that does remove `tls\` deletes the note. The uninstall itself still finishes.

## Criteria: the disc, found by itself (`packages/daemon/src/game-folders/disc-search.ts`)

A browser can't hand GameSlate a file path, and a disc is too big to upload, so GameSlate looks
for it. Windows only: elsewhere the launch wrapper names the game, and RetroArch's network
commands (`netcmd.md`) still take a named disc.

- **DISC-01** On Windows, with no disc named, GameSlate looks for the disc itself in the folders
  the loaded plugins' manifests declare for their games (each game input's `folders` and
  `subfolders`), only those the folder rule offers as game folders (WINDOWS-01..09,
  SETTINGS-40..43: links followed and judged first, never a never-readable place, never one
  leading elsewhere), and only their plain files (never a link) of the input's own types (its
  `extensions`, in any letter case) that are disc images (`.cue`, `.bin`, `.iso`, `.img`; never an `.m3u`). To pick
  discs it reads only what identifying one reads (a `.cue`'s text, the data track's `SYSTEM.CNF`
  and boot EXE), never a whole image, and keeps the discs whose header a loaded plugin lists. It
  looks again at most every 10 s, while something asks (the reader's tick, Settings), so a disc
  put in a folder after GameSlate started, or taken away, is seen without a restart. A game
  already streaming goes on until its emulator closes it: the search's answer counts at the next
  look, so a disc copied in mid-game doesn't cut it off. It searches only once the plugins have
  loaded; until then the screens are told nothing about the disc. Settings asks again every
  10 s while it is open, and at once when the connection comes back.
- **DISC-02** Exactly one disc found (a `.cue` and the `.bin` it names are one disc): GameSlate
  reads that one, as it read the named disc (WINMEM-05: the whole image hashed once, only then,
  and checked against its plugin's pin), handed the data track the search checked, never the
  `.cue` to read again (DISC-06), and Settings → Connection says "Game disc: `<game>`
  (`<file>` in `<folder>`)", naming the file found (the `.cue`, never the track it names) and its
  game folder as screens name folders (WINDOWS-08). A blocked game's disc is looked for only when no
  allowed game's is found, so it is never said to be missing (SETTINGS-75) and never makes two.
- **DISC-03** None found: the screens' notice (and Settings, beside the QR code) says "GameSlate
  didn't find a game disc. Put your disc's files in `<folder>`, or `<folder>`, and it finds it by
  itself.", naming up to three declared folders that are offered, those there first and dot
  folders last; with no folder offered at all, "GameSlate has no game folder to look for a disc
  in: no loaded plugin names one it may read." It then names what it found but couldn't use,
  never taking it for no disc: "It found `<file>`: a version of the game its plugin doesn't read
  yet." (a disc whose serial a loaded plugin knows, at a build it doesn't verify; any other game
  stays quiet), and "It couldn't read `<file or folder>`: GameSlate.log says why." (a disc its
  platform recognised but couldn't read, or a game folder it couldn't list, which then isn't
  suggested; each said in the log once while it stays so, and tried again at each search). More
  than one found: "GameSlate found more than one game disc: `<file>`, `<file>`. Keep one in the
  game folders." The screens' notice shows when it applies (DISC-20, DISC-21), on every page,
  until a game streams. Settings says it all the time, each thing once: a problem beside the QR
  code, the disc read in Connection.
- **DISC-04** The disc setting is `GAMESLATE_DISC`. Set, it names the disc and nothing is
  searched; a name that leads to no file is said ("`GAMESLATE_DISC` names `<file>`, which isn't
  there: GameSlate reads no disc."), not read. The old name, `GAMESLATE_NETCMD_DISC`, is still read when `GAMESLATE_DISC` isn't
  set, so a tester whose setup wrote it keeps working, and the log says once, at start, that it
  was read under its old name and to rename it. `Setup-GameSlate.cmd -Undo` clears both.
- **DISC-05** Nothing takes a path from the network: no route sets the disc or a folder, and
  every screen sees only the disc's file name, its game and its folder as `~/…` (or the folder's
  last part outside the home folder). The search never hands a path to a plugin: plugins get the
  disc's memory, as before. It adds nothing to problem records (no file, folder or title).
- **DISC-06** A found `.cue` is a disc only when every track it names is a bare file name beside
  it (no folder part, drive, root, `\\` or `\\?\` start, `:`, `.` or `..`: a folder part could
  pass through a folder link to a share before any check), and each track that is there is a
  plain file (not a link) inside the cue's own folder where Windows says it leads. A cue's answer
  is kept only while the cue and its tracks stay the same, so a cue looked at before its track
  was copied in is a disc once it is. Any other `.cue` is left
  out, said in the log with its full path, and never opened past its own text: a `.cue` from a
  download naming `\\host\share\x.bin` would otherwise make Windows send the player's sign-in
  to that host, and one naming `..\..\AppData\…` would read outside the folder rule.

- **DISC-20** The screens' "GameSlate didn't find a game disc…" notice (and "GameSlate has no game
  folder to look for a disc in…") shows only while an emulator GameSlate reads (the programs
  `Os.processes.emulators()` lists, WINMEM-02) is running and no usable disc was found: that is
  when the player needs it. Until then the page keeps its other lines (FIRSTRUN-31's steps and the
  "How to set up GameSlate" link). It goes again when the emulator closes. Settings goes on saying
  it all the time (DISC-03): this changes the screens' notice only. _(the lead, 2026-12-28, #870;
  replaces "from the first start")_
- **DISC-21** What DISC-03 says about a disc GameSlate did find but can't use shows at once, with no
  emulator running: more than one disc, a version of a game its plugin doesn't read yet, and a
  file or folder it couldn't read (that player has a disc, and is told why it isn't read). So do a
  disc the player named that isn't there (DISC-04) and "GameSlate is loading its plugins."
  _(the lead, 2026-12-28, #870)_
- **DISC-22** Two discs that both belong to blocked games are not "more than one game disc, keep
  one": neither would be read, so one of them is given and the reader says why it isn't read
  (SETTINGS-75). "More than one" is said only of discs of games that may be read. _(#1039)_
- **DISC-23** The search reads nothing in a folder switched off in Permissions, nor through a folder
  around it (FILES-43, 44), nor in any folder of a game whose folders are all off; it is so from the
  next look (DISC-01). Such a folder is never suggested, and a disc in it is never said to be missing:
  with no disc found elsewhere, the message adds "It didn't look in folders switched off in Permissions:
  `<folder>`.", or, with no folder left to look in, says "GameSlate didn't look for a game disc in
  folders switched off in Permissions: `<folder>`." While the file that keeps the switches can't be
  used, nothing is searched and the reason is said (SETTINGS-78).

## Security design (`.claude/rules/security-design.md`)

| What goes out or crosses a boundary | Controlled by | Goes to, through |
|---|---|---|
| The installer itself | our CI's build: the zip's files, Inno Setup pinned by sha256 (its compiler installed fresh from the checked download every build) | testers: the release's, built in a job that installs no dependency, from the release's zip; the CI run's artifact (`GameSlate-Setup-<image>`) is for the maintainer's own tries only, as it is built in a job that has run every dependency, so its sha256 vouches for nothing. Not Authenticode-signed, nor covered by the update manifest's signature (updates install the zip) |
| The folders searched for a disc | the plugin's manifest (hostile) | judged by the core's folder rule before any read (DISC-01): a plugin naming `~/.ssh` or `AppData` is refused at load as before (SETTINGS-43); nothing new is readable |
| What is read in a folder | the files there (the player's, a download's, or anything running as the player) | a `.cue`'s text up to 64 KiB, `SYSTEM.CNF` and the boot EXE through the PS1 disc parser that already reads named discs; a found `.cue`'s track only inside its own folder (DISC-06); the whole image (its sha1) only for the one disc kept |
| The disc found: game, file name, folder | the core, from the player's files | every screen of a paired device (PAIRING-69): the file name and the folder as `~/…`, as the cog already names game folders and build inputs; the full path goes to the log only |
| `GAMESLATE_DISC`, `GAMESLATE_NETCMD_DISC` | the player's account environment | the daemon, as before |
| The uninstaller's stop | the installer's own code | a WM_COMMAND Quit posted to GameSlate's tray window (what the tray menu's Quit does), only to windows owned by the install folder's own `app\GameSlate.exe` (its exact image path); then only those processes ended |

- **No path from a browser.** The proposed "choose a folder or file" step isn't built: Settings
  only says where to put the disc (DISC-03). Every paired device may change pins
  and notes (PAIRING-69), and plugins and builds, so a route taking a path would
  let any of them make GameSlate read a path on the PC; the message alone needs none. If choosing is built later (#23), it is refused
  from any device but this PC's own browser, by the connection's address, never a header, and
  the path still goes through the folder rule.
- **The search reads more files than before**, all in folders a plugin could already build maps
  from (asset jobs read whole files there), so the reach doesn't grow: headers to pick discs, the
  whole image only for the one kept. A `.cue` is someone else's text (a download): its track
  path is held to its own folder (DISC-06), so it can't point GameSlate at a network share (an
  NTLM hash sent off the network) or out of the folder rule. A named disc (`GAMESLATE_DISC`) is
  the player's own choice and is read as before.
- **Elevation.** The process reader now starts without the player naming a disc, so the
  installer never starts GameSlate elevated (INSTALLER-05, 10); an elevated GameSlate could read
  elevated processes, which WINMEM-07 rules out.
- **Anything a plugin controls is hostile:** the manifest's folders and extensions only narrow
  the search; the core decides what is read, and nothing the plugin writes reaches the notice.
- **The installer runs no elevated step** and writes no system setting; a per-user install can't
  be changed by another account. Its own files in `%LOCALAPPDATA%\Programs\GameSlate` are the
  player's to change, as the zip's folder was: anything running as the player could already
  change the zip's `GameSlate.exe`.

## Not in this slice

MSI, winget, start at login and the browser's uninstall (#23); Authenticode signing; choosing the
disc from the browser (above); several discs found at once (DISC-03 asks to keep one, rather than
reading whichever an emulator runs); removing a firewall rule Windows made at its own prompt
(it names the installed `GameSlate.exe`, and removing it needs administrator rights: the README says
where it is).
