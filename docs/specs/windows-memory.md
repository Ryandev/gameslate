# Reading an emulator's memory on Windows

On Windows the daemon reads a running emulator's memory directly, as the launch wrapper reads
`/proc/<pid>/mem` on Linux: `OpenProcess` with read and query rights, `VirtualQueryEx` for its
regions and `ReadProcessMemory` for its bytes, called from Node through koffi. The console's RAM
is found by the same search as on Linux (the PlayStation's boot code, `psx.ts`), so DuckStation,
RetroArch and any other emulator of a console Mabel searches are read with no emulator
setting and no per-emulator code. Castlevania: Symphony of the Night on the tester's laptop is
the first game (#21). The packs don't change.

This file was `duckstation.md`, which read DuckStation through its GDB server. That reader is gone.

## Decided (the maintainer, 2026-12-18, #21)

- **Drop the debugger port.** DuckStation's GDB-server reader (`psx-gdb.ts`, the `DUCK-` criteria,
  `MABEL_NETCMD_EMULATOR=duckstation`) is removed: the port could be written to by any web
  page (`docs/adversarial-review.md`, M13 as it was), and it paused the game on connect.
- **Windows reads emulator memory directly**, as Linux does, through **koffi** (MIT, about 6.7M
  downloads a week): off the shelf, chosen over an add-on of our own. A PowerShell helper (the
  first spike, 0.25 ms a read) was turned down for the player's experience.
- **koffi's native file is built by us, from source, in CI**, never koffi's prebuilt binary; its
  install script is off (`dependenciesMeta: { koffi: { built: false } }`).
- **`koffi.node` sits beside the bundle** (`mabel.mjs`) in the Windows zip and is loaded by
  path; koffi's own JS loader isn't used.
- ~~RetroArch's network-command reader stays (`netcmd.md`), as the way in when the process can't
  be opened.~~ Changed the same day (below).

## Decided (the maintainer, 2026-12-18, later): the process reader only

- **On Windows Mabel reads emulators only directly**, through `ReadProcessMemory` and koffi.
  RetroArch's network commands (UDP 55355) don't start there, and the setup no longer turns them
  on or adds firewall rules for them (`windows.md`, WINDOWS-25).
- **What this loses:** a RetroArch run as administrator isn't read. The screens say so
  (WINMEM-07), and so does the tester's README.
- **The network-command code stays** (`platforms/common/netcmd-*`, `psx-netcmd`,
  `netcmd-attach`), with its tests: it is the planned macOS route (#22, #20), where Apple blocks
  direct reads (`netcmd.md`).

What the spikes measured (2026-12-18, Windows 11, SotN US; #21's comments): through koffi 3.5.1,
DuckStation (GDB server off) and RetroArch with pcsx_rearmed each had PS1 RAM where both of the
disc's anchors put it (the kernel's exception vector at `0x80`), in a mapped region. A scan of
the regions of 2 MB and more read 391-447 MB in 1.7-1.8 s; reads took 0.005 ms for 16 B to 64 KB
and 0.2 ms for 2 MB, none failed in 400.

## Criteria

### The reader (`packages/sources/src/windows-memory.ts`, `windows-kernel32.ts`)

- **WINMEM-01** Mabel opens an emulator's process with `PROCESS_VM_READ` and
  `PROCESS_QUERY_INFORMATION` only: no right to write, run code in, suspend or end it. When
  Windows refuses (the emulator runs as administrator), the refusal is kept with Windows' error
  code. A closed handle refuses to read or list rather than read as empty memory, and an exit
  code Windows can't give fails rather than read as "exited".
- **WINMEM-02** Only a running emulator Mabel knows is opened, by its executable's name
  (`retroarch.exe`, DuckStation's `duckstation-<frontend>-x64-Release[LTCG].exe`), never
  Mabel's own process, and only once the player has allowed the disc's build (SETTINGS-120):
  until then an emulator is opened with the limited query right alone, for its file's path and start
  time, which reads none of its memory. The running processes are listed from a Toolhelp snapshot, which
  opens none; asked to open any other executable, the reader refuses before calling Windows.
  This reader is the emulators' only. A PC game on the core's own list is opened by its own
  reader, after the daemon has identified it and the player has said yes (asked for the exact run, and remembered for that game's exact
  build: `windows-games.md`, WINGAME-05, 07, 10); a name alone never opens one.
- **WINMEM-03** The reader's regions are the process's committed, readable pages (not guard or
  no-access pages), walked afresh each time it's asked, as an emulator maps and frees memory as
  it runs; a walk that doesn't move on fails rather than loop, and so does a query that fails
  before the end of the address space (anything but error 87), as a part of the memory could hide
  a second copy of the game (WINMEM-04). A read gives every byte it asked for or nothing.

### Finding the game (`packages/sources/src/platforms/common/ram-search.ts`, `ram-locator.ts`)

- **WINMEM-04** The console's RAM is found by its platform's own search (the PlayStation's boot
  code and its plugin's anchor), through the reader's reads on the daemon's thread, a slice of
  4 MB at a time between its other work (Windows has no memory file a worker could open). It
  finds what the Linux search finds: word-aligned hits, at most 256, a hit across a slice's edge
  found once. A region freed while it searches is skipped; one still there, whole or in part,
  that can't be read
  fails the search, as skipping it could make a second copy look unique.
- **WINMEM-05** The game is the disc the player named (`MABEL_DISC`, or its old name
  `MABEL_NETCMD_DISC`), or the one Mabel found by itself (`windows-installer.md`,
  DISC-01..06), identified and
  checked against its plugin's pins as for RetroArch's commands (NETCMD-11, 12); a disc no plugin
  reads opens no emulator. An emulator whose memory holds none of the disc's code (its menu,
  another game) is quiet, even after the 60 s search that, on Linux, says the game's code wasn't
  found: the named disc is the player's choice, not what that emulator was started with.

### Pages `/proc/<pid>/mem` won't read (#849)

On Linux the search reads a process's memory file. A runtime on glibc 2.42 (RetroArch's Flatpak,
so a Steam Deck) lists regions as readable that hold a page the kernel won't read (EIO), which
used to fail the whole search. The cause is glibc's commit a6fbe36b7f31 ("nptl: Add support for
setup guard pages with MADV_GUARD_INSTALL", glibc 2.42), which installs a thread's guard pages with
`MADV_GUARD_INSTALL` instead of a `PROT_NONE` mapping; that needs Linux 6.13 or later. The mapping
stays listed as readable, and the hole is as large as the thread's guard: one page by default.

- **WINMEM-14** When a 16 MB piece of a region fails to read or comes back short, the search reads
  it again a page (4 KiB) at a time. A single unreadable page in a private anonymous mapping
  (`p`, inode 0, no name) is skipped: the bytes on both sides of it are searched, and a needle
  that would cross it is not found.
- **WINMEM-15** Nothing larger is skipped: two or more unreadable pages in a row, an unreadable
  page in a shared (`s`) or file-backed or named mapping, and any error but an unreadable page
  still fail the search, as skipping could hide a second copy of the game's RAM.
- **WINMEM-16** A search that skipped pages says so once, in a `mabel:sources:ram-search`
  debug line with how many.
- **WINMEM-17** A region that can't be read is left out of the search only when nothing readable is
  left where it was: it was freed while the search ran. One that only shrank, or split, still fails
  the search, as what is left could hide a second copy of the game's RAM. A search of a memory file
  asks this of the process's list of mappings (`/proc/<pid>/maps`, beside `/proc/<pid>/mem`), for
  every console; a search through Windows' reader asks it always (WINMEM-04). _(#34, 2026-12-30;
  every console, #1146, 2026-12-30)_
- **WINMEM-18** A search that failed because a region could not be read, and is about to be tried
  again, says nothing: it is asked for again as if still running, so no banner, problem or notice
  shows. The search is tried again after RETRY_MS (5 s), and the failure is said only after
  FAILED_SEARCHES_SAID (3) failed searches in a row for the same key; one that finds the game
  (or a key forgotten) starts the count again. Any other failure (no memory file, the needle in too
  many places, a malformed reply) is said at once, as before. _(#1146)_
- **WINMEM-19** A search that keeps failing says so in plain words with no address in them ("the
  emulator's memory couldn't be read"); the address stays in the `mabel:sources:ram-search` debug
  line of each failed search. _(#1146)_
- **WINMEM-20** Seen from the launch wrapper's link to the daemon (what the app turns into the
  banner): a first search that fails and a second that finds the game send no
  `bridge:unsupported` at all, so the banner never shows; a search that keeps failing sends one
  line without an address, once. _(#1146)_

### The daemon (`packages/daemon/src/attach/process-attach.ts`)

- **WINMEM-06** Once the player has allowed the game (SETTINGS-120) and an emulator's memory holds
  it, the plugin's state streams to the
  screens every 200 ms. When the emulator exits, its handle is closed and the screens are told
  the game stopped; so they are after three failed samples in a row. A launch wrapper connecting
  takes the game over without a stop, and a source switched off in the cog stops it.
- **WINMEM-07** An allowed game's emulator Windows won't open for Mabel (it runs as administrator) is said
  on the screens: "`<game>`: `<exe>` runs as administrator, so Mabel can't read it. Start it as
  yourself (not "Run as administrator")." It never offers starting Mabel as administrator
  (the maintainer, 2026-12-18: Mabel and its plugins would run with administrator rights). An emulator that exited between the list
  and the open (error 87) is quiet; any other refusal is said with Windows' code. Any other
  failure of the search is said with the game and the emulator's executable, and recorded as
  `attach-failed` (REPORTS-19). A failure of the loop itself (no process list) is logged once,
  and again only when it changes.
- _WINMEM-08 (when both could read the game, the process reader does, and RetroArch's network
  commands stand down while it streams) is withdrawn and its id stays unused: the two never run
  together now (WINMEM-12; the maintainer, 2026-12-18)._
- **WINMEM-12** For a named disc the daemon runs one reader of its own, chosen by the system: on
  Windows the process reader only, so RetroArch's network commands never start there and
  Mabel sends nothing to, and listens on nothing at, UDP 55355; elsewhere the network
  commands, as `netcmd.md` says (on Linux only when a disc is named, which only the Windows
  setup does). Why: the process reader needs no setting in RetroArch, no open port and no
  firewall rule, reads DuckStation too, and a read takes microseconds instead of a frame.

### koffi (`tools/build-koffi.mjs`, `.github/workflows/koffi-release.yml`, `tools/package-windows-tester.mjs`)

- **WINMEM-09** koffi's native file is compiled from the koffi source `yarn.lock` installs, with
  MSVC, never from or as koffi's prebuilt binaries (koffi's install script is off; a build equal
  to its prebuilt file is refused), and must load and call kernel32 before it's kept. The daemon
  loads it by path from beside its bundle; a missing file, or one that isn't koffi, stops
  Mabel as it starts the reader, naming the file.
- **WINMEM-10** A `koffi-vX.Y.Z` tag publishes that build as a prerelease of this repository
  (never the updater's latest release). `deploy/windows/koffi.json` pins its version and
  sha256; `yarn package:windows` downloads it and refuses a file whose sha256 differs, and a pin
  whose version isn't the koffi `yarn.lock` installs. The zip carries it as `app/koffi.node`,
  with koffi's licence and those of the Node-API headers built into it as `app/koffi.LICENSE`.
- **WINMEM-13** koffi's native file delay-loads `node.exe`, so koffi's own hook hands it the
  program that loads it: Mabel runs as `Mabel.exe` (Node under its own name,
  `windows.md` WINDOWS-27), and a file that imported `NODE.EXE` by name couldn't load there
  ("The specified module could not be found"), or, with a `node.exe` on the search path, loaded
  that one as a second Node and crashed. The build is checked by loading it in a copy of Node
  named `Mabel-koffi-check.exe` with no `node.exe` on its PATH. A later build of the same
  koffi is released as `koffi-vX.Y.Z-N` (N from 2), its file `koffi-X.Y.Z-N-win32-x64.node`,
  pinned with `"rebuild": N` in `koffi.json`. Why: cnoke compiles that hook but never passes the
  linker `/DELAYLOAD:node.exe`, so koffi-v3.5.1's first build imported `NODE.EXE` directly
  (found 2026-12-18, when Mabel.exe first ran).
- **WINMEM-11** Live, on Windows (gated: `MABEL_KOFFI_NODE` names a koffi.node; the Windows
  CI job runs it with its own build, then with the zip's): a child Node, copied under an
  emulator's name, holds random bytes; the reader lists it, opens it, finds the bytes by the
  search and reads them back, and sees it exit.

## Security design (`.claude/rules/security-design.md`)

Decoded state reaches a paired device on the home network (PAIRING-69), and the AI when
Chat is on. The memory itself stays on the PC: the emulator's (and a listed PC game's, whose own rules are in
`windows-games.md` and whose design and review are in #719) bytes go to the plugin's sandbox only. What crosses a boundary:

| What | Controlled by | Goes to, through |
|---|---|---|
| Which processes are opened | the core (a fixed list of executable names, WINMEM-02) and the player's yes for the disc's build (SETTINGS-120; for a PC game, the core's own list and the yes, WINGAME-01, 10) | Windows, `OpenProcess` |
| The rights asked for | the core: before the yes `PROCESS_QUERY_LIMITED_INFORMATION` only, after it `PROCESS_VM_READ` and `PROCESS_QUERY_INFORMATION` (WINMEM-01) | Windows |
| The addresses read during the search | the core (the regions Windows lists) | the emulator's process, `ReadProcessMemory` |
| The addresses read while streaming | the plugin chooses them; the platform bounds them to the console's RAM (`PsxMemory`: 2 MB from the base the search found) | same |
| The bytes read | the emulator's memory: the game, and whatever runs in the emulator, so untrusted | the plugin's sandbox, as console RAM |
| The disc's path | the player (`MABEL_DISC`), or the search of the plugins' game folders (DISC-01, 06) | the daemon reads the disc to identify it; screens see only its file name |
| `koffi.node` | koffi's source at the version `yarn.lock` pins (its checksum), built by this repository's CI | the zip, checked by sha256 (WINMEM-10); loaded by the daemon from its own folder |

- **Anything a plugin controls is hostile.** A plugin reads through `PsxMemory`, which turns a
  console address into an offset into the 2 MB of RAM the search found and refuses anything
  outside it, so a plugin can't name an emulator address: not RetroArch's settings (its
  RetroAchievements token), not Steam's client library in the process, not another region. It
  can't choose which process is opened, nor the rights. What it reads goes where every state
  goes: to the screens, a paired device on the home network (PAIRING-69) and, with Chat
  on, the AI prompt.
- **The receiver may be the plugin's author**: no report or link leaves in this slice.
- **The reach, compared with Linux.** On Linux the wrapper reads only the game it launched (ptrace
  rights from being the parent). On Windows any process of the player's own account can open
  another of that account with these rights; Mabel keeps to its list of emulators by name and
  the PC games on its own list, each only once the player has said yes. A
  program named `retroarch.exe` that isn't RetroArch is, after that yes, opened and searched for the disc's code;
  the search's bytes go nowhere but the search, and only the 2 MB found to hold the game reach a
  plugin. It reads; it never writes, so it can't change the game or the emulator (unlike the GDB
  server, whose port any web page could write to).
- **Spoofing.** A program named like an emulator can hold made-up RAM with the disc's code in it:
  the plugin decodes it in its sandbox as untrusted input, as for RetroArch's commands; screens
  and the chat can show made-up state.
- **An emulator run as administrator** isn't read (WINMEM-07); Mabel doesn't ask to run
  elevated.
- **The supply chain.** koffi is one maintainer's project, loaded into the daemon's process with
  the player's rights. Its version is pinned by `yarn.lock`; the binary is built by our own CI
  from that source (not the published binaries), published on our own release, and pinned by
  sha256 in the repo. koffi's optional packages of prebuilt binaries are still fetched by
  `yarn install` (Yarn can't leave a package's optional dependencies out), but nothing loads
  them: the bundle doesn't include koffi's JS, and the daemon loads only the file beside it.
  koffi's source is read by `review-security` when its pin moves.

## Not in this slice

The emulator's own command line (Windows keeps it in the process's PEB): the disc is still the
one the player named, so an emulator running another game is quiet rather than "unsupported";
the search runs again every 5 s while an emulator runs without the named disc's game. For the
same reason a game that draws over its own boot code (Linux says so after 60 s and asks for a
RAM anchor) is quiet on Windows too. The executables Mabel may open are one list in
`windows-memory.ts` (RetroArch and DuckStation); a second console's Windows emulator would move
each console's names behind its `Platform`. Native
Windows ports (their own locators, as on Linux); consoles whose RAM is found through a
shared-memory file on Linux (GameCube, Dreamcast, PS3, Xbox 360), which have no Windows path; an
emulator run elevated (WINMEM-07 says so; no other way in on Windows since WINMEM-12); Windows on
ARM. Next: the game worked out from the running emulator, which replaces the disc setting and
the search.
