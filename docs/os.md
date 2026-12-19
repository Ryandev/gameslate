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
  windows/         kernel32 (koffi): Toolhelp32, VirtualQueryEx, ReadProcessMemory
```

Consoles (`platforms/<console>/`) sit on top: they ask the OS layer for a process's memory
(`processesOf(currentOs())`) and never name `/proc`. The daemon picks nothing itself: it calls
`currentOs()` and uses what `Os` offers.

```ts
interface Os { id: 'linux'; processes: OsProcesses } | { id: 'windows'; processes: null }
interface OsProcesses {
    listPids, ownerUid, isRunning, commandLine, exePath, workingDirectory, environment,
    stat /* parent + start time, for descent from a launch wrapper */, parentPid,
    executableBuildId, mappedPeExecutables /* Wine/Proton */, memoryFile,
    openMemory /* a MemoryReader over the process */, udpSocketTables
}
```

`Os` is a union, so "Linux has a process table" is a compile-time fact; Windows' `processes` is
`null` until its kernel32 reader sits behind the interface, and `processesOf(os)` throws, naming
the OS, for a caller that needs one (a launch wrapper off Linux is refused, not skipped). Tests that drive the Linux paths with a fake `/proc` pin the OS
(`currentOs: () => actual.osFor('linux')`), so they pass on any machine.

## How it stays safe to extend

ESLint (`eslint.config.mjs`, `tests/os-lint.test.ts` proves each rule fires):

- Nothing outside `os/` imports an OS's folder (`@gameslate/sources` re-exports what the daemon
  binds directly, the Windows readers, until they sit behind `Os`). Tests may.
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
5. **Windows behind `Os.processes`**: list and open processes through the interface, so
   `process-attach.ts` and `tray-window.ts` stop binding kernel32 directly and the barrel stops
   re-exporting the Windows modules.
6. **drive** (`headless-emulator.ts`, `pc-host.ts`, `psx/*`, `common/ram-dump.ts`): still names
   `/proc` and GNU tools; developer tooling, not the daemon's path.
7. **Deploy and tools** (`deploy/*`, `deploy-chimeraos.mjs`, `pc.mjs`, `ui-check.mjs`): developer
   side, stay Linux until #23's tray and menu-bar apps replace them.

Not in scope here: building Windows support itself (#21). Tests that need `/proc` or GNU tools
fail on a Mac, which is unsupported (macOS findings on #28).

One behaviour note: off Linux, a launch wrapper's hello now logs a handler error where it was
skipped quietly; the outcome is the same (no descendants are read).
