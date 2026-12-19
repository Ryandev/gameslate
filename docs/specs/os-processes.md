# The OS layer's process view (`Os.processes`)

What the core asks of an operating system about other processes, and what an OS that can't answer
says. Design: `docs/os.md` (#28, follow-up 5). Windows reads processes through kernel32
(`docs/specs/windows-memory.md`); these criteria are about the interface the daemon sees, so its
code names neither `/proc` nor kernel32.

## Decided

- **GameSlate supports Linux and Windows only** (the maintainer, 2026-12-18,
  `plugin-architecture.md`).
- **Only known emulators are opened on Windows** (WINMEM-02, 2026-12-18). The OS layer keeps that
  rule: asking it to open another program is refused before Windows is called.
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
- **OSPROC-04** On Windows `openProcessMemory(pid)` opens a known emulator for reading only, and
  gives Windows' error code when it refuses (the emulator runs as administrator, or exited between
  listing and opening). Any other program, and GameSlate's own process, is refused by throwing,
  before Windows is called.
- **OSPROC-05** What an OS can't do throws `OsUnsupportedError`, naming the OS, the operation and
  why. On Windows: another process's owner, program path, arguments, working directory,
  environment, parent-and-start-time record, build id, mapped PE images, memory file, a symbol
  reader and the UDP tables (each needs a process opened, or a Linux-only table; WINMEM-02 opens
  emulators only). On Linux: `openProcessMemory` (Linux reads a process through `openMemory`).
  Every operation of the interface is either answered or in this list: a new one fails the test
  until it is classified.
- **OSPROC-06** The daemon's Windows reader gets its emulators from the current OS's process view
  (listed by name, never itself, opened by id), and binds no kernel32 call of its own.
- **OSPROC-07** Windows' kernel32 is bound when the daemon starts its Windows reader (`Os.bind()`,
  from `osEmulators`), from the path of `koffi.node` the daemon gave when it started its OS: with
  no path, or a file that isn't there, GameSlate stops as it starts the reader, naming the file
  (WINMEM-09), and never answers a process question empty. Nothing off Windows loads koffi, and
  one `koffi.node` is bound once.
- **OSPROC-08** Live, on Windows (gated: `GAMESLATE_KOFFI_NODE`, the Windows CI job's run of
  WINMEM-11): a child process copied under an emulator's name is listed through `Os.processes`
  with this process as its parent, found by name, seen among this process's children, opened
  for reading, and, once it exits, no longer running; the same call on this process's own id, and
  on an ordinary program, is refused.
- **OSPROC-09** The daemon asks the OS how a disc's game is read (`Os.ownReader`), and names no OS
  to decide it: the lint rule refuses `'windows'` as it does `'win32'`.

## Security design (`.claude/rules/security-design.md`)

A process-reading API is what a hostile plugin would want. Plugins run in a sandbox and never
see `@gameslate/sources`; the daemon calls this layer only from the code listed in `docs/os.md`.
What the Windows side exposes: the names and parent ids of processes (what Task Manager shows any
user; no process is opened), and the memory of a known emulator, read-only, as WINMEM-01 and 02
already allowed. It adds no way to read a command line, an environment or an arbitrary process's
memory on Windows: those throw (OSPROC-05).
