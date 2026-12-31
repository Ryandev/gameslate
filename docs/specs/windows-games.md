# Reading a PC game on Windows

Mabel on Windows opened only the emulators it knows by name (`windows-memory.md`, WINMEM-02).
This lets the daemon also read a PC game, read-only, after the player says yes to that game and
only once the exact build is known: Ship of Harkinian first (#719, the core half of
mabelguide-shipofharkinian#11). **Decided (the maintainer, 2026-12-26): "yes read soh on windows
etc".** `PRINCIPLES.md` 1 changes in the same PR as the code. Plugins added by URL are left out.
The design and the security review are in #719 and its comments. The first version is below:
what waits is in italics, with why.

## Which programs

- **WINGAME-01** On Windows a PC game is opened only when its program is on the core's own list,
  `packages/daemon/src/attach/windows-programs.json`: a file a person edits by hand. An entry
  holds the plugin id, game id, the exe's file name, its build id, the file's sha256, the sha256
  of the live code (and each WebAssembly module) that was reviewed for it, and what was checked
  about anti-cheat, with a source and a date. No plugin, pin or release tool writes it. An entry is
  left out of a running Mabel, and said once in its log, when its plugin, game or build isn't in
  the pinned manifest, or when the pinned manifest's code or WebAssembly hashes differ from the reviewed ones, so a taken-over
  plugin repository can't reach a game already allowed through a routine pin. What a manifest or
  a plugin's code names (`executableHints`) never adds a program or a file name.
- **WINGAME-03** A test fails, and a running Mabel leaves the entry out and says so (it never
  stops: on Linux there is no list to use), when the file holds a never-readable name
  (SETTINGS-104), an emulator's name (`EMULATOR_EXECUTABLES`, every platform's
  `emulatorPrograms`), two entries for one build (by its build id, whatever the file name), an entry the pinned manifest doesn't list as a
  program build (or lists with game code beside it: a Unity program), or one that doesn't say `antiCheat: none`: an open handle can get a player
  banned. A change to the file takes `review-security`.
- **WINGAME-21** An entry's build must be named `*.exe` in the pinned manifest (any letter case),
  since the rule that an update's Allow never covers a Windows program (WINGAME-12) goes by that
  name and nothing else checks it: a manifest that calls its Windows build "Ship of Harkinian
  9.3.3" would be read with no first question. `windowsProgramProblems` refuses such an entry,
  and a running Mabel leaves it out and says so, as for the other problems (WINGAME-03).
- **WINGAME-04** Refusals come in two steps, both before any right to read is asked for, with no
  prompt and no Allow. **By name**, from the process list, which opens nothing: the never-readable
  list, the emulators, the daemon's own pid; then only listed file names go on. **By path**, once
  the file's path is known and before the file is opened: Mabel's own Node (by real path) and
  folders, Windows' own folders, `AppData` whole, anything below a folder named Steam that isn't a game
  folder in `steamapps\common`, a network share or a path that isn't a plain local one. A
  program is refused for lying *inside* such a place, never because its folder holds one. Downloads, Desktop and Documents are not refused here:
  the zip is unpacked there and no plugin is handed the file. The path is resolved once, a link followed, and that one
  path is judged and opened. The words of a refusal never hold the path, and a folder that can't
  be read is not called a network share.

## Adding an entry (the steps)

- **WINGAME-22** While the list has an entry, no page that tells a player what Windows reads says
  that the PC ports are "read on Linux only": the site's front page, the README, its page on
  Windows (`docs/install-windows.md`) and the Windows tester's README. "The other PC ports are read on Linux only" is true and stays. `tests/windows-first-entry.test.ts` fails on those words, so the words and the first entry go in one change.
  The last two also say that enemies have health bars there, and that mods aren't checked, so a modded
  game may show wrong things.
- **WINGAME-23** The steps for adding an entry are these, in this order, and a reviewer records
  each answer in the entry (`antiCheat`, `loadsSteamClient`, and a short `checked.source`):
  1. Read the plugin's pinned manifest: the build is named `*.exe` (WINGAME-21), has no game code
     beside it, and its build id is the one in the entry.
  2. Record the anti-cheat finding, before the program is run by anything of ours (only `none`
     is listed, WINGAME-03): an open handle on a game with anti-cheat can get a player banned.
     Save, as you go, what it rests on: the official download's file list, the exe's import table,
     and the search of its source at that version. Note there too whether other people can appear in
     the game, how, and whether it is off until the player turns it on.
  3. Run the developer build (WINGAME-20) on Windows with the exact exe and the plugin folder.
  4. Record whether the program loads Steam's client library (`steamclient64.dll`, as
     `steam_api64.dll` does when the game is started by Steam), in the entry's
     `loadsSteamClient`: if it does, that library's private memory (the player's Steam session)
     is readable through the same handle, and `review-security` decides before it is listed.
     Save the program's module list (names only) once a save is loaded, and say how the game was
     started: a run started directly says nothing about one started from Steam.
     `checked.source` is a short line on where the answers came from, not where they go. It claims
     only what a saved record backs: how the game was started, which code read it (the plugin's
     commit, and what differs in the release), which build of Mabel, what was seen, and the
     anti-cheat and online findings.
  5. Change the site's front page, `docs/install-windows.md` and the tester's README so none says a listed game is
     "read on Linux only" (WINGAME-22), and add the game to the site's `WINDOWS_SEEN` (SITE-11).
  The entry's hashes are those of the plugin's release zip, never of a build made here: the bundle
  names the folders its packages were built from, so the same source gives another hash on another
  machine.
  `tests/windows-first-entry.test.ts` holds that these steps are in this file, in this order.

## Seen on Windows

What `WINDOWS_SEEN` on the site rests on. All on one Windows 11 laptop, with the official programs
and a list of our own (WINGAME-20), so with the plugin's code of that day and its Windows entries, which no release had yet:

- Ship of Harkinian 9.3.3: place, room, position, hearts, rupees and items as the game's own screen
  had them (2026-12-27, 0.8.43's code); the Map followed 212 moves between five places, and all 321
  map parts were built (2026-12-28, 0.8.47's).
- 2 Ship 2 Harkinian 5.0.1: place, rupees, hearts, day and items as the game's own screen had them
  (2026-12-27, 0.8.43's code); all 391 map parts were built (2026-12-28, 0.8.47's).
- 2 Ship 2 Harkinian 4.0.2: place, rupees, hearts, day, time and items as the game's own screen had
  them (2026-12-27, 0.8.43's code).

- All three again in a trial package of Mabel (2026-12-28, the plugin's commit 9ea520a, which
  0.8.50 is but for its version): the question and Allow, place, hearts, rupees and items as the
  game's screen had them, and the Map through a door. Enemies had full health bars, and Queen Gohma
  and Odolwa were marked as bosses with full bars; no enemy was hurt, so a bar going down wasn't
  watched. A few maps of each game were drawn, not all. The games were started directly, not from
  Steam.

Anti-cheat and other people (`docs/which-games.md`), as found on 2026-12-28 in the official downloads
and the source at each version: no anti-cheat in any of the three, and no Steam library loaded when
they are started directly. 2 Ship 2 Harkinian has no online play. Ship of Harkinian has Anchor, online
rooms for a shared game, off until the player turns it on; a room can let teams hurt each other, and
one the player makes starts that way. The game keeps other people's Links in its list of characters,
as an actor the plugin has no name for, so it leaves them off the Map. That is read in the source: it
hasn't been watched in a room, and no test holds it yet.

Mods aren't checked: the program's file is, and a modded game may show wrong things.
Neither game was played through there. What wasn't watched is in the plugin's READMEs.

## Exactly this build, before its memory is opened

- **WINGAME-05** A listed program is identified without the right to read its memory: it is
  opened with `PROCESS_QUERY_LIMITED_INFORMATION` only, for its file's full path and its start
  time; the daemon then reads that file once, and its build id (from those bytes) and sha256 must
  both be an entry's, and the file's own name must be the listed one (in any letter case). The build id alone isn't enough: any file can carry it. The file read is the
  file at the path now, not what runs. The handle stays open until the read handle is checked, and
  is closed on every refusal.
- **WINGAME-06** A program with a listed file name that doesn't match is never opened for
  reading: a build id that isn't listed gets the unchecked-version screen (SHELL-32 to 39); a
  listed build id with another sha256 is refused plainly, in one fixed sentence ("<program>: this
  copy isn't the one Mabel checked") that holds no path or hash, since the daemon runs hidden
  in the tray. The hash is in no message, record or report. A file that can't be read for a moment
  (a virus scanner holding it) or a program that won't open is looked at again, up to three
  looks, before it is given up on for that run.

- **WINGAME-07** After Allow the process is opened again with `PROCESS_VM_READ` and
  `PROCESS_QUERY_INFORMATION`, as WINMEM-01, never more. On that handle, before a plugin is given
  anything, the start time must be the identification's, and exactly one image region
  (`MEM_IMAGE`) must start with PE headers holding the listed build id; that allocation's base is
  the load address. That read is only of the image's public headers, once, at open, to identify the
  game. None, or two, is refused and said. A process running with more rights than
  Mabel (as administrator) is said from this open, as for an emulator (WINMEM-07). Reading
  the headers in memory is new code on hostile input: every length is bounded first.
- **WINGAME-15** A plugin reads through the same `GameMemory` as on Linux, with the same limits,
  and there is no call to write. A read succeeds only when every byte lies in the game's own
  image (an image region whose allocation base is the load address) or in private memory
  (`MEM_PRIVATE`: heaps, stacks), committed and readable. Another library's image, a mapped file,
  a guard page and memory that isn't there are refused. The check is inside the core's `read` and
  `isValidRange`, against the regions Windows gives for that range before the read and again
  after it; it never rests on the plugin calling `refreshMappings`. It narrows the reach; it is
  not a wall around what else a game's heap holds.
- **WINGAME-16** A range is valid when unbroken permitted regions cover it, even with different
  protections: Windows splits a program's data where a written page turns from write-copy to
  read-write.

## The player's yes

- **WINGAME-10** Nothing is opened for reading until the player answers Allow in the question of
  SETTINGS-107 to 118: the same words, warnings and answers file. Block always wins, and with no
  screen open nothing is read. The question, and the check before every read, are for the exact run
  (process id, start time, build and path); the reader asks `mayReadRun` for that run, never `mayRead(gameId)`: an
  emulator's image and `soh.exe` share a game id, so an Allow for `soh.exe` leaves an emulator
  with the same game id unread, and the reverse.
  An Allow is remembered for that game's exact build until the player takes it back (SETTINGS-108,
  119), like any other: the same build asks no more at its next start, and another build asks
  again.
- **WINGAME-11** The question for a program found running shows the program, its file (to a
  screen that may change settings) and its warnings, with "found running" among them. The path is
  the one WINGAME-05 found, handed to the desk with the run: the desk never asks the OS for it. A
  path that isn't known means no question and no read. The program's folder is offered for map
  builds only after the Allow, and on its own question (GAMEDIR-40, 41); `exePath` stays refused
  on Windows.
- **WINGAME-12** A question belongs to one run of the program (process id and start time), is
  withdrawn when that program quits or another run takes its place, and "Not now" does not carry
  over. Two copies of one game running put one question at a time. An Allow given to a plugin
  update (SETTINGS-112) leaves a Windows program's build (a program build named `*.exe`) out of
  what it covers, though it stays in what it was shown, whether or not the core lists an entry for
  it yet, so `soh.exe` asks at its first start; a build the player had already allowed stays
  allowed.
- **WINGAME-13** "Reading now" lists a PC game once its program's memory is open and the plugin's
  session is going, as "program's memory" (not "launch wrapper"), and not at the yes: a refused open
  (run as administrator, no image) or a plugin that doesn't start is never listed. A plugin that
  declines to start is tried again at the next looks and said only after five. A notice about a run
  goes when its program quits, and takes back only its own text, never another reader's. _(its
  process id, build and the rest of its detail wait)_

- **WINGAME-24** A run that ends while it is being opened for reading (Windows says it is `gone`,
  or its start time `changed`) takes its question with it, as a run that leaves the process list
  does (WINGAME-12), so none is left for a program that has gone. A copy that can't be read (run
  as administrator, or any refusal that is not `gone`/`changed`) gives up the game's one question
  slot, so a second copy of the game that can be read is asked about and read.
- **WINGAME-25** One `failed` answer when the program is opened for reading is tried again at the
  next look, as identifying a program is (WINGAME-06): after three in a row it is said. A plugin
  that doesn't start is said after five looks and is still tried at every look after (the notice
  goes when it starts).
- **WINGAME-26** "You chose Never" goes when the program's run ends, like the other notices
  (SHELL-33), and takes back only its own text.

## The reader's own rules (built in #719, tested)

- **WINGAME-02** An entry works only for the plugin code this Mabel release pins, however it
  got there. The loaded manifest must equal this plugin's manifest in the release's own
  `known-plugins.json`, whose hashes cover the live code and the WebAssembly; never an install
  record, which a save that fails after the swap would leave beside another plugin's code. The
  bytes that were hashed are the bytes that run (the file is read once). A loaded source carries
  its plugin id and whether it is the pinned one. A plugin added by URL (under a listed plugin's
  id too), an older or newer install, a folder of `MABEL_PLUGINS_DIR` or
  `MABEL_LOCAL_PLUGINS` holding another build, and an edited preset get nothing, with no
  prompt. (A folder holding the pinned manifest and the pinned code is the pinned plugin.)

- **WINGAME-17** `moduleBase` is WINGAME-07's load address. `resolveSymbol` answers "none":
  `soh.exe` exports neither global, and the pack pins distances from the load address. `scan` and
  Mono lookups are refused, loudly, not answered with nothing.

- **WINGAME-19** Mabel doesn't hand a plugin the program's command line: a PC game's session
  gets an empty one, and the OS isn't asked for it (it can't be had from a process opened only
  for reading).

- **WINGAME-08** Stopping: the desk is asked for the exact run (`mayReadRun`) before every sample,
  and when it takes the answer away (Forget, Never, Block, a pause for an update) the plugin's
  session and the read handle close in that step (the daemon tells the reader through
  `onUnread`), not at the next sample. A plugin switched off closes them too. The identification's
  handle stays until the program leaves, so its process id can't be used again meanwhile. The
  reader runs only on Windows, one run at a time; on Linux a PC game is read through the launch
  wrapper.

- **WINGAME-20** A developer build, `dist/mabel-dev-windows.mjs` (made from
  `tools/dev-windows-main.ts`), checks a game before its entry is in the core's list: it takes
  `--programs <list.json>` and `--plugin <one plugin folder>` (and `--config <folder>`) on its
  command line. Only two things differ from the shipped build: the list comes from that file, and
  the one plugin folder counts as the release's pinned plugin (the same entry checks, against that
  folder's manifest: an entry that doesn't match it stops the start, with the problem). It has its
  own settings and answers folder, listens on this computer only (the network switch can't turn it
  on), and says at start that it is a developer build. The identification, the question and the
  read are the shipped ones. No release package, installer, tester zip or launcher lists the file,
  and the shipped entry has no way to take a list: no option, no environment variable, no file in
  the config folder. It shares the player's other folders (the installed maps and downloaded
  assets), which the banner says: use `--config` and a plugin folder of its own for a clean run.
  `--plugin` names the folder in any letter case on Windows.

- **WINGAME-18** The words that enforced the old rule say the new one. `PRINCIPLES.md` 1 says
  Mabel asks Windows for read-only access "only to emulators it knows, and to the PC games on
  its own list, once you've said yes to that game", linking WINGAME-01, 07 and 10. WINMEM-02 and its
  security table, OSPROC-04 to 06, `os-processes.md`, `docs/os.md`, the launch decision in
  `docs/plugin-architecture.md`, the Windows tester's README, the website's "It only reads the game
  you play" and the comments in `windows-memory.ts`, `windows-processes.ts` and `process-attach.ts`
  say it too. The security table says what state reaches: a paired device on the home network
  (PAIRING-69), and the AI when Chat is on, not "nothing leaves the PC". _(The memory-reader
  line of `.claude/agents/review-security.md` is the maintainer's to change.)_
