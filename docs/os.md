# Operating systems: one folder per OS, one interface

**#28 (the maintainer chose a ticket over a design doc, 2026-12-13).** The layer is called **OS**,
because "platform" in the core already means a console (`docs/platforms.md`, the pattern this
follows). Windows work (#21) then never edits the Linux code.

**Decided (the maintainer, 2026-12-18): GameSlate supports Linux and Windows only; macOS is ruled out** (`plugin-architecture.md`), so there is no `macos/` folder and `osFor('darwin')` throws.

## Layout

```
packages/sources/src/os/
  os.ts            the Os interface (OsProcesses: how another process is listed and read)
  current.ts       osFor(platform), currentOs(): the one place that maps Node's platform to an OS
  linux/           /proc: maps, mem, exe, cmdline, stat, environ, the UDP tables
  windows/         kernel32 (koffi): Toolhelp32, VirtualQueryEx, ReadProcessMemory, behind Os.processes
```

Consoles (`platforms/<console>/`) sit on top: they ask the OS layer for a process's memory
(`processesOf(currentOs())`) and never name `/proc`. The daemon picks nothing itself: it calls
`currentOs()` and uses what `Os` offers.

```ts
interface Os { id: 'linux' | 'windows'; processes: OsProcesses; ownReader; bind() }
interface OsProcesses {
    list /* pid, parent, program name: the process table, opening none */, listPids, parentPid,
    isRunning, openProcessMemory /* a known emulator's memory, read-only (Windows) */,
    ownerUid, exePath, commandLine, workingDirectory, environment, stat /* parent + start time */,
    executableBuildId, mappedPeExecutables /* Wine/Proton */, memoryFile,
    openMemory /* a MemoryReader over the process (Linux) */, udpSocketTables
}
```

Both OSes have a process view (`docs/specs/os-processes.md`, OSPROC-). What an OS can't answer
throws `OsUnsupportedError`, naming the OS, the operation and why; it never answers with nothing.
Windows answers `list`, `listPids`, `parentPid`, `isRunning` and `openProcessMemory` (known
emulators only, WINMEM-02) and refuses the rest: they need a process opened, which GameSlate does
for emulators' memory only. Linux answers all but `openProcessMemory` (it reads through
`openMemory`). A test makes every operation either answered or on that list.

`startOs({ koffiPath })` picks the OS once at start (the daemon gives Windows the path of
`koffi.node`, bound on first use); `currentOs()` after. `findProcesses` and `childrenOf` search
`list()`, the same on both. Tests that drive the Linux paths with a fake `/proc` pin the OS
(`currentOs: () => actual.osFor('linux')`), so they pass on any machine.

## How it stays safe to extend

ESLint (`eslint.config.mjs`, `tests/os-lint.test.ts` proves each rule fires):

- Nothing outside `os/` imports an OS's folder (`@gameslate/sources` still re-exports the Windows
  koffi loader, which the tray binds). Tests may.
- An OS's folder never imports another's, nor the package's barrels, statically or with `import()`.
- Only `os/linux/` names `/proc`: the daemon, the generic sources, every console and the other OS
  folders are refused a string or template holding it.
- The daemon names no OS (`process.platform`, `'win32'`, `'linux'`) except the files on
  `OS_NAME_DEBT`. The list only shrinks: a test fails for a file on it that no longer names one, and
  a new file never joins it.

## Landed (#28, step 1 and 2)

- The Linux process code moved out of `memory.ts` into `os/linux/` (`LinuxProcMemoryReader`,
  `parseProcMaps`, the Wine PE scan, the `/proc` reads that `process-match.ts`, `launch-descent.ts`,
  `direct-attach.ts`, `launch-wrapper.ts`, `unclaimed-console.ts`, `netcmd-exposure.ts`, drive's
  `console-attach.ts` and the PS3 console each made themselves).
- The Windows memory modules (`windows-memory.ts`, `windows-kernel32.ts`, with their tests) moved to
  `os/windows/`.
- `process-match.ts`, `direct-attach.ts` and the others take their `/proc` facts from
  `processesOf(currentOs())`. Behaviour is unchanged: the same reads, the same errors.

## Remaining, each a follow-up named in #28

1. **Where the daemon keeps things** (`daemon-paths.ts`, `ipc-server.ts`, `server.ts`): the
   runtime folder, the IPC endpoint (Unix socket or named pipe), config and data folders
   (`%APPDATA%`), and the socket-path limit per OS.
2. **Network** (`mdns.ts`, `network-access.ts`, `netcmd-exposure.ts`): which adapters count, the
   `pcOs` the switch reports, and the port-exposure probe (`netstat` on Windows).
3. **Opening, starting and uninstalling** (`cli-commands.ts`, `cli.ts`, `running-copy.ts`,
   `windows-tray.ts`, `uninstall.ts`, `daemon-problems.ts`, `own-readers.ts`): the program that opens
   a page, whether direct attach applies, the tray, how a copy is removed.
4. **Folders** (`game-folders.ts` in the daemon, the sdk's `game-folders.ts` and
   `host/asset-sandbox.ts`): the never-readable lists per OS and `O_NOFOLLOW`'s equivalent. The sdk
   is published, so this one needs a publish.
5. **Windows behind `Os.processes`**, mostly done: the daemon's emulator reader (`process-attach.ts`)
   gets its processes from the current OS and binds no kernel32 call, and `own-readers.ts` left
   `OS_NAME_DEBT` by asking `Os.ownReader`, not by renaming the check. Not done:
   - `process-attach.ts` still takes `isEmulatorExecutable` and Windows' error codes from the
     Windows module through the barrel, so `osEmulators` uses Windows' `.exe` list and would find
     nothing on Linux (it only runs on Windows).
   - The tray (`tray-window.ts`, user32 and shell32 through `loadKoffi`) is not a process question.
   - The Windows reader is `ProcessMemory` (regions and reads), not a `MemoryReader`, so
     `openMemory` is refused on Windows and `openProcessMemory` on Linux until one reader shape
     serves both.
   - Each Windows question takes a fresh Toolhelp snapshot: fine for the one reader that asks,
     quadratic if a launch wrapper ever ran there (it doesn't; it is Linux only).
6. **drive** (`headless-emulator.ts`, `pc-host.ts`, `psx/*`, `common/ram-dump.ts`): still names
   `/proc` and GNU tools; developer tooling, not the daemon's path.
7. **Deploy and tools** (`deploy/*`, `deploy-chimeraos.mjs`, `pc.mjs`, `ui-check.mjs`): developer
   side, stay Linux until #23's tray and menu-bar apps replace them.

Not in scope here: building Windows support itself (#21). Tests that need `/proc` or GNU tools
fail on a Mac, which is unsupported (macOS findings on #28).

One behaviour note: off Linux, a launch wrapper's hello now logs a handler error where it was
skipped quietly; the outcome is the same (no descendants are read).
