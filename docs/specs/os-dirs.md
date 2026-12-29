# The OS layer's folders and IPC endpoint (`Os.dirs`)

Where the daemon keeps its files and where `gameslate run` launch wrappers reach it, per OS.
Design: `docs/os.md` (#28, follow-up 1). Today `config/daemon-paths.ts` names the runtime folder with
`platform === 'linux'`, `ipc-server.ts` holds the socket-path limit per platform, and `server.ts`
skips the IPC with `process.platform !== 'win32'`; all three are on the daemon's OS-name debt
(`OS_NAME_DEBT`). This spec moves those answers into the OS folders, so the daemon asks and names
no OS. **OSDIR-01 to 06 are built** (the maintainer has not answered the question below; the code
takes its "no" branch, the spec's pick, and builds no pipe). **OSDIR-07 to 10 stay italic: not
built, waiting on the question.**

## Decided

What the record already settles, quoted; nothing here is asked again.

- **GameSlate supports Linux and Windows only** (the maintainer, 2026-12-18,
  `plugin-architecture.md`): no macOS runtime folder (`/tmp/gameslate-<uid>` is only what the code
  falls back to for a platform that isn't Linux, and goes with the platform check), no 104-byte
  socket limit.
- **Windows data stays where the installer and uninstaller already put it, so there is nothing to
  migrate.** Shipped and in the criteria: `INSTALLER-08` names "`%USERPROFILE%\.config\gameslate`,
  `.local\share\gameslate`, `.cache\gameslate`" as the data the uninstaller asks about;
  `UNINSTALL-10`: "The data folders the page names and the uninstaller deletes are one list
  (`~\.config\gameslate`, `~\.local\share\gameslate`, `~\.cache\gameslate`)", held by a test over
  `DATA_FOLDERS` (`uninstall.ts`) and `GameSlate.iss`'s `DelTree`s; `WINDOWS-07` makes the same
  three never readable by a plugin; `Setup-GameSlate.ps1` writes its record to
  `%USERPROFILE%\.config\gameslate\windows-setup.json`. `%APPDATA%` and `%LOCALAPPDATA%` hold no
  GameSlate data (the install itself is `%LOCALAPPDATA%\Programs\GameSlate`, INSTALLER-01). The
  ticket's wording "config and data folders (`%APPDATA%`)" is older than all of this. Moving them
  would orphan a tester's map builds and certificate authority and need those four places
  changed together, for no gain the record asks for. So the config, data and cache folders are
  the same on both OSes: `<home>/.config/gameslate`, `<home>/.local/share/gameslate`,
  `<home>/.cache/gameslate`.
- **Windows reads games with the process reader only** (WINMEM-12, the maintainer, 2026-12-18):
  "on Windows the process reader only … GameSlate sends nothing to, and listens on nothing at,
  UDP 55355". Nothing in the record gives Windows a launch wrapper; `windows-installer.md` says
  "elsewhere the launch wrapper names the game", `os.md` says a launch wrapper "is Linux only".
- **The runtime folder holds only the socket** (`UNINSTALL-10`), so it is off the data list.
- **A failed start is said, never silent** (`.claude/rules/fail-loud.md`, #41): a socket path
  past the limit stops the start naming the limit and `GAMESLATE_SOCK`.

## Open: one question

**Q. Should a Windows daemon listen for launch wrappers at all (a named pipe), now?**

- *What it is.* On Linux the daemon listens on a Unix socket in the runtime folder and
  `gameslate run -- <game>` streams the game's state to it (`ipc-server.ts`). On Windows the
  daemon does not listen (`server.ts` skips `ipc.start()`) and `gameslate run` is not offered:
  games are read by the process reader (WINMEM-12).
- *What happens now.* Nothing is wrong: the tester's laptop works without it. The only effect is
  that the daemon's code names `win32` to skip it, which this spec must remove from the debt one
  way or the other.
- *If yes (build the pipe).* The spec's `OSDIR-07..10` become built: a named pipe with the ACL
  below, a client in `gameslate run` for Windows, and a Windows live test. Costs a security
  surface (the pipe) that the process reader doesn't have, and a second way to read a game the
  record hasn't asked for (a wrapper on Windows reads nothing the process reader can't).
- *If no (the endpoint is "none" on Windows).* `OSDIR-07..10` stay unbuilt; the OS answers "no
  endpoint" and says why (`OsUnsupportedError`-style), `gameslate run` on Windows says
  "launch wrappers are Linux only" and exits, the daemon starts no IPC there, and no pipe exists
  to attack. If a later reason appears (a wrapper that names the game, the "game worked out from
  the running emulator" step that `windows-memory.md` lists as next), the pipe spec is already
  written.
- *My pick:* **no, not now.** The record chose the process reader as Windows' one reader, and
  asks nothing a pipe would answer. The security section is written so the pipe is a
  decision rather than a rediscovery.

## Criteria

OSDIR-01 to 06 are built (#28 item 1): `Os.dirs` (`os/linux/linux-dirs.ts`,
`os/windows/windows-dirs.ts`), asked by `config/daemon-paths.ts`. OSDIR-07 to 10 are not built.

### The folders

- **OSDIR-01** The daemon gets its folders from the current OS
  (`Os.dirs`) and names no OS to choose them: `config/daemon-paths.ts` has no `platform` input, and
  drops off `OS_NAME_DEBT` when item 1 is built.
- **OSDIR-02** On both OSes the config, data and cache folders are
  `<home>/.config/gameslate`, `<home>/.local/share/gameslate` and `<home>/.cache/gameslate`, the
  list `DATA_FOLDERS` holds; a test fails if the OS layer names a folder GameSlate keeps under
  the home folder outside it (UNINSTALL-10 stays true and untouched).
- **OSDIR-03** On Linux the runtime folder is `$XDG_RUNTIME_DIR` or
  `/run/user/<uid>` (the systemd unit's RuntimeDirectory), made owner-only (0700), as now. Windows
  has no runtime folder: it answers "none", and the daemon makes no folder there. A system with
  no uid (Windows) never gets `1000` made up for a path.
- **OSDIR-04** Every path the daemon writes stays inside the folders the
  systemd unit lists as writable (Linux, `daemon-paths.test.ts`), whatever the OS layer says.

### The IPC endpoint

- **OSDIR-05** The OS names the daemon's IPC endpoint: a Unix socket path
  (Linux: `<runtime>/gameslate.sock`, `GAMESLATE_SOCK` overriding), a named pipe (Windows, if
  the question above is answered yes), or none, said with why. The daemon starts the IPC when
  there is an endpoint and names no OS to decide.
- **OSDIR-06** A socket path past the OS's limit (108 bytes, the NUL
  included, on Linux) stops the start naming the path, the limit and `GAMESLATE_SOCK`, as
  `socketPathProblem` does now (#41). The 104-byte macOS branch is deleted with macOS. A pipe's
  name has no folder, so no length question but Windows' 256-character name limit.
- _OSDIR-07 (not built: waits on the question) The Windows pipe is named for the user it
  serves, `\\.\pipe\gameslate-<user SID>`, and carries a descriptor that grants access to that
  user's SID and `SYSTEM` only, with no entry for `Everyone`, `Authenticated Users`, `Users`,
  `ANONYMOUS LOGON` or the network (below)._
- _OSDIR-08 (not built: waits on the question) The daemon creates the pipe as the first
  instance of its name (`FILE_FLAG_FIRST_PIPE_INSTANCE`) and refuses remote clients; if the
  name is already taken by another process, the start fails naming it and who owns it, and never
  listens on a second instance of someone else's pipe._
- _OSDIR-09 (not built: waits on the question) A wrapper connects to the pipe only after
  checking that the process serving it is the daemon's account (the server process's SID is its
  own) and connects with `SECURITY_IDENTIFICATION`, so a squatting server cannot act as the
  player._
- _OSDIR-10 (not built: waits on the question) Live, on Windows (gated like OSPROC-08): the
  pipe's effective DACL, read back from the running daemon, holds the entries OSDIR-07 allows and
  no others; a client under another account (the CI runner's second user, or a restricted
  token) is refused._

## Security: a Windows named pipe

Written whatever the answer is, so that "yes" starts from here (`.claude/rules/security-design.md`).
Fields that cross the pipe, as on the Unix socket: a wrapper's `bridge:hello` (its pid), its
game state (JSON lines, at most `MAX_IPC_LINE_CHARS`) and its problem records. The core controls
the framing, the wrapper the content; **a plugin controls none of it** and has no pipe
(plugins run in a sandbox with no sockets). What the daemon does with a pid sent here: reads that
process's memory. A hostile writer to the pipe therefore reaches the process reader.

| Surface | Who controls it | What decides |
|---|---|---|
| **Who may connect (the ACL)** | the descriptor the daemon sets | Windows' default for a named pipe grants full control to SYSTEM, Administrators and the creator, and **read to Everyone and the anonymous account** (Microsoft's documentation of the default descriptor). That is not the Unix socket's 0600 in a 0700 folder: left alone it is wider. OSDIR-07 replaces it. A Node `net` pipe listens with the default, so setting the DACL needs a call Node doesn't make (through koffi, `SetSecurityInfo` on the handle, or a `SECURITY_ATTRIBUTES` at creation); **measured first, not assumed** (OSDIR-10 reads it back live). Where it can't be set, the pipe is not offered: fail loud, never default. |
| **Squatting** (another process creates the name first, so the wrapper streams to it) | any program of the player's account, or a lower-rights one racing the daemon at login | OSDIR-08: first instance only; OSDIR-09: the wrapper checks the server's SID. A per-user name stops a name collision between accounts, not an attacker. |
| **Impersonation** (the server acts as its client) | the server | OSDIR-09: `SECURITY_IDENTIFICATION`: the server can learn who the wrapper is but not act as them. |
| **Remote clients** (SMB reaches `\\host\pipe\...`) | the network | OSDIR-08: refuse remote clients, so the pipe is local only, as the Unix socket is. |
| **Same account, other process** | any program the player runs | Not stopped, as on Linux (any program of the player's can write the socket): the pid a wrapper sends is the player's own process, and the process reader only opens emulators by name, and a listed PC game after the player's yes, anyway (WINMEM-02, WINGAME-01). The pipe adds no reach beyond what the process reader already has. |
| **Elevation** | the player | The daemon is never elevated (INSTALLER-05, WINMEM-07). The descriptor names the user and SYSTEM only; an `Administrators` entry is not added, so an elevated process of another account gets no access it lacks as that account. |
| **Remains in the file system** | | The Unix socket is a file in a 0700 folder; the pipe is not a file, so the uninstaller (UNINSTALL-10) has nothing to remove and a crash leaves no stale endpoint. |

Nothing here sends data off the PC: the pipe is local, as the socket is.

## Built with the "no" branch

`config/daemon-paths.ts`, `ipc-server.ts`, `server.ts` and `cli.ts` are off `OS_NAME_DEBT`
(`tests/os-lint.test.ts`, OSDIR-01). On Windows `ipcEndpoint` is `none`, with why, so the daemon
listens on nothing (as before) and `gameslate run` now says "launch wrappers are Linux only" and
exits 2, where it used to spawn the game and fail to reach a daemon. A Linux system with neither
`XDG_RUNTIME_DIR` nor a uid throws, naming both; macOS's `/tmp/gameslate-<uid>` and 104-byte limit
went with macOS.

## Not in this slice

The Windows pipe (OSDIR-07 to 10) and any change to the installer's or uninstaller's folders (none is needed).
