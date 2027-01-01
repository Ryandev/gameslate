# Mabel's Windows installer, and the disc found by itself

A tester installs Mabel on Windows with one download, `Mabel-<version>-Setup.exe`, and
plays: no zip to unpack, no setup script, no question about the game. The zip
(`docs/specs/windows.md`) stays: the updater installs it (`docs/specs/updates.md`), and testers who
have it keep it.

## Decided (the maintainer, 2026-12-18)

- **Inno Setup**, built in our Windows CI, as `Mabel-<version>-Setup.exe`: off the shelf, not
  our own script. MSI or winget waits for #23. Its licence allows it: "permission is granted to
  anyone to use this software for any purpose, including commercial applications", with the
  copyright notice kept in binary redistributions (the setup's About box keeps it); jrsoftware
  asks commercial users, above USD 5,000 a year, to buy a licence, "not strictly required", and
  asks nothing of non-commercial use, which Mabel is (read 2026-12-18,
  jrsoftware.org/files/is/license.txt and isorder.php).
- **Welcome page:** "Install" or "Advanced install…".
  - **Install:** no questions and no administrator prompt. It installs per user, into
    `{localappdata}\Programs\Mabel` (Inno's `PrivilegesRequired=lowest`), and adds a Start
    menu entry.
  - **Advanced install:** also shows the install location and a "desktop icon" tickbox, off by
    default.
- **Both icons** (Start menu and desktop) start Mabel and open the browser. When Mabel is
  already running, they just open the browser (TRAY-14's `mabel open`).
- **Last page:** a ticked "Run Mabel now". Finish starts Mabel, which goes to the tray
  (`windows-tray.md`), and opens the browser.
- **An uninstall entry** in Windows' Apps list. It stops Mabel first, removes the app and its
  shortcuts, and asks whether to keep Mabel's own data (map builds, notes, settings, logs).
  The browser UI's uninstall stays with #23 (its 2026-12-18 comment), designed in `uninstall.md`.
- **The installer asks nothing about the game.** The disc is found after install (below).
- **No firewall step in the installer.** Mabel answers only this computer until Settings lets
  other devices connect (`network-access.md`, decided the same day); Windows asks itself then.
- **Not Authenticode-signed:** SmartScreen says "unknown publisher"; the README says what to
  click.

### What Windows' firewall prompt says (seen on the laptop, Windows 11, 2026-12-18)

Mabel runs as `app\Mabel.exe` (`windows.md`, WINDOWS-27), so the prompt names
Mabel. Since the switch (`network-access.md`) it comes when "Let other devices on this
network connect" is first turned on, not at the first start. On the laptop (2026-12-18, the
installer's own build, before the switch) it came up titled "Windows Security": "Do you want to
allow public and private networks to access this app?", "Windows Firewall has blocked some
features of Mabel on all public and private networks.", Name "Mabel" with Mabel's
icon, Publisher "Mabel" (the exe's own company name: it is unsigned, so Windows vouches for
none of it), a "Show more" link, and two buttons, **Allow** and **Cancel**: no tickboxes for
Private and Public (older Windows builds show them). The switch's note (NETWORK-13) and the
README say that this prompt comes when the switch is turned on, and that Allow lets their phone
reach Mabel (on any network, as the prompt says) while Cancel keeps phones out. Until
Mabel.exe it named "Node.js JavaScript Runtime", publisher Node.js, which meant nothing to a
tester. Not clicked on the laptop: it changes the maintainer's firewall.

### `Setup-Mabel.ps1` (decided here, 2026-12-18)

The installer replaces it for new testers and doesn't carry it: the phone's firewall rules give
way to Windows' own prompt (above), and the disc is found by itself. The zip keeps carrying it,
with its disc step gone and, since the switch, its phone step gone too (NETWORK-15), for the one
job left: `Setup-Mabel.cmd -Undo` takes back what an
earlier setup did (RetroArch's settings, its firewall rules, the old disc setting), run from the
zip's folder. The installer's upgrade doesn't fold that in: it would need administrator rights
for the firewall rules, which the default install never asks for. The README tells a tester who
used the zip to run the undo there before deleting the zip.

## Criteria: the installer (`deploy/windows/Mabel.iss`, `tools/package-windows-installer.mjs`)

- **INSTALLER-01** `tools/package-windows-installer.mjs` builds
  `release/Mabel-<version>-Setup.exe`, with its `.sha256`, from the tester's zip (the same
  files, `Mabel-<version>/` unpacked), with Inno Setup at the version pinned in
  `deploy/windows/innosetup.json`, downloaded from its GitHub release and checked against the
  pinned sha256: a download that differs stops the build. It runs only on Windows.
- **INSTALLER-02** The welcome page has two ways on: **Install** (the default button) and
  **Advanced install…**. Install goes straight to installing: no location, no tickbox, no ready
  page, and never an administrator prompt (`PrivilegesRequired=lowest`, no override dialog). It
  installs to `%LOCALAPPDATA%\Programs\Mabel` and adds the Start menu entry "Mabel".
- **INSTALLER-03** Advanced install shows the install location, then a "Create a desktop icon"
  tickbox that starts unticked, then the "Game plugins" page (PLUGINS-82), then installs.
- **INSTALLER-04** The Start menu entry and the desktop icon run `Mabel.cmd --open`, which
  carries nothing in the address, no token (PAIRING-47, 48; decided 2026-12-22, #194): with no
  Mabel on its port it starts Mabel (to the tray) and the launcher, not the daemon, opens
  its page in the browser once it listens, that start only (a Restart from the tray opens nothing, TRAY-07); with one there,
  it opens that one's page and starts nothing (TRAY-14), as now (the check that the port
  answers as Mabel's own daemon, PAIRING-56, went with the token: 2026-12-22, #194). Plain `Mabel.cmd` still opens the
  page on the first start only.
- **INSTALLER-05** The last page has "Run Mabel now", ticked; Finish with it ticked runs
  `Mabel.cmd --open`, as the player (Inno's `runasoriginaluser`): it opens the PC's browser and
  nothing more (decided 2026-12-22, #194: no token, no `--setup`; PAIRING-47). Whichever device
  loads Mabel first becomes its primary (PAIRING-59), normally that browser. A silent install
  (`/VERYSILENT`) runs nothing and opens nothing: the first device to load Mabel becomes the
  primary, however long that takes (PAIRING-52). Setup.exe is 32-bit, so this runs in the 32-bit `cmd.exe`, where
  `System32` is `SysWOW64` and has no `conhost.exe`: the launcher starts the real one
  (`Sysnative`) there. Why: on the laptop on 2026-12-18 Finish showed "Windows cannot find
  'C:\WINDOWS\System32\conhost.exe'" and started nothing.
- **INSTALLER-06** The install adds Mabel to Windows' Apps list for this account (its own
  uninstall key under HKCU), with its name, version, publisher and icon.
- **INSTALLER-07** The uninstaller, once the player has said yes to uninstalling, stops the
  Mabel installed in its folder first, and only that one: a process is that Mabel only
  when its image is exactly `<folder>\app\Mabel.exe` (compared whole, in any letter case,
  never by a prefix or a command line); each `MabelTray` window such a process owns is sent
  the tray's Quit, and any such process still running after 20 s is ended (its launcher's loop
  ends with it, as the exit isn't 75). A Mabel run from another folder (a zip) is left
  running. A Mabel it can't stop stops the uninstall, saying how to quit it, with nothing
  removed. Then it removes the installed files, the build an update put in (`app\`, `update\`),
  the Start menu entry and the desktop icon.
- **INSTALLER-08** The uninstaller asks "Keep your Mabel data?" (map builds, notes, settings
  and logs: `%USERPROFILE%\.config\mabel`, `.local\share\mabel`, `.cache\mabel`, and
  the logs in Mabel's folder), saying that another copy of Mabel on this account uses the
  same data. Yes keeps them; No deletes them. A silent uninstall keeps them, unless run with
  `/REMOVEDATA`. A data folder that is a link (a junction) is removed as the link, never followed
  (Inno's `DelTree` removes a reparse point without deleting inside it). Afterwards nothing of the
  app is left: no installed file, no shortcut, no Apps list entry; the folder itself only when it
  holds kept logs. The exception is Setup's and the uninstaller's own logs in the player's temp folder
  (INSTALLER-16), which stay until Windows or the player clears it.
- **INSTALLER-09** Installing over an installed Mabel stops it as INSTALLER-07 does first,
  keeps its data and settings, and replaces its files; an update's build in `app\` is replaced by
  the installer's. What an update keeps in `update\` that is not a build (`state.json`: the Updates
  switch, the last check and the key statements seen) stays, so a second Setup never turns updates back
  on for someone who turned them off; the staged build, the one before it and the launcher's marks go
  (the lead, 2027-01-01, #1316).
- **INSTALLER-10** The installer asks nothing about the game and changes nothing outside its folder,
  the shortcuts and its Apps list entry: no firewall rule, no environment variable, no administrator
  prompt. The one exception is its log in the player's temp folder (INSTALLER-16). It doesn't carry
  `Setup-Mabel.ps1`. Started elevated ("Run as administrator"), an interactive install refuses,
  saying to start it as yourself: elevated, it would install into the administrator account's
  folders and start Mabel with its rights. A silent one goes on (CI's runner and an administrator's
  own script run elevated).
- **INSTALLER-11** CI's Windows job builds the installer on every push (both images), installs it
  silently into a folder of its own, starts the installed Mabel with a home folder and port
  of its own, checks it answers, uninstalls it silently and checks the installed Mabel
  stopped and nothing of it is left; and each image uploads the installer it built as the
  run's artifact `Mabel-Setup-<image>` (`Mabel-Setup-windows-latest`,
  `Mabel-Setup-windows-2022`) on pushes to `main` only, so the maintainer can try it with no
  release (testers get the release's: the security table below). It starts the installed Mabel through the 32-bit `cmd.exe`, as Finish's "Run
  Mabel now" does (Inno's Setup.exe is a 32-bit program). The release workflow builds it on Windows from the release's zip, in a job with a
  read-only token that runs only the repo's tool and the pinned Inno Setup, and the publish job
  attaches it, with its `.sha256`, beside the zip.
- **INSTALLER-12** `README-tester.txt` gives the installer's flow: what SmartScreen says ("Windows
  protected your PC", unknown publisher) and what to click ("More info", then "Run anyway");
  Install or Advanced install; that Mabel answers only the laptop until Settings → Share with
  another device's "Let other devices on this network connect" is turned on, and that Windows'
  firewall prompt naming Mabel (WINDOWS-27) comes then, and what to choose; to turn
  it off on public Wi-Fi; the tray; the disc found by itself (where to put it); how to uninstall, and what
  "keep your data" keeps; and, for a tester who used the zip, `Setup-Mabel.cmd -Undo` there
  first.
- **INSTALLER-13** The uninstaller deletes
  `%USERPROFILE%\.config\mabel\tls` (Mabel's certificate authority and server
  certificate, `pairing.md`) whatever the data choice, from the Apps list and from Mabel's
  own page (`uninstall.md`) alike: a kept data folder would keep a key every device that
  installed Mabel's certificate trusts for any name (`pairing.md`, risk a).
- **INSTALLER-14** When `tls\` is still there after the uninstaller deleted it (another program
  holds a file in it open), the uninstaller says so rather than leave the key unannounced: an
  uninstall the player runs from the Apps list shows a message naming the folder, and every
  uninstall, silent ones too (Mabel's own page runs one, `uninstall.md`), writes a note,
  `Mabel-certificate-key-left-behind.txt`, into the home folder naming the folder and why it
  matters (the key is trusted by every device that installed Mabel's certificate). A later
  uninstall that does remove `tls\` deletes the note. The uninstall itself still finishes.
- **INSTALLER-16** Install pressed by a screen reader or voice control installs as a click does,
  over a running Mabel too. They press by a message they wait on, and Windows lets Setup ask nothing
  of it until that is answered, so Setup answers it before it asks which programs run. When Windows
  can't be asked at all, and the files of Mabel's own programs in the folder can be changed, neither
  runs and Setup goes on. When they can't, it says that Mabel seems to be running or that the
  account may not change them, and how to quit Mabel and try again (Back), with nothing installed.
  The uninstaller does the same and removes nothing then. Why Windows couldn't be asked is in the
  log each run of Setup, and of the uninstaller from Windows' Apps list (one from Mabel's own page
  writes none), writes to the player's own temp folder (`%TEMP%\Setup Log <date> #<number>.txt`,
  `%TEMP%\Uninstall Log …`). It stays on that computer: nothing in Mabel reads or sends it. (Seen
  2027-01-01: pressed so, Setup stopped with "Runtime error … SWbemLocator".)

- **INSTALLER-15** **Keep Mabel up to date** (the maintainer, 2027-01-01: "We should assume automatic
  updates, have on by default, users can turn off & maybe during install (under advanced install only)
  users can turn it off"). Advanced install's task page has one more task, "Keep Mabel up to date",
  ticked, under "Updates:". It is listed only where no Mabel is installed yet: on a second Setup it is
  not shown, the answer lives in Settings. A plain Install asks nothing and leaves updates on. Unticked on
  a first install, Setup writes the empty file `updates-start-off` beside `plugins-wanted.json` (the install's
  top folder); Mabel only reads that it is there and never writes or removes it (the lead's rule
  for both systems: a saved switch always wins, and with none saved updates are on unless that file is
  there). Setup writes nothing else about updates, and never Mabel's `update\state.json`. An uninstall
  removes the file. _(not run on Windows here: CI builds the installer, `windows-installer.test.ts` reads the
  script)_

## Criteria: the disc, found by itself (`packages/daemon/src/game-folders/disc-search.ts`)

A browser can't hand Mabel a file path, and a disc is too big to upload, so Mabel looks
for it. Windows only: elsewhere the launch wrapper names the game, and RetroArch's network
commands (`netcmd.md`) still take a named disc.

- **DISC-01** On Windows, with no disc named, Mabel looks for the disc itself in the folders
  the loaded plugins' manifests declare for their games (each game input's `folders` and
  `subfolders`), only those the folder rule offers as game folders (WINDOWS-01..09,
  SETTINGS-40..43: links followed and judged first, never a never-readable place, never one
  leading elsewhere), and only their plain files (never a link) of the input's own types (its
  `extensions`, in any letter case) that are disc images (`.cue`, `.bin`, `.iso`, `.img`; never an `.m3u`). To pick
  discs it reads only what identifying one reads (a `.cue`'s text, the data track's `SYSTEM.CNF`
  and boot EXE), never a whole image, and keeps the discs whose header a loaded plugin lists. It
  looks again at most every 10 s, while something asks (the reader's tick, Settings), so a disc
  put in a folder after Mabel started, or taken away, is seen without a restart. A game
  already streaming goes on until its emulator closes it: the search's answer counts at the next
  look, so a disc copied in mid-game doesn't cut it off. It searches only once the plugins have
  loaded; until then the screens are told nothing about the disc. Settings asks again every
  10 s while it is open, and at once when the connection comes back.
- **DISC-02** Exactly one disc found (a `.cue` and the `.bin` it names are one disc): Mabel
  reads that one, as it read the named disc (WINMEM-05: the whole image hashed once, only then,
  and checked against its plugin's pin), handed the data track the search checked, never the
  `.cue` to read again (DISC-06), and Settings → Connection says "Game disc: `<game>`
  (`<file>` in `<folder>`)", naming the file found (the `.cue`, never the track it names) and its
  game folder as screens name folders (WINDOWS-08). A blocked game's disc is looked for only when no
  allowed game's is found, so it is never said to be missing (SETTINGS-75) and never makes two.
- **DISC-03** None found: the screens' notice (and Settings, beside the QR code) says "Mabel
  didn't find a game disc. Put your disc's files in `<folder>`, or `<folder>`, and it finds it by
  itself.", naming up to three declared folders that are offered, those there first and dot
  folders last; with no folder offered at all, "Mabel has no game folder to look for a disc
  in: no loaded plugin names one it may read." It then names what it found but couldn't use,
  never taking it for no disc: "It found `<file>`: a version of the game its plugin doesn't read
  yet." (a disc whose serial a loaded plugin knows, at a build it doesn't verify; any other game
  stays quiet), and "It couldn't read `<file or folder>`: Mabel.log says why." (a disc its
  platform recognised but couldn't read, or a game folder it couldn't list, which then isn't
  suggested; each said in the log once while it stays so, and tried again at each search). More
  than one found: "Mabel found more than one game disc: `<file>`, `<file>`. Keep one in the
  game folders." The screens' notice shows when it applies (DISC-20, DISC-21), on every page,
  until a game streams. Settings says it all the time, each thing once: a problem beside the QR
  code, the disc read in Connection.
- **DISC-04** The disc setting is `MABEL_DISC`. Set, it names the disc and nothing is
  searched; a name that leads to no file is said ("`MABEL_DISC` names `<file>`, which isn't
  there: Mabel reads no disc."), not read. The old name, `MABEL_NETCMD_DISC`, is still read when `MABEL_DISC` isn't
  set, so a tester whose setup wrote it keeps working, and the log says once, at start, that it
  was read under its old name and to rename it. `Setup-Mabel.cmd -Undo` clears both.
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

- **DISC-20** The screens' "Mabel didn't find a game disc…" notice (and "Mabel has no game
  folder to look for a disc in…") shows only while an emulator Mabel reads (the programs
  `Os.processes.emulators()` lists, WINMEM-02) is running and no usable disc was found: that is
  when the player needs it. Until then the page keeps its other lines (FIRSTRUN-31's steps). It goes again when the emulator closes. Settings goes on saying
  it all the time (DISC-03): this changes the screens' notice only. _(the lead, 2026-12-28, #870;
  replaces "from the first start")_
- **DISC-21** What DISC-03 says about a disc Mabel did find but can't use shows at once, with no
  emulator running: more than one disc, a version of a game its plugin doesn't read yet, and a
  file or folder it couldn't read (that player has a disc, and is told why it isn't read). So do a
  disc the player named that isn't there (DISC-04) and "Mabel is loading its plugins."
  _(the lead, 2026-12-28, #870)_
- **DISC-22** Two discs that both belong to blocked games are not "more than one game disc, keep
  one": neither would be read, so one of them is given and the reader says why it isn't read
  (SETTINGS-75). "More than one" is said only of discs of games that may be read. _(#1039)_
- **DISC-23** A disc file in a form Mabel can't read, in a folder the search looks in, is named for
  what it is, not taken for no disc: "<file>: this is a .chd. Mabel reads .cue and .bin files."
  The file types in the second sentence are those of the games that look in that file's folder (a
  GameCube game's: "Mabel reads .iso files."), sent with each file, merged when a second game looks in the same folder, and never another folder's games' types or one fixed pair. The forms are the core's own list (`.chd`, `.pbp`, `.ecm`, `.mdf`, `.nrg`, `.cso`, `.gcz`,
  `.rvz`, `.wia`), matched on the file's last extension alone; only the file's name and that
  extension go to the screen, nothing is opened, and nothing a plugin wrote is in the sentence.
  Said beside the "didn't find" sentence, as the other things found but not used are (DISC-03),
  and only when no readable disc was found. It waits for an emulator like no disc at all
  (DISC-20): the file is never opened, so it may be of a game Mabel has nothing to do with
  (DISC-03), and Settings says it at once. Reading a `.chd` is not built. _(#1314, 2026-12-31)_
- **DISC-24** A disc of a known game from another region says so: "<file>: this is the European
  disc. Mabel reads the US one." Only when the plugin lists the disc's serial for that game
  (`games[].otherRegions`, each a region from the core's fixed list and its serials, with the
  region the plugin reads in `games[].region`, both needing `minSdk` 0.62.0), and the platform
  gave the serial from the disc itself: never guessed from a file name or a prefix. The region
  words are the core's own table, never a word of the plugin's. Built for PlayStation discs
  (the serial is in the disc's `SYSTEM.CNF`); a console whose platform gives no serial says
  nothing. _(#1314, 2026-12-31)_
- **DISC-27** A file found but not read is named once, whatever the number of games that look
  in its folder: a `.chd` in a folder twenty games share is one entry, and a cue and its data
  track are one disc (as DISC-02 says), named once. Only the first three are named, and the
  rest counted: "And 4 more it didn't use." _(the lead, 2026-12-31, #1314)_
- **DISC-28** A form Mabel can't read never keeps a readable disc from being found: the readable
  files are listed and judged as before (FILES-16), and the other forms are looked for apart,
  by name alone (no file opened or measured, no limit on how many or how big), and only when no
  readable disc was found. _(the lead, 2026-12-31, #1314)_
- _DISC-25 (not built: N64) A ROM's header region ("this is the European cartridge") is not said:
  SHELL-37 leaves an N64 ROM out of the unsupported-version screen because the platform names no
  other revision of a game, and a cartridge is not a disc the search looks for (`hasDiscToFind`).
  Saying it needs the maintainer to reopen that decision, and a place to say it. _(#1314)_
- _DISC-26 (not built: a check on a phone and on Windows) A UI check draws DISC-23's and DISC-24's
  sentences in the screens' notice at 360 px and in Settings. Their words are held at the unit
  level (`DiscLine.test.tsx`, `disc-search.test.ts`) until it is._ _(#1314)_

## Security design (`.claude/rules/security-design.md`)

| What goes out or crosses a boundary | Controlled by | Goes to, through |
|---|---|---|
| The installer itself | our CI's build: the zip's files, Inno Setup pinned by sha256 (its compiler installed fresh from the checked download every build) | testers: the release's, built in a job that installs no dependency, from the release's zip; the CI run's artifact (`Mabel-Setup-<image>`) is for the maintainer's own tries only, as it is built in a job that has run every dependency, so its sha256 vouches for nothing. Not Authenticode-signed, nor covered by the update manifest's signature (updates install the zip) |
| The folders searched for a disc | the plugin's manifest (hostile) | judged by the core's folder rule before any read (DISC-01): a plugin naming `~/.ssh` or `AppData` is refused at load as before (SETTINGS-43); nothing new is readable |
| What is read in a folder | the files there (the player's, a download's, or anything running as the player) | a `.cue`'s text up to 64 KiB, `SYSTEM.CNF` and the boot EXE through the PS1 disc parser that already reads named discs; a found `.cue`'s track only inside its own folder (DISC-06); the whole image (its sha1) only for the one disc kept |
| The disc found: game, file name, folder | the core, from the player's files | every screen of a paired device (PAIRING-69): the file name and the folder as `~/…`, as the cog already names game folders and build inputs; the full path goes to the log only |
| `MABEL_DISC`, `MABEL_NETCMD_DISC` | the player's account environment | the daemon, as before |
| The uninstaller's stop | the installer's own code | a WM_COMMAND Quit posted to Mabel's tray window (what the tray menu's Quit does), only to windows owned by the install folder's own `app\Mabel.exe` (its exact image path); then only those processes ended |

- **No path from a browser.** The proposed "choose a folder or file" step isn't built: Settings
  only says where to put the disc (DISC-03). Every paired device may change pins
  and notes (PAIRING-69), and plugins and builds, so a route taking a path would
  let any of them make Mabel read a path on the PC; the message alone needs none. If choosing is built later (#23), it is refused
  from any device but this PC's own browser, by the connection's address, never a header, and
  the path still goes through the folder rule.
- **The search reads more files than before**, all in folders a plugin could already build maps
  from (asset jobs read whole files there), so the reach doesn't grow: headers to pick discs, the
  whole image only for the one kept. A `.cue` is someone else's text (a download): its track
  path is held to its own folder (DISC-06), so it can't point Mabel at a network share (an
  NTLM hash sent off the network) or out of the folder rule. A named disc (`MABEL_DISC`) is
  the player's own choice and is read as before.
- **Elevation.** The process reader now starts without the player naming a disc, so the
  installer never starts Mabel elevated (INSTALLER-05, 10); an elevated Mabel could read
  elevated processes, which WINMEM-07 rules out.
- **Anything a plugin controls is hostile:** the manifest's folders and extensions only narrow
  the search; the core decides what is read, and nothing the plugin writes reaches the notice.
- **The installer runs no elevated step** and writes no system setting; a per-user install can't
  be changed by another account. Its own files in `%LOCALAPPDATA%\Programs\Mabel` are the
  player's to change, as the zip's folder was: anything running as the player could already
  change the zip's `Mabel.exe`.

## Not in this slice

MSI, winget, start at login and the browser's uninstall (#23); Authenticode signing; choosing the
disc from the browser (above); several discs found at once (DISC-03 asks to keep one, rather than
reading whichever an emulator runs); removing a firewall rule Windows made at its own prompt
(it names the installed `Mabel.exe`, and removing it needs administrator rights: the README says
where it is).
