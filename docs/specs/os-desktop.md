# The OS layer's desktop view (`Os.desktop`)

What differs per OS about the desktop around the daemon, behind the `Os` interface so the daemon
names no OS (`docs/os.md`, #28 follow-up 3). `cli/commands.ts`, `config/running-copy.ts`,
`tray/windows-tray.ts`, `uninstall.ts` and `problems/daemon-problems.ts` asked `process.platform`; they now ask
`currentOs().desktop`. Behaviour is unchanged.

## Decided

- **GameSlate supports Linux and Windows only** (the maintainer, 2026-12-18,
  `plugin-architecture.md`).
- **The page opens with `explorer.exe` on Windows, `xdg-open` on Linux** and never a URL from a
  plugin or the network (WINDOWS-13, NETWORK-11).
- **Direct attach scans `/proc`, so only Linux** (NETCMD-16); Windows reads games by the process
  reader (WINMEM-12).
- **The tray is the tester's Windows build only** (`windows-tray.md`, TRAY-).
- **Uninstalling from the page is Windows only** (`uninstall.md`: "On Linux and macOS ... 'Uninstalling
  from this page isn't offered on this computer yet.'").

## Criteria

- **OSDESK-01** Each OS names the program that opens a page: `explorer.exe` on Windows, by its full
  path under `SystemRoot` (a bare name is looked for in the app's folder first; no `SystemRoot`
  is an error), `xdg-open` on Linux; the daemon names neither.
- **OSDESK-02** The daemon scans for games itself (direct attach) where the OS has a `/proc`:
  Linux yes, Windows no (NETCMD-16 holds the behaviour).
- **OSDESK-03** The tray starts only where the OS has one: Windows yes, Linux no.
- **OSDESK-04** The page offers the uninstaller only where the OS has one (Windows), and shows
  paths with the OS's separator. Which program path is a GameSlate bundle, and its install
  folder, is the OS's to say (`installFolderOf`), not `uninstall.ts`'s.
- **OSDESK-05** A problem report names the OS as Node does (`linux x64`, `win32 x64`), as before.
- **OSDESK-06** `cli/commands.ts`, `config/running-copy.ts`, `tray/windows-tray.ts`, `uninstall.ts` and
  `problems/daemon-problems.ts` name no OS: they are off `OS_NAME_DEBT`.
- **OSDESK-07** Which install the running program is, and its uninstaller, is the OS's to say
  (`desktop.findInstall`): Windows reads Inno's `unins<NNN>.dat` records beside the bundle and
  takes the one naming GameSlate's AppId (`windows-install.ts`; behaviour as UNINSTALL-03 and 09);
  Linux says `unsupported` and reads no folder. `uninstall.ts` holds no Inno record format or
  AppId. (The uninstaller's command-line flags, `uninstallArgs`, are still there: see below.)
- **OSDESK-08** Each OS says whether the session has a screen a browser could open a page on
  (`desktop.hasScreen`): never in an SSH session (`SSH_CONNECTION` or `SSH_TTY`, whatever
  `DISPLAY` says); on Linux also a `DISPLAY` or `WAYLAND_DISPLAY`, and not gaming mode (a
  gamescope session); on Windows any other session (PAIRING-52).
- **OSDESK-09** Each OS says whether GameSlate runs with more rights than the player
  (`desktop.elevated`): on Linux root, `sudo` or `pkexec`; on Windows an elevated token, asked of
  `fltmc.exe` by its full path under `SystemRoot` (PAIRING-58).

## Not in this slice

`uninstallArgs` (`/VERYSILENT …`, Inno's flags) and `startDetached` still sit in `uninstall.ts`: the
next piece of #100 is an `OsDesktop.uninstallArgs(keepData)`.

`cli.ts` still names an OS where it gives `daemonPaths` the platform (follow-up 1, `os-dirs.md`),
so it stays on the debt list; moving the tray's own code into `os/windows/`; the browser's
uninstall for Linux.
