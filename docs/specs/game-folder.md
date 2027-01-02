# The running game's own folder, offered for map building (#310, epic #308)

A map build reads only from the folders a plugin's manifest names, so a game unpacked anywhere
else isn't found: Ship of Harkinian's manifest names `~/Games/ShipOfHarkinan` for `oot.o2r`. The
PC already sees which program is running (the first-time prompt names its file). This offers the
folder that program lives in, or the data folder the program's own environment points at, as one
more place to build from, once the player has been shown it and said yes.

**Decided here (2026-12-23, for review, #310):** the folder rule (`docs/plugin-architecture.md`,
"Asset code reads the player's files") widens on purpose: besides the manifest's game folders, a
running game's own folder may be offered, by a rule of its own (GAMEDIR-03..06) that judges the
real path and refuses everything the folder rule refuses, plus the places below. One function
judges it (`judgeRunningFolder`) for the list, the build and the answer, and what is read is the
real folder it returns. Written first; the security lens read this spec before anything was built
(`.claude/rules/security-design.md`), and its findings are folded in below.

Builds on `plugin-files.md` (FILES-01..16: what is read in a folder, and that the player is shown
it, FILES-09) and `settings.md` (SETTINGS-40..43: the folder rule). Build on launch (#309, MAP-80..)
takes "the first offered, unblocked folder": an agreed folder is offered through the same list
(GAMEDIR-08), so it needs no change there.

## Criteria

### Where a candidate comes from

- **GAMEDIR-01** A folder is proposed from four sources and no other, the fourth being a PC game's
  checked file on Windows (GAMEDIR-40): the folder holding the
  program file the PC's own process table gives for the running game's process; for a program run
  from an AppImage, the folder holding the AppImage file the process's own environment names
  (`APPIMAGE`), used only when the program's own file lies inside the `APPDIR` that environment
  names (a launcher's children inherit `APPIMAGE`; their own file is elsewhere, so their own
  folder is the candidate; an `APPDIR` that is empty, `/` or not a plain absolute path holds no
  program); and the folder the
  process's own environment holds under the variable name the plugin's manifest declares for the
  game (`dataFolderEnv`, GAMEDIR-14). Every candidate found is kept, in that order, and the first
  that passes the rule (GAMEDIR-03..06) and holds files the plugin declares is offered: a program
  in `/usr/bin` with its data named by the variable is offered the data folder. Under Proton or
  Wine the program the process table gives is Wine's loader, so the folder found is Wine's, never
  the game's: such a game is offered only through its data variable, or not at all. Never its
  arguments, its working directory, a parent of any of them, a path in a request, or a path any
  plugin wrote. The only text a plugin supplies is that variable's name, one of
  `[A-Z][A-Z0-9_]{0,63}`. A value is a candidate only as an absolute path of at most
  4096 characters with no control character; `~` and `$` are never expanded and a relative value
  is never resolved against the daemon's own folder.
- **GAMEDIR-02** The process looked at is the one the PC matched to the plugin's game (a launch
  wrapper's, or the daemon's own scan), and its facts are read at that moment from the system
  (`/proc/<pid>/exe` and `environ` on Linux); nothing is cached between runs. A fact that can't be
  read, or a program file replaced while it ran (`… (deleted)`), proposes nothing and says why in
  the log (GAMEDIR-12), never a guess. What an earlier run found is forgotten when the game stops
  and when a new run proposes nothing (GAMEDIR-18). The log names what couldn't be told and never an
  environment value, so a plugin naming a variable that holds a secret gets it nowhere, not even
  in the refusal of a folder it names (GAMEDIR-19).

### What may be proposed

- **GAMEDIR-03** The candidate is resolved first (links and `..` followed, WINDOWS-03) and judged
  as written and where it leads; a link that leads into a refused place is refused whichever end
  is judged. What is proposed, remembered and read is the real path.
- **GAMEDIR-04** Refused whatever else is true, each with its reason in the player's words: the
  home folder, and any folder holding it; a filesystem root or a drive's root; the player's
  Documents, Downloads, Desktop, Pictures, Music, Videos, Public and Templates folders and
  everything inside them (on Windows where Windows says they are, FILES-18; on Linux by their
  English names and by the names `~/.config/user-dirs.dirs` gives them, in any letter case);
  every never-readable place and any folder holding one (SETTINGS-41); Mabel's own config
  folder wherever it is kept, and any folder holding it; a Steam install wherever it is
  (FILES-21); a hidden folder in the home folder (`~/.config`, `~/.local/share`; on Windows too),
  but for a game in Steam's own `steamapps/common/<game>`; a Wine prefix's user and Steam folders;
  a folder that isn't a folder. The names `user-dirs.dirs` gives may be nested
  (`$HOME/Media/Filme`) or absolute, and a personal folder that is itself a link is refused where
  it leads as well as where it is. Mabel's own folder is part of the same judgement
  (`judgeRunningFolder`), so an agreed folder is judged against it at each listing too.
- **GAMEDIR-05** Linux proposes only inside the home folder, `/opt/<name>`, or a mounted volume
  (`/mnt/<volume>/…`, `/media/<user>/<volume>/…`, `/run/media/<user>/<volume>/…`) and below the
  volume's own top, where `/media/<user>` and `/run/media/<user>` must be the player's own:
  `/usr/bin`, `/tmp`, `/var`, `/etc`, `/`, `/home`, `/mnt`, a volume's top, another account's
  volume, a hidden folder on a volume, and a copy of a home or system folder on one
  (`/mnt/disk/home/…`, `/mnt/c/Users/…`, and a disk's `bin`, `lib`, `boot`, `Program Files`,
  `ProgramData` and the like) are all refused, so a program installed by the system
  never offers the system's folders and a mounted disk is never offered whole. Windows refuses a drive's root, the Windows folder and
  everything in it, `Program Files` and `Program Files (x86)` and `ProgramData` themselves, and
  `Users` itself (the folder rule's names, FILES-17..21, still apply on top).
- **GAMEDIR-06** A folder is proposed only when every pattern the plugin declares for the
  location names a file type or a file name (not `*`), and it holds at least one such file
  (FILES-01..03): a plugin declaring every file is never given a folder a program happens to run
  from. The check lists names, opens no file, and its answer is a yes or no that nothing else is
  told. What a build then reads there is what the plugin declares, nothing
  more (FILES-04, 09). Every subfolder a pattern names, and every folder a `*` reaches, must lead
  inside the real folder and is judged exactly as the folder itself is (a Steam install beside
  the game, a Wine prefix's users, a never-read place), or the folder isn't offered (a named one)
  or the subfolder is left out (a `*` one): `Steam/ssfn*1` never reaches Steam's login files. This
  is judged before the folder is offered, so a link out is listed by nothing.

### Shown, then agreed, then remembered

- **GAMEDIR-07** Nothing in the folder is read, listed to the player or counted before the player
  agrees; "No game files found in the usual places" isn't said above the offer. The game's permissions page says, under "Folder found" (SETTINGS-594), "Found a folder for <game>: <folder>. Build maps
  from it?" and "Mabel remembers this folder for <game>." (on a device that may change plugins, PAIRING-16) with the one line of the files the game's maps are built from under that folder, and no other game's or folder's (SETTINGS-620), and the buttons "Use this
  folder" and "Not this one". The PC names the folder as `shown` names every path (`~/…` inside the
  home folder, else only its last part, WINDOWS-08), and the page draws the `~` in full (FILES-38); the full path goes to the log only.
- **GAMEDIR-08** The answer is one POST, `/api/plugins/game-folder`, from the PC's page or a paired
  device (`who: 'paired'`, PAIRING-16; own page and allowed host, like every changing route),
  naming the game, the offer's opaque id the listing carried, and yes or no. The listing carries
  only the id and the folder as `shown` names it, so no path reaches a device. The PC looks again
  at answer time and accepts only when the offer it makes now has that id, which is bound to the
  real folder (a link moved since the offer was shown gives another id), otherwise it refuses
  with nothing recorded ("that folder is no longer the one offered"). A route never takes a
  folder: a body can only answer what the PC itself found, and a path or a made-up name in a build
  request is "not offered". An agreed folder is known outside the PC by a name made of a hash of
  its real path (never `~/…`), which the cog, the blocks and a build use. Agreed, the folder is remembered in `game-folders.json` in the config folder, per
  game (the real path, in the config folder's private file), and offered whether or not the game
  runs, like a manifest folder: the cog lists it, "Build
  maps" and a build on launch (#309) read it, after the same refusals (blocked, files not yet
  allowed, FILES-09). "Not this one" is remembered too, for that folder and game, so it isn't
  asked again.
- **GAMEDIR-09** Everything GAMEDIR-03..06 checks is checked again at each listing and each
  build, not only when it was proposed: an agreed folder since moved, emptied, turned into a link
  that leads somewhere refused, or whose subfolder now leads out, isn't offered, and the cog says
  why. A record that can't be read is said in the cog, and a folder the program itself was found
  in (its own, or an AppImage's) that the rule refused is logged in full and said there with its
  reason, beside the folder offered when a later candidate is offered, and otherwise only when
  the game has no folder to build from (a game whose own folders work isn't told its program sits
  in `/usr/bin`). A folder the data variable named is said in fixed words only (GAMEDIR-19). At
  most four folders are remembered per game; a fifth agreement replaces the oldest.
- **GAMEDIR-10** An agreed folder is offered in one list with the manifest's: folders holding
  files the plugin declares come first (manifest folders, then agreed ones), and a manifest
  folder holding none is left out while an agreed one holds some. So `~/Games/ShipOfHarkinan` existing but
  empty never hides the folder the game really runs from, and the first offered folder (#309) is
  one that has the files. A found folder the manifest already offers is not asked about, and an
  agreed one the manifest offers too is listed once.
- **GAMEDIR-11** A remembered-folders file that can't be read or is damaged offers nothing from
  it, says so in the cog, and is never read as "agreed" or overwritten by an agreement
  (fail-loud.md); an agreement that can't be saved is refused, not held in memory, and so is one
  the record's own schema would call damaged on the next read (a plugin or game id so long the
  key passes 201 characters): the player is told, and the record, and the removal of any plugin,
  go on working.

### The system

- **GAMEDIR-12** A program's path and environment come only from `Os.processes` (`exePath`,
  `environment`), so the daemon names no OS; a pid the daemon was told (a wrapper's) is taken as
  told (residual below). A system that won't say (Windows, which refuses both
  to anything but a known emulator, WINMEM-02, OSPROC-05) proposes nothing from that view, and
  the log says "[folders] <game id>: can't tell where the program's file is: <the OS's own
  reason>" (or "… can't tell the program's environment: …"). A PC game found running on Windows
  is offered by GAMEDIR-40 instead, from the path the daemon itself checked (WINGAME-05), never by
  making `exePath` answer. The Windows folder rule is held by tests on Windows-form paths.
- **GAMEDIR-13** What each field of the design is, who controls it and who gets it is the table
  below, and none of it leaves the PC.
- **GAMEDIR-14** The only text a plugin supplies, the variable name, may not be one of the
  process's own places or a secret: `HOME`, `USER`, `PATH`, `PWD`, `XDG_*`, `TMP*` and `TEMP*`,
  `LD_*`, the Windows profile variables, `APPDIR`, `APPIMAGE`, and any name holding `TOKEN`,
  `KEY`, `SECRET`, `PASS`, `CRED`, `AUTH`, `COOKIE`, `SESSION`, `PRIVATE`, `SSH`, `GPG`, `LOGIN`,
  `ACCOUNT` or `TICKET`; `HOMEPATH`, `HOMEDRIVE`, `ALLUSERSPROFILE` and `GNUPGHOME` are refused too. The manifest schema refuses such a manifest (`dataFolderEnvProblem`, in
  the sdk), and the PC never looks one up.
- **GAMEDIR-15** An agreement is for a plugin and its game, not for the game's id alone: another
  plugin claiming the game is given nothing agreed to before. It is forgotten with the plugin's
  file grants (a removal, or another plugin added under the id, FILES-22), and the folders agreed
  to are named in the file review beside the manifest's own (FILES-06).
- **GAMEDIR-16** `GET /api/plugins` answers any device that can connect, so a device that isn't
  paired is told no found folder and no refused candidate, and an agreed folder only by its last
  part.
- **GAMEDIR-17** A plugin that loads after the game started, or is installed while it runs, is
  asked about the program too: the desk asks again whenever the plugins or blocks change.
- **GAMEDIR-18** A found folder lasts one run: the game stopping forgets it, and a run that
  proposes nothing replaces it with nothing.
- **GAMEDIR-19** A folder that came from the data variable is never named in its refusal, in the
  journal or on a screen: the plugin chose the variable, so its value may be any text the process
  holds, and neither it nor its last part is said. The cog and the journal say "the folder its
  data variable names" and a fixed reason, whatever refused it. This is the refusal of a
  candidate at the offer; the later refusal of an agreement is GAMEDIR-20.
- **GAMEDIR-20** A folder the player agreed to is named in the cog when it is later not offered
  ("~/Apps/data holds none of the files…"), even if it first came from the data variable: the
  player saw and approved that name in the offer, so it is not a value the plugin hid from them.
  A device that isn't paired is told only the folder's last part, as for any folder.
- **GAMEDIR-21** A data-variable folder that exists but has a named subfolder that leads out is
  refused in GAMEDIR-19's fixed words, and neither the folder, the subfolder nor the plugin's
  text is said in the cog or the journal. (The text of a refused program folder's subfolder is
  the plugin's own manifest pattern, which the cog already shows.)
- **GAMEDIR-22** The offer is stricter than the build about a subfolder: a folder is not asked
  about when any location's named subfolder is bad, even a location that holds no files there
  (GAMEDIR-06), while an agreed folder's build skips only the location with the bad subfolder
  and reads the others.
- **GAMEDIR-30** The name an agreed folder is known by outside the PC is a hash salted with a
  secret the daemon makes at each start, so a device that sees the name can't confirm a guessed
  path by hashing it. A name from an earlier run is "not offered"; the cog's next listing carries
  the new one.
- **GAMEDIR-44** A folder the player blocked stays blocked after the daemon restarts, though its
  name in the cog changes at each start (GAMEDIR-30): a block of an agreed folder is saved under
  its real folder, which no screen or answer says, and a block an older build saved under the
  unsalted name still holds, and is cleared by switching the folder on.
- **GAMEDIR-31** The cog doesn't say where a game runs from: a found folder may have come from
  the data variable, not the program's place. It says "Found a folder for <game>: <folder>".

### What a yes covers (#913)

- **GAMEDIR-45** A yes to a folder covers the files that were shown with it, and no others: the
  record keeps, for that plugin's game and that folder, the patterns the offer listed (the game's
  declared files then). A build, the cog's listing and the file review read and say only those from
  the folder. A file the plugin declares later, by an update, is not read from it until the player
  says yes again (GAMEDIR-46).
- **GAMEDIR-46** When a game's declared files grow beyond those an agreement recorded, the folder
  is offered again while the game is found running from it, with every file the plugin now reads
  there; the old files keep being read meanwhile. A yes records all of them; a no leaves the old
  files as they were and is not asked again until the game declares files beyond those the no was
  answered for (GAMEDIR-52). An agreement made before the files were recorded has none recorded: it
  reads nothing and is offered again, as it can't say what was shown (GAMEDIR-49).
- **GAMEDIR-47** An agreement is for one game: another game of the same plugin that declares the
  same folder, or the same files, reads nothing from a folder it was not agreed for, and its yes
  records its own files.
- **GAMEDIR-48** An answer is for the files the offer listed: the offer's id holds them, so a yes
  sent for an offer made before the plugin was updated to declare other files is not the offer
  (`that folder is no longer the one offered`) and records nothing.
- **GAMEDIR-49** An agreement with no files recorded (made by an older build) is not said to hold
  none of the game's files, which it may. The cog says `<the product> needs your yes again for
  <folder>: start the game, then answer on its permissions page`, and the game's page the same
  while the game isn't running; it says nothing of the kind while the offer is up.
- **GAMEDIR-50** The renewed offer (GAMEDIR-46) is easy to find: the game's page links to its
  permissions page whenever a folder is found, the Maps headline's line says a folder waits for the
  player's answer, and the build question asks about the found folder, in place of building from the
  files already agreed, when the found folder is the one agreed.
- **GAMEDIR-51** A file the plugin declares is covered by an agreement when a pattern recorded
  matches it, whatever the case of the file's name (`*.bin` recorded covers `A.BIN`; `*` never
  reaches into a subfolder; the folder part is compared exactly, as on Linux `Mods/` and `mods/` are
  two folders), so an update that asks for less keeps the folder with no new yes.
- **GAMEDIR-52** A no records the files it was answered for: the folder is offered again when the
  game declares a file beyond them, and not before. A no recorded without files (an older build's)
  is not asked again.
- **GAMEDIR-53** An agreed folder that holds none of the files its yes was for, but some that an update
  added, is not said to hold none of the game's files: it says it needs the yes again, in the words of
  GAMEDIR-49 and SETTINGS-712, and nothing while the offer is up. One that holds none of the declared files
  says so.
- **GAMEDIR-54** The plugin's page names the variable the PC looks up in the running game to find the
  folder of its files (`dataFolderEnv`), for each game whose maps it builds: "Read one setting (environment
  variable) of Ocarina of Time while it runs, SHIP_HOME, to find the folder its files are in". It is no permission of
  the plugin's code, which never sees the value: an update that names one asks nothing for it.
  _(GAMEDIR-53, 54: the security review of the built page, 2026-12-29)_
- **SETTINGS-712** The words of GAMEDIR-49 (`needs your yes again … start the game, then answer`)
  are said only while the answer can still be given by starting the game (#953, from the review of
  #945). After a no to the renewed offer, the agreement with no files recorded says instead
  `<the product> reads nothing from <folder>: you said no; Remove permissions on the game's page
  asks again`, and it is left out, with the offer, while the offer is up. A folder the manifest
  itself offers for the game says nothing of the kind: the manifest's copy of it is the one listed.
- **SETTINGS-713** A game's maps are not built by themselves at its launch (MAP-80) while the folder
  it is found running from is one already agreed to and its offer is up again (GAMEDIR-46, 49): the
  build would start from the old files, the maps would then exist, and the question about the
  renewed offer (GAMEDIR-50) would be gone before it was answered. The build starts as before once
  the player has answered it (a yes or a no), and for a game found running from a folder not yet
  agreed.

### A PC game running on Windows (#720, with `windows-games.md`)

- **GAMEDIR-40** A PC game the daemon identified on Windows (WINGAME-05) offers the folder
  holding the file whose path the daemon itself checked, as a fourth source, `run`: after the
  player's Allow to read that run (WINGAME-10), and never before. Before the Allow nothing about
  the folder is looked at, listed or logged, and nothing is taken from the process (`exePath` and
  `environment` stay refused, GAMEDIR-12), a plugin, a request or the program's arguments. The
  path counts only as a plain absolute path (GAMEDIR-01).
- **GAMEDIR-41** The Allow to read a game is not an agreement to build from its folder: the folder
  is judged by GAMEDIR-03..06 and asked about with its own question, answered by its own yes
  (GAMEDIR-07, 08), remembered and judged again at each listing and build (GAMEDIR-09) as any
  other. What a yes covers is that folder for that plugin and game, and the files shown with it
  (GAMEDIR-45); it is asked again only when the game's files grow (GAMEDIR-46).
- **GAMEDIR-42** A folder of this source that the rule refuses for the place itself (a game
  unzipped in Downloads, on the Desktop or in Documents, WINDOWS-07) is said in the cog with the
  reason, then a sentence of its own: "Move the game's folder to ~/Games and start it again."
  Nothing else gets the sentence (a link inside the folder, a folder that couldn't be checked, a
  folder swapped for a link since the check, another source), and it is said whatever else is
  listed, an empty `~/Games/<game>` included, but not while an offered folder (the manifest's or
  one agreed to) already holds the game's files: that player isn't told to move. The sentence is
  fixed text, no rule is loosened. A folder swapped for a link after the file was checked is
  refused, not offered under its target.
- **GAMEDIR-43** The folder of a run lasts that run (GAMEDIR-18): it is forgotten when the run
  ends, when the game stops, and when the Allow is taken away (Forget, Never, a block). An
  agreement already made stays, as for any folder.

### The path `mabel run` tells (#1602)

Not built: the security lens reads this section first, and it lands after 2.7.0. An installed Linux
service is refused the path and the environment of every program outside its sandbox (`exe` and
`environ` both `EACCES`, in the journal of a fresh Arch install with a Freedoom AppImage running,
2027-01-02), so GAMEDIR-01's first three sources never propose anything there, and the question of
SETTINGS-110 has no File line. The launch wrapper runs outside that sandbox, as the player, and can
read both. It tells the daemon two paths; the daemon judges them as it judges its own.

- _GAMEDIR-55 (not built: #1602) With `bridge:reading` the launch wrapper sends two optional fields,
  and no other new one: `programPath`, the program's file as the process table gives it, and
  `appImagePath`, the value of `APPIMAGE`, sent only when the program's own file lies inside the
  `APPDIR` the same environment names (GAMEDIR-01's rule, by the same function). Never sent: any
  other environment value or name, the arguments, the working directory, and the value of the
  plugin's declared variable (`dataFolderEnv`), which may be any text the process holds
  (GAMEDIR-19). A path the wrapper can't read, a file replaced while it ran, and a value that is no
  plain absolute path (GAMEDIR-01) are left out, never sent as a guess._
- _GAMEDIR-56 (not built: #1602) The daemon checks both fields once, at the boundary: a string of at
  most 4096 characters, absolute, no control character. One that fails is dropped with a log line
  that holds none of it, and the rest of the message counts as before, so a path never stops a game
  being read. A wrapper that sends neither field, and a daemon that knows neither, work as today._
- _GAMEDIR-57 (not built: #1602) A told path counts only for a process proved to be that wrapper's
  own: its id descends (SETTINGS-545's proof) from the wrapper that introduced itself on the same
  connection, not merely from some wrapper the daemon knows. The first path told for a process is
  the one kept, with its start time, and a later one for it is ignored; it is dropped when
  that process is another one, when the game stops and when the run proposes
  nothing (GAMEDIR-18). It is never written to a file._
- _GAMEDIR-58 (not built: #1602) What the daemon can read itself wins: a told path is used only where
  the OS refuses the daemon its own look (`EACCES`, `EPERM`). It never replaces, adds to or is
  compared with a path the daemon read, and a process that has gone (`ENOENT`, `ESRCH`) has none._
- _GAMEDIR-59 (not built: #1602) A told path is a candidate like the one it stands for: the folder
  holding the AppImage, else the folder holding the program. It is judged by GAMEDIR-03 to 06,
  offered by GAMEDIR-07 and 08, judged again by GAMEDIR-09, and covers what GAMEDIR-45 says. Being
  told loosens no rule, and nothing in the folder is read before the player's yes._
- _GAMEDIR-60 (not built: #1602) The question of SETTINGS-110 shows the told file in its File line, as
  `shown` names it, with the folder warnings of SETTINGS-111 judged on it, in place of the sentence
  of SETTINGS-368. For an AppImage it is the AppImage's file, since the program's own lies in a
  mount that goes with the run. With no path told, the sentence stays._
- _GAMEDIR-61 (not built: #1602) A told path may only add a warning or a refusal to what the PC
  decides without it: one in a never-readable place (SETTINGS-104, 105) refuses the read as the
  daemon's own look would, and none answers the question, allows a read, chooses the plugin or the
  build, or makes the daemon open the program's file._
- _GAMEDIR-62 (not built: #1602) The log says a path was told and not seen ("[folders] <game id>: the
  launch wrapper says where the program's file is"). A told path reaches a screen only as `shown`
  names it, a device that isn't paired is told nothing of it (GAMEDIR-16), and no report, link or AI
  prompt holds it._

## Tests

- **GAMEDIR-30:** `running-folders.test.ts`: the name isn't the unsalted hash, is steady within a
  run and differs between two runs.
- **GAMEDIR-44:** `blocked-folder-restart.test.ts`: blocked by alias then restarted, an old
  unsalted block, switching on and off again after a restart, and the old maps switch's hold.
- **GAMEDIR-31:** `PluginsSection.test.tsx` (GAMEDIR-07's row): the found folder's words.

- **GAMEDIR-01, 02, 12, 14, 17, 18:** `running-folders.test.ts` on a faked process view: the exe's folder; an
  AppImage's, whose own folder is the `APPIMAGE` file's only inside its `APPDIR`; the declared
  variable's value; no other environment variable, argument or working directory is looked at;
  a view that throws proposes nothing and says why; no value in the notes; a name that isn't
  `[A-Z][A-Z0-9_]*` is refused by the schema (`manifest.test.ts`); the consent desk hands each
  matched program on once, again at each refresh, and says when a game stops
  (`consent-desk.test.ts`); the schema's refused names (`manifest.test.ts`).
- **GAMEDIR-03..06:** a table of folders to verdicts on Linux and Windows forms (the rows named in
  04 and 05, each also reached through a link), a temporary folder with and without a declared
  file, a named subfolder that is a link out. Each row proved by removing its check.
- **GAMEDIR-07, 08:** `running-folders.test.ts` (the store: offer, agree, decline, an answer the
  PC doesn't offer, a path in a build request, the listing holding no path, a build reading only
  the declared files); the web (`PluginPage.test.tsx`): the row's words, "Use this folder"
  sends the offer's id, "Not this one" the decline, a viewer isn't asked.
- **GAMEDIR-09, 10:** the same file: an agreed folder emptied, linked to `~/.ssh`; a subfolder
  leading out; the order against an empty manifest folder (the first offered folder, which build
  on launch takes, holds the files); a fifth agreement.
- **GAMEDIR-11:** a damaged and an unwritable record; a plugin id of 250 characters is refused, nothing
  is written and the record and `forgetPlugin` still work.
- **GAMEDIR-19:** `running-folders.test.ts`: the variable names a refused place, a missing folder and
  a file; neither the journal nor the listing holds any part of the value.
- **GAMEDIR-20, 21, 22:** `running-folders-lows.test.ts`: an agreed data-variable folder emptied is
  named; a data-variable folder with a link-out subfolder is said in fixed words only; a
  location with a bad subfolder and no files stops the offer but not the other location's build.
  Each proved by breaking its code.
- **GAMEDIR-40..43:** `run-folder.test.ts`: the candidate from a Windows-form and a plain path and
  none from a relative or control-character one; nothing is seen before the Allow and the folder
  is offered after it; a run in Downloads is refused with the move sentence and one in `~/Games`
  is offered and agreed; the folder goes with the run's end and the Allow's removal
  (`consent-desk-windows.test.ts`: the hook's calls and their order).
- **GAMEDIR-13, 15, 16:** the route's `who` (`route-levels.test.ts`); agreements per plugin and
  game, forgotten with the grants, named in the review, and the listing for a device that isn't
  paired (`running-folders.test.ts`).

- **GAMEDIR-45..47:** `agreed-files.test.ts`: an agreed folder read for the files recorded and not
  for a file an update added; the offer back with every file, and a yes widening the read; a no
  keeping the old read and not asking again; a record without files reading nothing and asked
  again; two games of one plugin with one folder and different files.
- **GAMEDIR-48..52:** `agreed-files.test.ts`: a yes answered with an old offer's id refused and
  nothing recorded; the words of an older record, with the offer up and not; an update that asks
  for less or changes case; a no kept until the files grow. `GameFilesNote.test.tsx`,
  `games-list.test.ts`, `buildQuestionRules.test.ts`: the link, the headline's line and the question
  for a renewed offer.

## Security design (`.claude/rules/security-design.md`)

Nothing leaves the PC. What moves, who controls it, and where it goes:

| What | Controlled by | Goes to, through |
|---|---|---|
| The program's file path | the process table of the PC (the player's own program) | the folder rule, then the log in full; the screen as `shown` names it (home-relative, else the last part) |
| The checked program's path (a PC game on Windows) | the daemon's own check of the running program (WINGAME-05), never the process's `exePath`, a plugin or a request | the folder rule, after the Allow only; shown as `shown` names it; the full path to the log only |
| The `APPIMAGE` value and the declared variable's value | the program's own environment (whoever started it: the player) | only judged by the folder rule as a candidate; never shown unless it passes |
| `programPath` and `appImagePath` in `bridge:reading` (not built, GAMEDIR-55) | the launch wrapper, so any program running as the player that can open the daemon's socket; `APPIMAGE` and `APPDIR` are the game's own environment | the daemon only, over its private socket; then the folder rule, the log, and the screen as `shown` names it |
| The declared variable's name (`dataFolderEnv`) | the plugin (hostile): `[A-Z][A-Z0-9_]{0,63}`, never `HOME`, `PATH`, `XDG_*`, `TMP*` or a name saying it is a secret (GAMEDIR-14) | the PC's own lookup in the process's environment; the name is said on the plugin's page (GAMEDIR-54) |
| A candidate's verdict and reason | the core's fixed words | the player's screen (the cog, any device that can open Settings) |
| The offer's id | the core (random, per found folder) | every device that can open Settings, with the folder as `shown`; the answer carries it back |
| The agreed folder (real path) | the player's yes, to the id the PC offered | `game-folders.json` in the config folder (private file); devices get its hash name and `shown`, never the path; never in a report or link |
| The names of files in the folder | the player's disk | the yes or no of GAMEDIR-06 only; after agreement, the plugin's asset code gets only the files its manifest declares (FILES-04) |
| The decline | the player | the same file |

- **Anything a plugin controls is hostile.** The plugin chooses one variable name per game. Names
  of the process's own places and of secrets are refused outright (GAMEDIR-14); one that holds a
  harmful path anyway gets a value the folder rule refuses;
  one that holds some other folder the game's environment names gets it proposed only if it holds
  files the plugin names, shown to the player first. It can't make a folder offered without the
  player's yes, name a path, or read anything it didn't already declare.
- **A request is hostile too.** Another device or page can only answer what the PC proposed, by
  its id; a path or an id that isn't the PC's own offer is refused (GAMEDIR-08).
- **A program running as the player** can set its own environment and live anywhere the player
  can; the folder rule bounds what that offers. It already has the player's files.
- **Residual risks (found by the security lens, left, said):** a pid a launch wrapper reports is
  taken as told, as `bridge:reading` is today (any process of the player's can say it; the player's
  yes is still needed); an agreement is for a path, not a disk, so a volume label reused later
  inherits it (the folder is judged and must hold the declared files again at each listing); a
  folder on a network share is judged like any other and a hung share would stall a listing; a
  process in a container may name a path the host spells differently; Flatpak and AppImage data
  kept in a hidden folder is not offered.
- **Residual risks:** a plugin may be offered, with the player's yes, a folder under the home that
  isn't a game's (a project folder the program was started in); the player sees it first and the
  plugin reads only the files it declared. A hard link in the folder is a plain
  file (SETTINGS-52). A game keeping `oot.o2r` in a hidden folder (`~/.local/share`, `~/.var`) isn't
  offered (GAMEDIR-04); this is chosen over listing hidden folders by name.

### What a hostile launcher could make the daemon do (GAMEDIR-55 to 62, not built)

The sender is any program running as the player that can open the socket (its folder is the player's
alone, 0700). It can already read the player's files and start games; what it must not gain is the
daemon's or the player's yes.

- **Look at a folder of its choosing.** The daemon resolves the path and lists file names there
  against the plugin's declared patterns, in a place GAMEDIR-04 and 05 allow. It opens no file. The
  sender learns nothing from the daemon's answer that it couldn't list itself. A sender
  can't send paths in turn for one process: the first is kept (GAMEDIR-57).
- **Have a wrong folder offered.** "Found a folder for Doom: ~/Projects" can appear when the folder
  holds files the plugin declares. The player sees the folder before the yes, and after it the
  plugin's asset code gets only the declared files, in its sandbox.
- **Put a reassuring name in the File line.** Today the question says Mabel can't see the file; a
  false path would show a game folder with no warning. This is the one thing the change makes
  easier. It gains no reading: the sender can read that game's memory without Mabel, and the Allow
  is for the plugin, the game and the build (SETTINGS-108), not for the path.
- **Stall the daemon** with a path on a hung network share: the residual risk already listed, now
  reachable by a message.
- **Speak for another program.** The wrapper's own id in `bridge:hello` is taken as told, so a sender
  can introduce itself as another process of the player's and name that process's child. A sandboxed
  program (a container, a Flatpak) can do this only if the socket was shared with it.

**For the security review to decide:** whether the File line should say the path was told ("as its
launcher says") and keep a warning beside it; whether the socket's peer id must be checked before a
told path counts (Node gives none, so it needs another way); and whether the log should hold a told
path in full, as it does one the daemon read.
