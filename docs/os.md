# Operating systems: one folder per OS, one interface

**#28 (the maintainer chose a ticket over a design doc, 2026-12-13).** The layer is called **OS**,
because "platform" in the core already means a console (`docs/platforms.md`, the pattern this
follows). Windows work (#21) then never edits the Linux code.

**Decided (the maintainer, 2026-12-18): GameSlate supports Linux and Windows only; macOS is ruled out** (`plugin-architecture.md`), so there is no `macos/` folder and `osFor('darwin')` throws. **One exception (#181, OSPROC-14 to 17):** the demo daemon (`yarn demo`, `yarn ui:demo`) takes its OS as an explicit option, `tools/demo-os.ts`, which reads no process, because the demo feeds scripted state and attaches to no game; it is what lets the demo (and the `ui:demo` stamp) run on a Mac. It is given only by `tools/demo-daemon-main.ts` (`dist/gameslate-demo.mjs`, which no package lists); the shipped bundle's entry (`cli/main.ts`) gives none, and no environment variable or `NODE_ENV` chooses an OS.

## Layout

```
packages/sources/src/os/
  os.ts            the Os interface (OsProcesses: how another process is listed and read)
  current.ts       osFor(platform), currentOs(): the one place that maps Node's platform to an OS
  linux/           /proc: maps, mem, exe, cmdline, stat, environ, the UDP tables
  windows/         kernel32 (koffi): Toolhelp32, VirtualQueryEx, ReadProcessMemory, behind Os.processes; netstat
```

Consoles (`platforms/<console>/`) sit on top: they ask the OS layer for a process's memory
(`processesOf(currentOs())`) and never name `/proc`. The daemon picks nothing itself: it calls
`currentOs()` and uses what `Os` offers.

```ts
interface Os { id: 'linux' | 'windows'; processes: OsProcesses; network: OsNetwork; desktop: OsDesktop; dirs: OsDirs; ownReader; games? /* Windows: PC games */; bind() }
interface OsProcesses {
    list /* pid, parent, program name: the process table, opening none */, listPids, parentPid,
    isRunning, emulators /* programs GameSlate may open as emulators (Windows) */,
    ownerUid, exePath, commandLine, workingDirectory, environment, stat /* parent + start time */,
    executableBuildId, mappedPeExecutables /* Wine/Proton */, memoryFile,
    openMemory /* a MemoryReader over the process, or why the OS refused (both) */, udpSocketTables
}
```

Both OSes have a process view (`docs/specs/os-processes.md`, OSPROC-). What an OS can't answer
throws `OsUnsupportedError`, naming the OS, the operation and why; it never answers with nothing.
Windows answers `list`, `listPids`, `parentPid`, `isRunning`, `emulators` and `openMemory` (known
emulators only, WINMEM-02) and refuses the rest: they need a process opened, which GameSlate does
for emulators' memory, and for a listed PC game's after the player's yes, through `Os.games` (two
narrow openers: identify, then read one allowed run; `windows-games.md`). Linux answers all but `emulators` (an emulator is found by its command
line). One reader shape serves both: `openMemory` gives a `MemoryReader` or a refusal
(`gone`, `access-denied`, `failed`); a Windows emulator's reader refuses by name what it has no
source for (its image's regions, symbols, a range check). A test makes every operation either answered or on that list.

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
  `parseProcMaps`, the Wine PE scan, the `/proc` reads that `attach/process-match.ts`, `attach/launch-descent.ts`,
  `attach/direct-attach.ts`, `attach/launch-wrapper.ts`, `attach/unclaimed-console.ts`, `attach/netcmd-exposure.ts`, drive's
  `console-attach.ts` and the PS3 console each made themselves).
- The Windows memory modules (`windows-memory.ts`, `windows-kernel32.ts`, with their tests) moved to
  `os/windows/`.
- `attach/process-match.ts`, `attach/direct-attach.ts` and the others take their `/proc` facts from
  `processesOf(currentOs())`. Behaviour is unchanged: the same reads, the same errors.

## Remaining, each a follow-up named in #28

1. ~~**Where the daemon keeps things**~~ Done but for the pipe (`docs/specs/os-dirs.md`, OSDIR-01..06):
   `Os.dirs` answers the config, data and cache folders (the same on both OSes, where the installer
   put them), the runtime folder (Linux only), the IPC endpoint and the socket-path limit.
   `config/daemon-paths.ts`, `ipc-server.ts`, `server.ts` and `cli.ts` are off the debt list. Open for the
   maintainer: whether a Windows daemon listens for launch wrappers at all (a named pipe with an
   ACL, OSDIR-07..10; the spec's pick is no, WINMEM-12). Until answered, Windows has no endpoint.
2. ~~**Network**~~ Done (`docs/specs/os-network.md`, OSNET-): `Os.network` answers which adapters'
   addresses a phone is given, what the PC reports (`pcOs`) and the port-exposure probe (`/proc` on
   Linux, `netstat` by full path on Windows); `network/mdns.ts`, `network/network-access.ts` and `attach/netcmd-exposure.ts`
   are off the debt list.
3. ~~**Opening, starting and uninstalling**~~ Done (`docs/specs/os-desktop.md`,
   OSDESK-): `Os.desktop` answers the page opener, whether direct attach applies, the tray, the
   page's uninstaller and the path separator; `cli/commands.ts`, `config/running-copy.ts`,
   `tray/windows-tray.ts`, `cli/uninstall.ts` and `problems/daemon-problems.ts` are off the debt list.
4. **Folders** (`game-folders/game-folders.ts` in the daemon, the sdk's `game-folders.ts` and
   `host/asset-sandbox.ts`): the never-readable lists per OS and `O_NOFOLLOW`'s equivalent. The sdk
   is published, so this one needs a publish.
5. ~~**Windows behind `Os.processes`**~~ Done (#79, and one reader shape: `OSPROC-10` to `13`). The
   daemon's emulator reader (`attach/process-attach.ts`) names no kernel32 call, executable or Windows
   error number; `attach/own-readers.ts` asks `Os.ownReader`. Left: the tray (`tray/window.ts`, user32 and
   shell32 through `loadKoffi`) is not a process question; each Windows question takes a fresh
   Toolhelp snapshot, quadratic only for a launch wrapper, which is Linux only.
6. **drive** (`headless-emulator.ts`, `pc-host.ts`, `psx/*`, `common/ram-dump.ts`): still names
   `/proc` and GNU tools; developer tooling, not the daemon's path.
7. **Deploy and tools** (`deploy/*`, `deploy-chimeraos.mjs`, `pc.mjs`, `ui-check.mjs`): developer
   side, stay Linux until #23's tray and menu-bar apps replace them.

Not in scope here: building Windows support itself (#21). Tests that need `/proc` or GNU tools
fail on a Mac, which is unsupported (macOS findings on #28).

One behaviour note: off Linux, a launch wrapper's hello now logs a handler error where it was
skipped quietly; the outcome is the same (no descendants are read).
