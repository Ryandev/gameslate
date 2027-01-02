# The OS layer's process view (`Os.processes`)

What the core asks of an operating system about other processes, and what an OS that can't answer
says. Design: `docs/os.md` (#28, follow-up 5). Windows reads processes through kernel32
(`docs/specs/windows-memory.md`); these criteria are about the interface the daemon sees, so its
code names neither `/proc` nor kernel32.

## Decided

- **Mabel supports Linux and Windows only** (the maintainer, 2026-12-18,
  `plugin-architecture.md`).
- **Only known emulators are opened on Windows** (WINMEM-02, 2026-12-18), and the PC games on the
  core's own list once the player has said yes to that game (the maintainer, 2026-12-26,
  `windows-games.md`). The OS layer keeps both rules: `openMemory` opens an emulator by name and
  refuses another program before Windows is called; a PC game is opened only through `Os.games`,
  which takes a checked identity, never a name.
- **What an OS can't do is said, never empty** (`.claude/rules/fail-loud.md`): an answer of "no
  processes", "no arguments" or "no environment" would be taken as the truth about the process.

## Criteria

- **OSPROC-01** Every supported OS has a process view that answers about real processes (Linux
  about this one; Windows from its table), and `osFor` refuses any other platform by name.
- **OSPROC-02** `list()` gives every running process with its id, its parent's id and its program's
  file name, from the OS's own table, opening none of them (Windows: a Toolhelp snapshot, WINMEM-02;
  Linux: `/proc`, naming a program whose link can't be read by its `comm`).
- **OSPROC-03** A process is found by its program's name, and its children are the processes whose
  parent it is, both from `list()`, the same on both OSes. A process that isn't there has no
  parent: `parentPid` is null, `isRunning` is false.
- **OSPROC-04** On Windows `openMemory(pid)` opens a known emulator for reading only, and says why
  when it refuses (OSPROC-11). Any other program, Mabel's own process, and a Wine PE path
  (which names an image in a Linux process) are refused by throwing, before Windows is called. A
  listed PC game is not opened here: `Os.games` has two narrow openers, one with the limited query
  right to identify a program, one that reads only the run that was identified and allowed
  (WINGAME-05, 07).
- **OSPROC-05** What an OS can't do throws `OsUnsupportedError`, naming the OS, the operation and
  why. On Windows: another process's owner, program path, arguments, working directory,
  environment, parent-and-start-time record, build id, mapped PE images, memory file and the UDP
  tables (each needs a process opened, or a Linux-only table; only emulators and the player's allowed PC
  games are opened: WINMEM-02, WINGAME-07). On
  Linux: `emulators` (an emulator is found by its command line). Every operation of the interface
  is either answered or in this list: a new one fails the test until it is classified.
- **OSPROC-06** The daemon's Windows reader gets its emulators from the current OS's process view
  (listed by name, never itself, opened by id), and binds no kernel32 call of its own; its PC-game
  reader gets the two openers of `Os.games` and binds none either.
- **OSPROC-07** Windows' kernel32 is bound when the daemon starts its Windows reader (`Os.bind()`,
  from `osEmulators`), from the path of `koffi.node` the daemon gave when it started its OS: with
  no path, or a file that isn't there, Mabel stops as it starts the reader, naming the file
  (WINMEM-09), and never answers a process question empty. Nothing off Windows loads koffi, and
  one `koffi.node` is bound once.
- **OSPROC-08** Live, on Windows (gated: `MABEL_KOFFI_NODE`, the Windows CI job's run of
  WINMEM-11): a child process copied under an emulator's name is listed through `Os.processes`
  with this process as its parent, found by name, seen among this process's children, opened
  for reading, and, once it exits, no longer running; the same call on this process's own id, and
  on an ordinary program, is refused.
- **OSPROC-09** The daemon asks the OS how a disc's game is read (`Os.ownReader`), and names no OS
  to decide it: the lint rule refuses `'windows'` as it does `'win32'`.

- **OSPROC-10** One method opens a process's memory on both OSes: `openMemory(pid)` gives a
  `MemoryReader` (its regions, reads, whether the process runs, close) or a refusal. A Windows
  emulator's reader answers those the same way; what it has no source for (its program image's
  regions, symbol lookup, a range check) throws `OsUnsupportedError`, never an empty answer.
- **OSPROC-11** A refusal says why in terms every OS shares: `gone` (the process exited),
  `access-denied` (it runs with more rights, as administrator) or `failed`, with the OS's own code
  when it gave one. The daemon holds no Windows error number.
- **OSPROC-12** The running programs Mabel may open as emulators come from the OS
  (`emulators()`): on Windows by executable name and never Mabel itself (WINMEM-02); on Linux
  there is none, and it says so. The daemon names no executable.
- **OSPROC-13** Linux reads as before: a process opened through `openMemory` gives the same regions,
  reads, build id and symbols, and a process that can't be opened gives `failed`, where it gave
  null.
- **OSPROC-14** The daemon takes its OS as an explicit option: `runCli(os)` uses the OS it is
  given (`startGivenOs`: picked once, before `currentOs`, and `startOs` after it is refused), and with none
  picks the one its platform maps to. No environment variable or `NODE_ENV` chooses an OS (#181).
- **OSPROC-15** The demo OS (`tools/demo-os.ts`, id `demo`) reads no process: its process table is
  empty, nothing is running, and every read that needs a process (memory, command line, program
  path, environment, build id, sockets) throws `OsUnsupportedError` naming `demo`. It is not a
  platform folder under `os/`, and no `osFor` platform maps to it.
- **OSPROC-16** macOS stays unsupported for real use (decided 2026-12-18): `osFor('darwin')` still
  throws, a real start on darwin (no OS given) throws the same, and the bundle's real entry
  (`cli/main.ts`) gives no OS and contains no demo OS: the demo's code is in `dist/mabel-demo.mjs`
  only, which no package lists.
- **OSPROC-17** The demo session (`yarn demo`, `yarn ui:demo`) starts the demo daemon
  (`dist/mabel-demo.mjs`, built by `yarn build` from `tools/demo-daemon-main.ts`), so it runs
  where `osFor` refuses the platform (a Mac), and never starts the shipped bundle.
- **OSPROC-18** The look for a running game asks each program once: a program the look found to be
  nothing (no game, no notice, not refused) is not read again by the next looks while it runs, with
  the same start time, the same program file and the same switched-on sources (#1629: the look held
  Mabel for 531 to 4,162 ms on a busy machine). A look that meets it again reads two things of it,
  its start time and its program's link, where it read about eight before.
- **OSPROC-19** A program whose id was taken by another (a new start time), or that now runs another
  file (it started one in its place), is read in full again.
- **OSPROC-20** Nothing is kept for a program that ended: the next look drops every id the process
  table no longer lists, and a change of the switched-on or blocked sources asks every program again.
- **OSPROC-21** A program whose answer can change while it runs is never remembered: Wine's own
  programs (the game's PE is mapped into them after they start), an emulator (its game loads
  later), any program the look found something in, and any program whose memory map the look reads
  (OSPROC-22: the same test, so a custom Wine build or a program with a `.exe` in its arguments is
  asked again, and a game mapped at the second look is found).
- **OSPROC-22** The look reads a program's memory map, where Wine's Windows images show, only of a
  program that can hold one: a file or folder that names Wine or Proton, a Windows file (`.exe`),
  or a program whose arguments name one. A native program's map is not read (it was the largest
  part of a look, #1629).
- **OSPROC-23** A look finds what it found when every map was read: a native program, a game under
  Wine or Proton, and a Windows emulator's own file under Wine give the same plugin, or none, as
  before OSPROC-22.

## Security design (`.claude/rules/security-design.md`)

A process-reading API is what a hostile plugin would want. Plugins run in a sandbox and never
see `@mabelguide/sources`; the daemon calls this layer only from the code listed in `docs/os.md`.
What the Windows side exposes: the names and parent ids of processes (what Task Manager shows any
user; no process is opened), and the memory of a known emulator, read-only, as WINMEM-01 and 02
already allowed, and of a listed PC game the player has said yes to (WINGAME-07). It adds no way to read a command line, an environment or an arbitrary process's
memory on Windows: those throw (OSPROC-05).