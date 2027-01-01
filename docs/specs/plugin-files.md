# The files a plugin reads: declared, shown, and nothing else handed over

A plugin's asset code builds maps from the player's own files. Today it gets every plain file in
the folder it is offered (and in the subfolders its manifest names), narrowed only when the
manifest names file types. A game folder can hold more than the game: a portable emulator keeps
its settings beside it, and RetroArch's `retroarch.cfg` holds a RetroAchievements token (#38).

**Decided (the maintainer, 2026-12-17, #38): general rules, not per-file or per-game quirks; the
fix is visibility.**

> "I dont want to be doing weird quirks per file/game we need general rules here. what happens
> for the next game, instead, we should just let the plugin have access but the plugin should
> declare which files it will read, the user should be aware/review the list upon plugin
> install/activate. The main fix is visibility"

So #38's 2026-12-17 design loses its list of emulator settings and login file names, its scan of
small files for known keys, its report of what those left out, and its special handling of Ship
of Harkinian's settings file. It keeps the general folder rules every plugin is under: the
never-readable folders (SETTINGS-40..43, WINDOWS-01..09), Windows' moved folders and Steam's
account data wherever Steam is. The design comment's own ids (WINDOWS-21..28) were taken since by
`windows.md` for other things, so the criteria here are `FILES-`.

Built in slices: a criterion is in italics, marked not built, until its slice lands.

## Criteria

### The declaration (`packages/sdk/src/plugin-package/files.ts`, `plugin-package/manifest.ts`, `packages/daemon/src/game-folders/input-folders.ts`)

- **FILES-01** Each of a game's input locations in a plugin's manifest may list
  the files its asset code reads, as `files`: patterns relative to the folder the player picks,
  such as `*.z64`, `shipofharkinian.json` or `mods/*.o2r`. A build hands the asset code only the
  plain files that match a pattern of the location it builds from, and never a link (as today,
  SETTINGS-52). `files` lists 1 to 20 patterns. (the maintainer, 2026-12-17, #38)
- **FILES-02** A pattern is a file name, or one folder name, a `/` and a file name,
  and nothing else:
  - the folder name is a plain name as `subfolders` takes today (ASCII letters, digits, `_`,
    `.` and `-`, not starting with `.`), so a pattern reaches the picked folder and one level
    of named subfolders, never deeper and never out of it;
  - the file name holds ASCII letters, digits, `_`, `.`, `-` and `*`, at most 64 characters,
    at most three `*` and never two side by side, and doesn't start with `.`;
  - `*` stands for any run of characters within the name, empty included. Nothing else is a
    wildcard: no `?`, `[ ]`, `{ }`, `\`, `~`, `..`, `:` or space;
  - a pattern Windows couldn't open as written is refused on every system: a name ending in `.`,
    or a device's name (`NUL`, `com1.txt`), as WINDOWS-04 refuses them in folders.
  - two patterns naming one subfolder in different letter case (`mods/…`, `Mods/…`) are
    refused: Windows would open it twice.

  A manifest breaking this is refused when it's built (`mabel-plugin validate`), installed
  and loaded, saying which pattern and why. (the safe subset, chosen here: one level and `*`
  alone keep a pattern readable in plain words, FILES-06)
- **FILES-03** A file matches a pattern by its whole name, in any letter case of A
  to Z (no other character is folded), on Linux and Windows alike: `Game.Z64` matches `*.z64`.
  The folder part is opened as written, and judged where it leads (FILES-15), so on Linux
  `mods/*.o2r` doesn't reach a folder named `MODS`, as `subfolders` doesn't today. A pattern
  with no `/` matches files at the top of the picked folder; `mods/*.o2r` matches files at the
  top of its `mods` folder. A file whose name starts with `.` is never handed over, whatever
  the patterns say; on Windows a file's hidden attribute isn't read, so only this rule applies
  there. The limits of SETTINGS-52 count only the files that match. The larger file limit (64 GiB) is for a location none of whose patterns ends in `*` (`*`, `mods/*`, `game*`, `*.*`): a pattern that ends in a type or a name says which files it wants, as `extensions` did.
- **FILES-04** `mabel extract-assets --input-dir` hands over only the files there that
  match a pattern of any of the game's locations, with the larger limit only when none of
  those ends in `*`. A file named with `--input` is matched by its own name against the name
  part of every pattern (it's in no picked folder); one that matches none is refused, naming
  the file and saying the plugin doesn't list it, and nothing the player named is dropped
  quietly. A game whose plugin lists no files takes none: the command says the plugin lists no
  files it reads for it. The command is the player's own, on the PC, so it asks no consent
  (FILES-09); it prints the lines it reads by (FILES-06).
- **FILES-05** A manifest's folder (`~/…`) holding a control character, a Unicode
  format character (bidi, zero-width) or a line or paragraph separator is refused when it's
  built, installed and loaded, as a credit's text is (SETTINGS-53): a folder is shown to the
  player in FILES-06's lines.

### What the player sees (`packages/sdk/src/plugin-package/files.ts`, `packages/daemon/src/install/`, `packages/web/src/panels/`)

- **FILES-06** The files a plugin reads are said in Mabel's own words, one
  line per folder its manifest names (whether or not that folder is on this PC), built from
  the declaration and nothing else of the plugin's: the folder in an element of its own, then
  the files: "~/Games/ShipOfHarkinan: shipofharkinian.json, every .o2r file, every .otr file;
  in its mods folder: every .o2r file, every .otr file". A pattern `*.ext` reads "every .ext
  file", a bare `*` reads "every file", a name with no `*` is shown as written, and any other
  pattern reads "files named like <pattern>". Lines reading "every file" come first, then
  lines naming a file by its name, then the rest, so a broad grant isn't buried. Under the
  lines, one sentence says what they're for: "Read, to build maps, from these folders:".
  The plugin's own `label` for a location isn't part of them. `mabel extract-assets` prints
  the same lines before it builds.
- **FILES-07** A grant is one folder and one pattern a plugin's manifest pairs:
  `~/Games/ShipOfHarkinan` with `mods/*.o2r`. The grants the player accepted are kept per
  plugin in one place, Mabel's own config folder (never readable, SETTINGS-41 and
  WINDOWS-07), whatever version they were accepted for, until the plugin goes (FILES-22), and
  that is the only record of them:
  installing, an update's "Allow and update", "Review files" (FILES-09) and turning map
  building on (FILES-11) all write it, and the permissions kept for an install by URL no
  longer hold file lines. None yet means none accepted. A file that can't be read or doesn't
  parse stops every map build, saying "Can't read the files you allowed plugins to read:
  <reason>" with the reason from a fixed list (can't be read, damaged; the path to the log
  only), until it's fixed or removed; it is never taken as all accepted or none, and an accept
  doesn't overwrite it.
- **FILES-08** Every accept carries the grants the page showed, and Mabel
  records only those the installed manifest still pairs. If the plugin changed since the page
  drew them (an update), the accept is refused with "This plugin changed: look at
  its files again" and nothing is recorded. Accepting is a POST under `/api/plugins/`, so only
  the PC or a device it paired can do it (PAIRING-16, since 2026-12-18).
- **FILES-09** No map build reads a file the player hasn't been shown. Mabel
  refuses to start a build for a plugin while any grant of its manifest (every folder it names
  with every pattern, whether or not the folder is on this PC) isn't accepted, and says why.
  In the cog the game's build button then reads "Review files", which shows the plugin's
  FILES-06 lines with "Allow and build" and "Cancel"; Allow accepts them (FILES-08) and starts
  the build. This holds for every plugin, built-in or added by URL, so a built-in plugin asks
  on its first build in a new Mabel. The refusal is the daemon's, not only the page's: a
  `POST /api/jobs/start` for that plugin is refused the same way.
- **FILES-10** An update or a new version "asks for more" when its manifest
  pairs a folder and a pattern the installed version's manifest didn't pair, word for word, and the
  player hasn't accepted (FILES-48). Removing a pattern
  or a folder never asks. A pattern rewritten to match fewer files (`*.json` to
  `shipofharkinian.json`) asks too: Mabel doesn't compare what two patterns match, so it
  never takes a new one as covered by an old one. Then:
  - installing a plugin by URL shows its FILES-06 lines with the rest of what it may do,
    before Install; Install accepts them;
  - an update by URL lists each grant it adds, one a line in the same words ("Read every .o2r
    file in ~/Games/soh/mods to build maps"), under "Version … is available, wants:" and waits for
    "Allow and update", even with automatic updates on (as today for any added permission);
    "Allow and update" accepts the lines it listed and no other (FILES-48), and an update installing
    itself accepts nothing;
  - a Mabel update whose built-in plugin pairs a grant its installed copy didn't lists
    that grant the same way with its other new permissions (UPDATES-14); the yes to a
    Mabel update records no grant, so that plugin's next build still asks (FILES-09);
  - a version on the PC whose grants weren't all accepted (one a Mabel update installed) is
    held by FILES-09 at its next build.
- **FILES-48** An update asks only for a file line its installed version's manifest didn't pair,
  word for word (FILES-10): a line the installed version already listed is never asked again, whether
  or not it was ever allowed. So a plugin chosen in Setup, which has no yes to its files yet
  (PLUGINS-63), installs its update by itself when it adds no line, and allows nothing by it; a line
  never allowed is still asked at the next map build (FILES-09). When it does add a line, the update
  waits, and the list names the added line. The yes covers exactly the lines the card listed: the
  page sends their keys with "Allow and update" (for an update at the plugin's link and for the pin's
  "Update to <version>" alike), the daemon refuses with "changed since you looked" when a line it now
  asks for was not among them, and otherwise records those lines and no other. A request with no keys
  (an older page) counts as having listed none. So a line never allowed that the installed version
  already had stays not allowed, whatever is pressed, and the next map build asks for it (FILES-09).
  A first install's preview lists every line of the plugin and its Install accepts them all. One function
  (`FileGrants.getAsked`) gives this answer to the installer, the plugin list and Settings, for an
  update found at the plugin's link and for this Mabel's own pin (PLUGINS-102). An update found
  earlier whose asked lines have since changed (the pin kept at this Mabel) has its list rewritten
  at the next check. While the record of allowed files can't be read, the update asks as before and
  no update installs itself (FILES-07). A new game read inside an emulator is no permission of its own and waits for nothing (SETTINGS-905).
- **FILES-11** A game's permissions page lists the files its maps are built from and every folder they
  are read from (FILES-34, SETTINGS-857), whenever its plugin has files to read, so what is read can be
  looked at any time. Showing a hidden built-in plugin again, or
  pressing Build, while any of its grants isn't accepted shows everything the plugin reads with "Allow" first
  ("Review files", SETTINGS-377); "Cancel" leaves the plugin hidden, or builds nothing.

- **FILES-22** A yes belongs to the plugin it was given to. Removing a plugin added by URL
  forgets the files the player let it read, and adding a plugin by URL records exactly the
  lines its preview showed, dropping whatever its id was allowed before (a built-in plugin's, or
  an earlier plugin's under the same id), before it is swapped in, so a yes that then can't be
  saved leaves it covered by none (and one that fails to load leaves the earlier plugin asking
  again). A plugin added from another URL under the id keeps nothing of the one it
  replaced, which would run under the new one's URL and lines. So a later plugin under that id, and each of its
  updates, asks for every file line itself, and a built-in plugin that comes back when the one
  replacing it is removed asks again at its next build (FILES-09). Hiding a built-in plugin
  keeps its yes: it can be shown again (FILES-11). A record that can't be read or written
  refuses the removal before anything goes, saying why (FILES-07). (Decided here, 2026-12-19,
  from the security audit's Note 1: the yes was kept per id, so a plugin from another URL under
  a removed plugin's id could add that plugin's lines in an update that installed itself.)

### The files and folders, written out (the maintainer, 2026-12-29)

A game's permissions page and the question before a build show what is read as FILES-34 to 38 say. The
lines of FILES-06 stay for the terminal, an install's preview and a game's page.

- **FILES-34** What a plugin reads is drawn as the kinds of file, then the folders they are read from:
  "Reads .bin, .cue, .iso and .img files from:" with a bullet for each folder. Every kind, every named
  file and every folder is on the page: none is counted ("8 more"), folded behind a press or cut. The
  words are built by one rule from the manifest's patterns and fixed words, never written for a
  folder, so the same patterns always read the same: `*.ext` is ".ext files", a bare `*` is "every
  file", a name is itself, and any other pattern is "files named like <pattern>". Kinds of
  file read from exactly the same folders share one heading. What takes files of any type is never below what
  names its type: a heading of every file comes first, then one with a pattern ending in `*` (`*.*`, `level*`),
  and inside a heading they are said first too. ("do not
  hide file extensions under '8 more' here, these could be serious!")
- **FILES-35** A pattern in a subfolder is drawn as that folder's own full path
  (`mods/*.o2r` in `~/Games/X` is a bullet ending `/Games/X/mods`), and one in any subfolder (`*/*.gdi`,
  FILES-24) as "Each folder inside <path>": never a star.
- **FILES-36** Where a plugin names several folders beside each other that are read for different
  files (a disc's `map`, `chr`, `menu`), and names the same set in other places, the set is written
  out in full once for every place where any of it is on this PC (for the first place, when it is
  nowhere), and each other place is one bullet under "Reads the same folders and files as in <the first written-out
  place>, from:". So the page says all of it, and says it once.
- **FILES-37** A folder is marked "Found on this PC" or "Not found on this PC" by the PC's own look at
  that very folder, a named subfolder (`mods`) included, and is drawn dimmer when it is not found.
  A bullet that stands
  for several folders (FILES-36) says "None of these found on this PC", and only when that is so.
  Nothing is claimed where the PC has not looked: while it can't say where it looks (FILES-19), or
  inside a folder still to be agreed to (GAMEDIR-07).
- **FILES-38** The folders are drawn in full, never with `~`. The PC names its home folder once, in
  `GET /api/plugins` (`home`), to a paired screen only, and only the element that draws a folder's
  path puts it in place of the `~`. Agreements, blocks, the log, problem reports, the AI's prompt and
  the demo's recording keep `~/…`: none of them carries the home folder's name. A folder outside
  the home folder is still named by its last part (WINDOWS-08).
- **FILES-39** A folder that is on the PC and that no map is built from says so on its bullet, with no tick:
  "Found on this PC, but Mabel found nothing to read in it" when the PC looked and found none of the
  files the plugin reads there that it may read (a link of the name, or a hidden file, is not one, so the
  page does not say the files aren't there), else "Found on this PC, but not read" (the folder rule refuses
  it, or it can't be opened). The reason is "not read" too where the plugin's games differ in why. So a found folder with no switch never looks like one that is read. When one of the files is
  put in it, it is offered, with its switch. (The lead's review of the built page, 2026-12-29.)
  One exception: the folders of a hidden plugin, and of a game no map is built for, never say whether they
  hold anything to read; a folder or game switched off is still said (FILES-41). The PC looks no further into them:
  a full look at every hidden plugin's folders would be made for each list, for a question that is
  seldom opened (SETTINGS-655). Once a hidden plugin is shown, its page says the rest.
- **FILES-40** One folder with two names is one folder. A folder the player agreed to that a folder of the
  manifest leads to (a link), and that the manifest's own name offers, is listed once, by the manifest's
  name and with its switch; no folder is said to be found but not read, or not offered, while the maps
  are built from it under another name. A folder agreed to before and asked about again (GAMEDIR-46) is
  listed once in the question, as read, whether its old files are still there or gone: the PC names both
  the same and joins them.
- **FILES-41** The PC says of each folder what of the player's answers keeps it from being read, on the PC or
  not (`blocked`, with the `places` of `GET /api/plugins`): the `folder` is switched off, by any name
  it has or by the game's maps held (SETTINGS-670), or only the `game` is blocked. They are read as the
  list is made, never with the look at the disk (SETTINGS-644). A missing folder that is switched off says
  "Not found on this PC, and switched off"; where only its game is blocked, "Not found on this PC" and no
  more. A found one with no switch on its bullet (a question draws none) has no tick: "Found on this PC, and
  switched off", or, with its game blocked, "Found on this PC, but not read".
  "Folders not found on this PC are allowed too, if they appear later." is said only while some missing
  folder is not off and is not a subfolder of one that is refused (FILES-39).
  In a plugin's whole list a folder is off when it is for every game that reads it.
  What stands beside a yes is true once it is given: where that yes ends a hold (SETTINGS-671), the
  question says of each folder what will be so then. A folder switched off by its own name stays off
  and says so; one that was only held and isn't here is on when it appears, and nothing is said of it.
- **FILES-43** A file whose real place is inside a folder the player switched off is never read for maps
  through a folder around it: `~/Games/x` with `mods/*.bin` reads nothing in `~/Games/x/mods` while that is off,
  nor does a `*` that reaches it, nor a subfolder that is a link into it. It is left out of what a build
  is handed, in the app and in `extract-assets`, and of what the list says is read. The bullet of a named
  subfolder that is off carries its own switch, or, where this game has none for it, no switch and
  "Found on this PC, and switched off", never the switch of the folder around it, which is on; a folder
  read both by its own name and through the one around it is one bullet, with its own switch;
  that of "Each folder inside" adds
  "Folders inside it that are switched off are not read". A folder whose every file is in switched-off
  ones counts as off: no build is offered from it, and the game's maps are said to be paused, never that
  its files are not found. A build that ends badly after files were left out says "Files in a folder you
  switched off were not read. If the maps need them, switch it on in Permissions.", in place of
  "isn't a file of the game". A folder the player names to `extract-assets --input-dir` is theirs and isn't
  filtered (SETTINGS-76). A folder that is off only because another game's folders are all held
  (SETTINGS-670) is still read for this one until the plugins are next loaded, which switches it off by name.
- **FILES-44** The other way round, a folder with a switch of its own follows its own, whatever the folder
  around it says, as the page shows: with `~/Games/x` off and `~/Games/x/mods` on, maps are still built
  from `mods`, and only as that folder itself, never through `x`; a link in `mods` that leads back into
  the rest of `x` is not read.
- **FILES-42** A folder in a manifest holds no character that a screen draws as nothing (Unicode's
  default-ignorable ones: a filler, a joiner, a variation selector), as FILES-27 refuses them in a folder a
  `*` reaches, so no folder looks like another. Where a folder is drawn, every space in it shows, and
  none of its characters reorders the words around it.

  _(FILES-40 to 42, and every sentence true or not drawn: the security review of the built page, 2026-12-29)_

### Plugins already out there (`packages/sdk/src/plugin-package/manifest.ts`)

- **FILES-12** A location without `files` keeps working through the current
  contract (5): its declaration is what its `subfolders` and `extensions` already say, `*.z64`
  for each type at the folder's top and `<sub>/*.z64` in each named subfolder, or `*` and
  `<sub>/*` when it names no types. Everywhere Mabel reads a declaration (handing files
  over, the disc search, and the lines the player is shown once FILES-06 is built) it is read
  as if it had written those patterns, except that hidden files are left out (FILES-03; no pinned plugin reads one)
  and the cap of 20 applies only to `files` as written. A location giving `files` together
  with `subfolders` or `extensions` is refused. A plugin using `files` declares `minSdk` 0.15.0
  for the record; what refuses it on an older core is that core's strict schema (SETTINGS-65).
- **FILES-13** The first Mabel with these criteria asks once for every plugin:
  no grant is recorded yet, so each plugin's next build asks (FILES-09), and a plugin added by
  URL lists its file lines at its next update. That's the point of it: each player sees the
  lists once.
- _FILES-14 (not built: lands with contract 6) From the next contract (6), `files` is required
  of every location of a plugin with asset code, and `subfolders` and `extensions` are refused.
  A contract-5 plugin is refused by a contract-6 core, as a plugin of any other contract is
  (SETTINGS-50, SETTINGS-832): the previous contract no longer loads._

- **FILES-45** (#1182) A manifest made for sdk 0.62.0 or later (its `minSdk`) is refused when a location's `files`
  holds a pattern whose file name has no letter and no digit: `*`, `*.*`, `*_*`, `Bin64/*` and `*/*`. Nearly every
  file has a dot, so `*.*` asks for every file as `*` does, and the player can judge it no better. The words name
  the pattern and tell the author to name the kinds (`*.pak`) or the files. A pattern that names a start or an end
  (`level*`, `*.pak`, `a*b`) is still allowed: Hollow Knight names numbered files as `hollow_knight_Data/level*`.
- **FILES-46** (#1182) The same manifest is refused when a location names neither `files` nor `extensions`, which
  FILES-12 reads as `*` (and `<sub>/*`): the words tell the author to list `files`.
- **FILES-47** (#1182) A manifest for an older sdk (no `minSdk`, or one below 0.62.0) with such a pattern, or such a
  location, still loads, and its page still puts "every file" first (FILES-34).

### The folder rule still comes first (`packages/daemon/src/game-folders/game-folders.ts`, `game-folders/disc-search.ts`)

- **FILES-15** A declaration only narrows. The picked folder and every subfolder
  a pattern names (`mods` in `mods/*.o2r`) are judged by the folder rule (SETTINGS-40..43,
  WINDOWS-01..09, FILES-17..21) as `subfolders` are today, before any file in them is matched,
  and a refused folder stays refused whatever the patterns say or the player accepted. A Wine
  prefix's registry files are left out as SETTINGS-41 says even when a pattern matches them,
  and hidden files as FILES-03 says.
- **FILES-16** Mabel's own disc search (DISC-01) looks only among the files a location
  declares: its patterns ending in a disc's type (`.cue`, `.bin`, `.iso`, `.img`), a bare `*`
  taken as each of those types in its folder, and any other pattern ending in `*` with what it
  matches kept to those types.

### Windows' own folders where Windows says they are (`packages/daemon/src/game-folders/windows-rule.ts`)

- **FILES-17** On Windows the player's Documents, Desktop,
  Downloads, Pictures, Music and Videos are never readable where Windows says they are, nor
  any folder holding one: a Documents moved to `D:\Docs` by Explorer's Location tab, by
  OneDrive's folder backup (a work one too, `OneDrive - <Org>`) or by policy is refused as "your
  own files". The home folder's defaults for all six are listed whatever Windows says (Music
  and Videos are new; Documents, Desktop, Downloads and Pictures are WINDOWS-07's), and so are
  `~\OneDrive`, `%OneDrive%` and, new, `%OneDriveConsumer%` and `%OneDriveCommercial%`, so the
  list never shrinks. A plugin asking for a folder in or above one is refused as for any
  never-readable place (SETTINGS-43); so is a game folder leading to a drive whose root holds
  one (`D:\` when Downloads is `D:\Downloads`, as WINDOWS-07 already refuses a drive's root).
- **FILES-18** Mabel asks Windows through Windows' own PowerShell:
  - the program is `<SystemRoot>\System32\WindowsPowerShell\v1.0\powershell.exe` by its full
    path (never a `PATH` search, which on Windows looks in the working folder first), with
    `-NoProfile -NonInteractive -NoLogo`, no input, and a fixed command passed as
    `-EncodedCommand` (Base64 of its UTF-16LE text), holding no path or text of anyone's;
  - the command calls only .NET, never a cmdlet, so no module is loaded from `PSModulePath`
    (which includes the player's Documents): `[Environment]::GetFolderPath` for Desktop,
    MyDocuments, MyPictures, MyMusic and MyVideos, which asks the Shell itself
    (`SHGetFolderPath`, so a move, a OneDrive backup or a policy redirect is followed and
    variables are expanded); for Downloads, which `GetFolderPath` has no name for,
    `[Microsoft.Win32.Registry]` reads its value under the player's `User Shell Folders` key
    (`{374DE290-123F-4565-9164-39C4925E467B}`), expanded by
    `[Environment]::ExpandEnvironmentVariables`; and the same class reads Steam's two values
    (FILES-20);
  - it prints its answer as Base64 of UTF-8 JSON, so no console code page can garble a
    non-ASCII user name (`C:\Users\Usuário`); the daemon checks it with zod;
  - an empty value (a folder Windows doesn't have) adds nothing; a local device path to a
    drive (`\\?\D:\Docs`, `\\.\D:\Docs`) is that drive path; a share (`\\server\docs`)
    adds nothing and the log says so, since shares are never read (WINDOWS-04), except one that
    may lead back to this PC's own disks (`\\?\UNC\…`, `\\localhost\D$\…`,
    `\\127.0.0.1\…`), which fails the lookup, as any other value that isn't a drive path
    does.
- **FILES-19** The lookup runs when Mabel starts and before each map build,
  with a 30-second limit; the build waits for it and the cog's lists use the last answer. The
  limit has room for Windows PowerShell's first start after boot on a slow or busy laptop (a
  warm start answers in under half a second; a cold one on GitHub's Windows runners took 2-6 s,
  and once over 10 s, #77). A failed lookup is asked again (below), but a timeout at Mabel's
  first start leaves the cog saying "it took too long" until then, which a cold start shouldn't.
  The cost falls only on a PowerShell that hangs: the lookup holds Mabel's start (before it
  listens and its icon shows) and a map build for up to 30 seconds, then fails closed.
  Until a first answer, and whenever the last one failed, no folder is offered to any plugin
  for map builds, the disc search (FILES-16) looks nowhere and its line says the same reason, and the cog says once under Plugins "Can't tell where Windows keeps your own
  files, so no folder is offered for map builds: <reason>". The reason comes from a fixed list
  (it hasn't answered yet, PowerShell didn't start, it took too long, it was blocked by a
  policy, it ended with code N, its answer couldn't be read, it named a place that isn't a
  folder path, Mabel's own check failed); PowerShell's own
  text and every path go to the log only. Plugins still load and read live games; no plugin
  is refused for it. The next start or build tries again, and so does the cog's Plugins list
  while there's no answer, so a slow first start doesn't keep the cog from offering folders
  until Mabel restarts; the cog says nothing else about the game's folders meanwhile (no
  "No game files found"). `mabel run`, the launch wrapper, doesn't wait for it. On Linux
  and macOS no lookup runs.

### Steam wherever it is (`packages/daemon/src/game-folders/windows-rule.ts`, `game-folders/game-folders.ts`)

- **FILES-20** On Windows, Steam's installs also include the ones
  the registry names, read by FILES-18's lookup: `SteamPath` under the player's
  `Software\Valve\Steam` and `InstallPath` under `SOFTWARE\WOW6432Node\Valve\Steam`, beside
  the Program Files defaults. Each one's `config` and `userdata`, and the install folder itself
  (an exact match, not what's below it, since its `ssfn` login files sit at its top), are
  never readable, whatever it's named and on any drive. Its `steamapps\libraryfolders.vdf`
  adds libraries; one that's missing adds none, and one that's damaged or can't be read adds
  none and is logged, as for Steam's default install. A game's folder in `steamapps\common`, and any folder inside it,
  stays a game folder, also when Steam is installed straight into `D:\Games`. No value (no
  Steam) adds nothing; a share adds nothing.
- **FILES-21** On Linux and Windows a folder is a Steam install wherever it is and
  whatever it's named when it holds `config/loginusers.vdf` or `config/config.vdf`, or holds
  `steam.exe`, `steamcmd.exe` or `steam.sh` beside a `config` folder, names matched in any
  letter case. A folder the rule would read (a game folder, or a subfolder a pattern names in
  one) and every folder above it, up to the home folder or the drive's root, are checked; a
  folder elsewhere isn't offered anyway, and isn't checked. Such an install, and everything in
  it but its games (its `config` and `userdata`, and its logs, caches and app manifests, which
  name the account), are refused as "Steam's settings and logins"; its
  `steamapps/common/<game>`, and any folder inside one, stays a game folder (Doom's `~/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease`
  among them). A check that can't be made (no permission, a part that can't be read) refuses
  the folder as "can't be read", never passes it. On Linux this only adds refusals: Steam's
  own install is already found through `~/.steam`, and this catches a copy or an old install
  under `~/Games`.
- **FILES-23** A `config` folder that can't be listed counts as a Steam install's (the
  stricter verdict: only its games stay readable), so a check FILES-21 can't make there doesn't
  refuse a game in its library. Mabel's own service on Linux makes Steam's `config`
  inaccessible (`deploy/mabel.service`, `InaccessiblePaths`), and on 2026-12-19 the first
  deploy with FILES-21 refused Doom's and TimeSplitters 2's plugins ("can't be read:
  ~/.local/share/Steam/config (EACCES)"). A folder above that can't be listed still refuses.

### A disc kept in a folder of its own (#135)

A `.gdi` disc and its tracks are usually one folder per game, each with the same file names, so
no fixed `subfolders` name reaches them. **Decided here (2026-12-21, for review), the smallest
form:** one wildcard, `*` as the whole folder part, one level, and nothing else changes.

- **FILES-24** A pattern's folder part may be `*` alone (`*/*.gdi`, `*/*.bin`): it stands for
  each folder directly inside the picked one whose real name FILES-27 takes. A `*` inside a
  folder name (`d*/x`) or a second folder level stays refused, and a folder a pattern names
  stays as strict as FILES-02 makes it. Each file is handed with its folder in its name
  (`Sonic_Adventure/track03.bin`), so a plugin keeps a `.gdi` with its own tracks. Such a
  pattern takes no file at the top of the picked folder.
- **FILES-25** The folder rule and the limits hold for each folder `*` reaches, as for a named
  subfolder: a link to a folder is never followed; each folder is judged by the folder rule
  (FILES-15) and one it refuses is left out, not a reason to refuse the others; the file limits
  of SETTINGS-52 count all the files together, and more than 256 folders
  (MAX_ANY_SUBFOLDERS: each is judged on the daemon's event loop) is a limit too. A subfolder
  a pattern names that is a link gets only the patterns naming it, never a `*` one. A `*`
  folder is recorded as checked at the real path the folder rule judged, and one that no longer
  leads there when listed is left out. The folder each file was listed from is checked again when it is opened, as now.
- **FILES-26** In FILES-06's lines it reads "in each folder inside it: every
  .gdi file, every .bin file" (on the pages, FILES-35's words). The grant is the folder and the pattern word for word (FILES-07,
  10), so a plugin gaining `*/*.gdi` asks like any new pattern.

### A disc folder named the way a disc is named (#551)

A disc's folder is usually named for the release ("Sonic Adventure (USA)"), which FILES-24's
first form left out. The pattern's text is unchanged; the folders it reaches are more.

- **FILES-27** The real folder names `*` reaches: letters and digits of any alphabet, combining
  marks, and spaces, `_`, `.`, `-`, `(`, `)`, `[`, `]`, `'`, `,`, `&`, `!` and `+`; starting with
  a letter, a digit, `_`, `(` or `[` (so never `.`, `..` or `-x`); at most 128 characters; no
  space or `.` at the end; no control, format (bidi, zero-width) or separator character other
  than the space, and no default-ignorable one (U+3164, a variation selector: invisible in a
  name); and not a name Windows opens as a device (`nul`, `con`, `com1`, also with an
  extension or a space before it). Any other character (`/`, `\`, `:`, `*`, `?`, `"`, `<`, `>`,
  `|`, `~`, `#`) leaves the folder out, not a reason to refuse the others. The reach is the
  real folder's name only: what a manifest may write stays FILES-02's.
- **FILES-28** What FILES-25 refuses is refused for these names too: a link is never followed,
  the folder rule judges each folder, and the folder and file limits count them. Every folder
  FILES-27 reaches counts toward the 256 of FILES-25, whether or not it holds a declared file: a
  location with more than 256 such folders is refused whole, where before only plain names
  counted (a release-named folder per game rarely comes near it). By FILES-27 a
  name cannot lead outside the picked folder, and each file is still checked where it is opened.
- **FILES-29** A yes given before FILES-27 doesn't cover a `*` folder part: the pattern's text
  is the same but it reaches more folders, so a `*/` grant carries a mark
  (`folderNames: "wide"`) and one accepted without it is asked again, in FILES-06's words
  _(the maintainer's pick, 2026-12-25, #551; decided here, for review)_. Other grants are
  unchanged. A page opened before the deploy still sends the unmarked form, which the daemon
  refuses as changed: the sentence it shows says to reload the page.
- **FILES-30** An update already held when FILES-29 came in stores a `*` folder line under the
  unmarked key. Such a line is still asked, as the marked line, and the update neither installs
  by itself nor is counted allowed; only a line the player has allowed (or the manifest no longer
  wants) leaves it, and the yes to the marked line installs it.
- **FILES-31** For Ship of Harkinian's own folder (`~/.local/share/soh`, SETTINGS-142) the
  lines of FILES-06 show it with the files named in it ("~/.local/share/soh:
  every .o2r file, every .otr file, shipofharkinian.json; in its mods folder: every .o2r
  file"), and an update that adds it lists its grants under "wants" and waits for "Allow and
  update" (FILES-10), as any new folder does. _(#341)_

### A first build that finds no game file says what it looked for (#707)

- **FILES-32** A game that can build maps, with no folder offered to build from, says on its own
  page in Settings → Games (SETTINGS-596): "We couldn't find <the files>. Looked in <the folders>; put it in one of
  these." The files and folders are the manifest's own declarations for that game, as the lines
  of FILES-06 give them (`~/…` names, never a path found on this PC), each folder in an element
  of its own (not the one of the card's FILES-06 list, which is drawn once per folder); the file names and folders come from the plugin's data, never a game id in shared
  code. It is not said while the PC can't tell where it may look (FILES-19) or while a running
  game's folder is offered (GAMEDIR-07). The command line for building on the PC follows it.
- **FILES-33** The game's page says, when there is no folder to build from, that the game can build maps (the daemon sends `lookedFor` for it) and where it looked, so that "Build" then "Allow" never ends on a screen with no button and no words. A game that can't build maps says "Mabel builds no maps for this game", not that no files were found (SETTINGS-596).

## Tests

- **FILES-01..03, 05, the schema:** table rows for each pattern form that passes (`*.z64`,
  `shipofharkinian.json`, `mods/*.o2r`, `*`) and each refused (`a/b/c`, `../x`, `.hidden`,
  `*.cfg?`, `[ab].bin`, `**`, `***`, `a b`, `x.`, `nul.txt`, 65 characters, four `*`, 21
  patterns, none, `files` beside `extensions`, beside `subfolders`); a folder with a newline, a
  bidi control or a zero-width space.
- **FILES-01, 03, `folderInputs`:** a temporary folder holding `game.Z64`, `retroarch.cfg`,
  `.hidden.z64`, a link `l.z64`, and `mods/a.o2r`, `mods/deep/b.o2r`, `other/c.o2r`; with
  `['*.z64', 'mods/*.o2r']` exactly `[game.Z64, mods/a.o2r]` is handed, and with `['*']`
  exactly `[game.Z64, retroarch.cfg]`. Proved by removing the match and watching it fail. A
  name with the Kelvin sign doesn't match a `k`.
- **FILES-03, limits:** a folder of 4,097 files of which 4,096 match isn't over the limit; a 5
  GiB sparse file passes `*.iso` and fails `*`.
- **FILES-04:** `extract-cli.test.ts`: `--input retroarch.cfg` is refused naming it; `--input
  /x/hd.o2r` passes `mods/*.o2r`; `--input-dir` hands only matching files; a game listing no
  files takes none. FILES-06: the printed lines come first.
- **FILES-06:** a table of manifests to lines, each pattern kind, a subfolder, a folder outside
  the home, the order (every file, then names, then the rest).
- **FILES-07..11:** the daemon: a job for a plugin with an unaccepted grant is refused, then
  starts after an accept; an accept carrying grants the manifest no longer pairs is refused and
  records nothing; install, update and Review all write the one store, so none asks twice; an
  update adding a pattern is held with only that line in `wants`; a removed pattern isn't;
  `*.json` to `shipofharkinian.json` asks; a damaged grants file stops builds with the fixed message, no path, and
  isn't overwritten by an accept. The web (RTL): "Review files" shows the lines, Allow posts
  the shown grants and builds, Cancel posts nothing; the switch and Show ask first.
  `yarn ui:demo`: the card's lines, and the Review step on a demo plugin with an unaccepted
  grant (an offline check).
- **FILES-22:** `installer.test.ts`: install, remove, the record holds nothing for the id; a
  second install under that id from another manifest, its update adding the first one's line,
  is held with that line in `wants`; an id allowed a line before an install by URL gets the
  same, also when its own yes fails to save; a damaged or unwritable record refuses the
  removal and the plugin stays; a built-in plugin back after the removal asks again; hiding
  keeps the yes.
- **FILES-23:** `steam-installs.test.ts`: Steam's install with an unlistable `config`
  (mode 0) leaves Doom's rerelease folder a game folder and refuses the install's top as
  Steam's; the FILES-21 case of an unlistable folder above still refuses.
- **FILES-27..29:** `files.test.ts` (`isReachableFolderName`, a row per kind of name),
  `input-folders.test.ts` ("Sonic Adventure (USA)/disc.gdi" and its tracks handed; `.hidden`, a
  link, a newline, a bidi control, `nul`, a long name not) and `file-grants.test.ts` (the mark;
  an old yes asks again); **FILES-30:** `installer.test.ts` (a held update with the unmarked
  key stays held and its yes installs it).
- **FILES-24..26:** `input-folders.test.ts` (a disc folder per game: only the named types,
  with the folder in each name; no top-level file, link, hidden, odd-named or deeper folder;
  a refused folder left out; the file limit across folders; the checked folders) and the
  `*`-folder rows of `files.test.ts` and `file-grants.test.ts`.
- **FILES-12..13:** a contract-5 manifest's derived patterns, with and without `extensions`;
  a plugin installed by URL under the folder-only wording lists its file lines at its next
  update.
- **FILES-45..47:** `manifest.test.ts` ("no every file"): `*`, `*.*`, `*_*`, `Bin64/*` and the any-folder form refused naming the
  pattern; `level*`, `*.pak` and a plain name allowed; a location with neither `files` nor `extensions` refused;
  the same manifests with no `minSdk` or one below 0.62.0 still load.
- **FILES-15..16:** a pattern matching `user.reg` in a prefix root hands nothing; a refused
  folder with an accepted grant stays refused; a subfolder a pattern names that leads to
  `~/.ssh` refuses the plugin; the disc search takes `*.cue` from a declaration and finds
  nothing in a folder declared `*.z64`, and on Windows searches nowhere in the "Can't tell"
  state.
- **FILES-17..19:** the lookup takes its runner as a parameter: the program path, the fixed
  arguments (snapshot, no cmdlet in the decoded command) and the limit; a non-ASCII path
  round-trips; one row per failure (spawn error, timeout, blocked by policy, exit 1, bad
  Base64, bad JSON, schema mismatch, a value that isn't a drive path), each giving the "Can't
  tell" state with its fixed reason, no path on screen, plugins still loaded; a later good
  answer offers folders again; a share adds nothing and logs; `posixHost` never calls it. The
  limit, on an injected runner: a PowerShell answering in 12 s or 29.999 s is heard, one past
  30 s gives "it took too long". On faked `WindowsFs`: `Documents: D:\Docs` refuses `D:\Docs`
  and a game folder linked to `D:\Data` holding it; the defaults stay listed when Windows
  names others. CI's Windows images run the real lookup and parse its answer, with two minutes'
  room: that test is about Windows' answer, not the limit.
- **FILES-20..21:** `SteamPath: d:/games/valve` refuses `D:\Games\Valve`, its `config` and
  `userdata`, keeps `D:\Games\Valve\steamapps\common\X`; Steam straight in `D:\Games` keeps
  `D:\Games\steamapps\common\X`; a damaged vdf adds nothing and logs; a faked fs with
  `D:\Old\Steam.exe` and `D:\Old\Config\` refuses `D:\Old` and keeps its
  `steamapps\common\G\sub`; on Linux `~/Games/OldSteam` holding `config/loginusers.vdf` is
  refused and `~/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease` stays a game
  folder; a check that fails refuses. Each row proved by removing its check.

## Security design (`.claude/rules/security-design.md`)

Nothing new leaves the PC. What moves, who controls it, and where it goes:

| What | Controlled by | Goes to, through |
|---|---|---|
| A location's folders and `files` patterns | the plugin (hostile) | the player's screen (Settings → Plugins on any device that can open it; only the PC and paired devices can accept, PAIRING-16), the folder in its own element and the patterns inside Mabel's own words (FILES-06); the log. Patterns are restricted (FILES-02) and folders carry no control, format or separator character (FILES-05), but a folder's text is still the plugin's choice within the home's game folders |
| The names and contents of the files that match | the player's disk, and any app writing there (an emulator keeping its settings in a game folder) | the plugin's asset code, so whatever it builds: `/local-assets` to every device that can open Mabel, pin text to the AI provider, a few bits of its choosing in a crash report (#27) |
| Files that don't match, hidden files, links, a prefix's registry files | the player's disk | nobody: never handed to asset code |
| The grants the player accepted | the player, through a POST under `/api/plugins/` carrying the grants shown (FILES-08) | Mabel's config folder; each plugin's accepted-or-not state to every device that can open Settings (the card, FILES-11); never in a report or a link |
| The lookup's command | the core (fixed text, `-EncodedCommand`, .NET calls only) | Windows' PowerShell by its full path, no input |
| Known-folder paths, `SteamPath`, `InstallPath` | Windows and Steam; any program running as the player can change the player's registry | more never-readable places only, the defaults kept; full paths to the log only, screens name them as WINDOWS-08 says, failure reasons from a fixed list (FILES-19) |
| A registry-found Steam's `libraryfolders.vdf` | Steam, the player | more game folders, bounded to `steamapps/common/<game>`: a forged `SteamPath` gains no more than that |
| Steam's marker files (FILES-21) | the player's disk | more refusals only |

- **Anything a plugin controls is hostile.** A plugin chooses folders and patterns, and so which
  files it gets; that is the decision's trade: it may ask for `*` in a folder holding a portable
  emulator's `retroarch.cfg`, and the player sees "every file" in that folder, listed first,
  before any build reads it (FILES-06, 09). It can't choose the words around its patterns,
  can't reach beyond one named subfolder, can't name a path, can't put line breaks or bidi
  controls in a folder, and can't make a refused folder readable (FILES-15).
- **What was shown is what's accepted.** An accept names the grants the page drew; a plugin that
  changed in between is refused, not accepted on the old screen's say (FILES-08).
- **The one asked may be the attacker.** Any device that can open Settings can accept today;
  pairing (#17) closes that by gating every POST under `/api/plugins/` and `/api/jobs/start`.
  Until then the network that can accept is the one the player let in (NETWORK-03).
- **The receiver may be the plugin's author:** no report, link or export gains a field here.
- **A program running as the player** can edit the registry and move folders; it already has
  the player's files, so it isn't defended against, and the defaults stay listed.
- **A managed laptop** may block PowerShell (Constrained Language Mode, AppLocker, Defender's
  rules on `-EncodedCommand`): the lookup fails closed (no folder offered, FILES-19), so maps
  don't build there; the reason says it was blocked.
- **Residual risks** (to go into `docs/plugin-architecture.md` with the build): a plugin
  declaring broad patterns gets what they match, visibly; an emulator's memory holds the same
  tokens a settings file does, and a plugin reading a live game's memory isn't bounded by this;
  a hard link the player makes (SETTINGS-52); a Windows file hidden by its attribute rather
  than its name is handed over when a pattern matches it; Linux's moved folders (XDG's
  `user-dirs.dirs`) aren't on the never-readable list (follow-up below).

**The home folder's path (FILES-38).** One field goes out, `home`: the PC's own word, no plugin's and
no player's text. It often holds the player's name. It goes to paired screens and the PC's own page
only, over the answer that already lists the folders, and is drawn as text. It isn't in any POST the
page sends, so an agreement can't carry it, and the demo's recorder drops it.

## Decided here (2026-12-18, writing the spec, for review)

Where the decision left a choice open, the simplest was taken:

- **The pattern subset** is a name with `*`, at one folder level, because that is today's reach
  (the folder and named subfolders) and reads in plain words. A pattern can't say more than a
  player can read.
- **"Activate" for a built-in plugin is its first map build.** Built-in plugins are on from the
  start with no install step, and asset code reads files only in a build, so the build is the
  moment no plugin can skip (FILES-09). Turning map building on and showing a hidden plugin ask
  too (FILES-11).
- **"More" is word for word.** Comparing what two patterns match would need a glob containment
  check; asking again on a rewrite costs one tap and can't let a wider pattern through.
- **One store for accepted file lines** (FILES-07), so an install, an update and a build never
  disagree on what was accepted (the correctness review).
- **PowerShell over the registry alone** for the known folders: `GetFolderPath` asks the Shell,
  which follows a move, a OneDrive backup and a policy redirect and expands variables; the
  `User Shell Folders` values are the Shell's own storage, and Microsoft documents them as kept
  for compatibility, not to be read. Only Downloads, which `GetFolderPath` can't name, comes
  from there. `reg.exe` prints in the console's code page, so it was not used. koffi, which
  the Windows daemon already loads for memory reads (WINMEM), could call
  `SHGetKnownFolderPath` in process with no child process and no "blocked by policy" case; it
  wasn't picked because this spec was asked to stay off a native add-on, and is the simpler
  route if that changes.
- **Steam recognised by its files on Linux too** (FILES-21): a general rule, and it only adds
  refusals.
- **Only a folder the rule would read is checked for Steam's files** (FILES-21, building slice
  4): the check lists every folder above it, and a folder elsewhere (an SD card a link leads to)
  is never read, so checking it only cost a listing of each folder above, on every judgement and
  every disc search. A refusal there would change "not offered" to "refused" and nothing read.

## Not in this spec

- **The plugin repos' declarations.** Each plugin with asset code should move to `files` once a
  Mabel with sdk 0.15.0 has shipped to the players, one release after it: an older
  Mabel judging a core update that carries a plugin using `files` can't read its manifest
  (its schema is strict) and shows only "can't read its manifest" (UPDATES-14), not the file
  lines. Each should then use the narrowest patterns that build its maps: mabelguide-idtech1
  (Doom's rerelease folder, every file today), mabelguide-timesplitters2 (`Bin64`, every file today),
  mabelguide-shipofharkinian (`*.json` today; `shipofharkinian.json` and `2ship2harkinian.json`
  would do), and the N64, PS1 and GameCube plugins (their `extensions` already say it). Not
  changed here; follow-ups for each repo.
- **Linux's moved folders** (XDG's `user-dirs.dirs`): #38's design comment's D4, not decided.
- **The pairing gate itself** is `pairing.md`'s (PAIRING-17 and the gated routes).
