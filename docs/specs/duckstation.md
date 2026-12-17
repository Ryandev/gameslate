# Reading a PlayStation game in DuckStation

A PlayStation game in DuckStation is read through DuckStation's own GDB server: a debugger port
it opens on this machine only, when the player turns it on. The same daemon reads it on Windows
and Linux, with no native code, no launch wrapper and no handle on DuckStation's process. It is
the next slice of #21 after RetroArch (`netcmd.md`): Castlevania: Symphony of the Night first,
DuckStation on Windows 11 (the maintainer, 2026-12-17: "yes install duckstation"). The packs
don't change.

## The route, and the ones not taken

What DuckStation offers (its source at the `latest` release, 2026-12-12, `src/core/gdb_server.cpp`,
`bus.cpp`; the release's `gdb_server.cpp` is master's):

- **The GDB server** (Settings → Advanced → Debugging, "Enable GDB Server"; `[Debug]
  EnableGDBServer`, port `GDBServerPort`, 2345 by default). It listens on `127.0.0.1` only,
  hard-coded (`SocketAddress::Parse(IPv4, "127.0.0.1", port)`), while a game runs. `m addr,len`
  reads up to 8 KB through the emulated bus; replies are hex. A client connecting **pauses** the
  game; `c` resumes it. Packets are handled on the emulator's own thread between frames, and while
  a client is connected DuckStation keeps handling them through the frame's wait, so a burst is
  answered within a frame or two. It is off under RetroAchievements' hardcore mode. **Chosen.**
- **Exported shared memory** (`[Hacks] ExportSharedMemory`): RAM as a named file mapping
  (`duckstation_<pid>`). Node can't open a Windows file mapping without native code. Not taken.
- **`ReadProcessMemory`** on DuckStation's process (PS1 RAM found by its boot code, as
  `/proc` does on Linux): needs native code (`OpenProcess`), and a handle on the whole process.
  Not taken.
- **PINE** (PCSX2's IPC): not in DuckStation's source today. **rcheevos**: no outside interface.

Measured on Windows 11 (2026-12-17, DuckStation `latest` from its release zip, sha256 checked,
SotN US): the server listened on `127.0.0.1:2345` only (`netstat`); ten 8 KB reads sent at once
came back in 2.6 ms, and 64 KB in 14-16 ms; after a connect and `c` the game ran on (RAM changed
between reads a second apart). The tester's zip, under its own Node, read SotN's title screen
through it (`phase: title`). The official Linux AppImage refuses to run extracted
(`APPIMAGE_EXTRACT_AND_RUN`), so it needs FUSE, which WSL lacks.

## Criteria

### The client (`packages/sources/src/platforms/psx/psx-gdb.ts`: DuckStation emulates only the PlayStation)

- **DUCK-01** GameSlate sends DuckStation only two packets: `m` (read memory) and `c` (continue).
  Any other packet (a write, a register, a breakpoint, a step, a query) is refused before it's
  sent. _(security: the GDB protocol can write RAM and registers)_
- **DUCK-02** It talks to this machine only: it connects to `127.0.0.1:<port>`. No setting names
  another host.
- **DUCK-03** Every `m` reads the PlayStation's 2 MB of main RAM at its KSEG0 address, start and
  end inside it (`0x80000000 <= address` and `address + length <= 0x80200000`), at most 8 KB
  (DuckStation's own limit); a longer read is sent as several inside the same range. No other
  alias of RAM (KUSEG `0x0…`, KSEG1 `0xA0…`, the mirrors past 2 MB) is asked for, and a read that
  would leave RAM is refused before it's sent, so the BIOS, the scratchpad and the hardware's
  registers (whose reads can have effects) are never asked for.
- **DUCK-04** A reply is used only when it is a whole packet (`$…#` and the right checksum), in
  its place (replies come in the order asked), and holds exactly the bytes asked as hex. The `+`
  DuckStation sends before each reply, and alone for `c`, is skipped; so is a stop notice (`S…`,
  `T…`: the player paused). `E00` alone says DuckStation couldn't read there. Anything else (a
  `-`, which says DuckStation couldn't parse a packet; `E01`, which says it refused one; a bad
  checksum; bytes outside a packet) fails the burst and drops the connection, since the stream
  can no longer be trusted to line up; it is logged without its text, never decoded, and never
  reaches a screen or a report.
- **DUCK-05** A burst keeps at most 32 KB of reply text unanswered (DuckStation closes a client
  whose replies overflow its 64 KB buffer), and is at most 256 KB of reply text in all; a bigger
  read set fails the sample, logged as the plugin reading too much. A burst not answered within
  1 s fails, but keeps the connection: the replies still owed are counted and skipped when they
  come, as replies come in order. Those owed replies count toward the 32 KB until they come.
- **DUCK-06** One connection is kept while it lasts. Right after connecting (which pauses the
  game) GameSlate sends `c` once, so the game runs on; it never sends `c` again on that
  connection, so a pause the player makes later stays while it lasts. A new connection is made
  only after the last one closed or was dropped (DUCK-04), 1.2 s after the last connect at the
  soonest, the wait doubling with each connection dropped without a burst answered in between, up
  to 60 s. The game's own failures (a timeout, a torn copy, a missed read) never drop it. A wait
  after a dropped connection is said on the screens with the drop's reason (counts and packets,
  never the reply's text); closing the reader ends a connect still under way.
- **DUCK-07** A sample is one frame's and the plugin reads a frozen copy, as NETCMD-06 and
  NETCMD-07 say: the same snapshot, bracket and read set. NETCMD-05 and 06's new socket for each
  try doesn't apply: a try goes over the same connection (DUCK-06), whose replies come in order.

### The PlayStation (`packages/sources/src/platforms/psx/psx-netcmd.ts`)

- **DUCK-08** A plugin reads PlayStation addresses as through RetroArch (NETCMD-08), and a game is
  read only once DuckStation's RAM holds the named disc's code (NETCMD-10), read again in every
  burst. DuckStation on its BIOS screen, or running another game, isn't read.

### The daemon (`packages/daemon/src/netcmd-attach.ts`)

- **DUCK-09** `GAMESLATE_NETCMD_EMULATOR=duckstation` reads the named disc
  (`GAMESLATE_NETCMD_DISC`) through DuckStation's GDB server, on `GAMESLATE_NETCMD_PORT` or 2345.
  Unset, or `retroarch`, reads through RetroArch as before; any other value stops the daemon
  naming the variable.
- **DUCK-10** While it reads DuckStation, the daemon's log lines and the player's notices name
  DuckStation and its GDB server, never RetroArch; streaming, stopping and handing over to a launch
  wrapper are NETCMD-13, 14 and 15's.
- **DUCK-11** When it starts reading, the daemon checks where DuckStation's port listens (TCP:
  `/proc/net/tcp` and `tcp6` on Linux, a listener told by its state; IPv4 and IPv6 `netstat.exe` from `%SystemRoot%\System32` on Windows, by its full
  path, with no shell, a listener told by its foreign address, since the state is in Windows' own
  language) and, when it listens beyond this machine, logs a warning that names the
  port. It sees only where something listens, not that it's DuckStation, which binds loopback in
  its own code: defence in depth.
- **DUCK-12** Live (gated: `GAMESLATE_DUCKSTATION_LIVE=1`): DuckStation running SotN with its GDB
  server on streams a state the SotN plugin decoded, through the daemon's loop.
- _DUCK-13 (not built: it waits for the tester's setup changes, #23) `Setup-GameSlate.ps1`
  offers to turn on DuckStation's GDB server, with a yes, saying what it does; the README says
  how to turn it on by hand._

## Security design (`.claude/rules/security-design.md`)

Nothing new leaves the PC. The table lists what crosses each new boundary.

| What | Controlled by | Goes to, through |
|---|---|---|
| The packet kind (`m`, `c`) | the core (a closed list, DUCK-01) | DuckStation on this machine, TCP to `127.0.0.1:<port>` (DUCK-02) |
| A read's address and length | the plugin chooses the address (its reads); the core bounds both to main RAM (DUCK-03, NETCMD-08) | same |
| The connect itself (it pauses the game, and arms DuckStation's resume when the last client leaves) | the core: at most as DUCK-06 allows; a plugin can't cause one (its reads can only fail a sample, which keeps the connection) | same |
| When `c` is sent | the core: once, right after its own connect (DUCK-06). It also resumes a game another debugger client (the player's own GDB) has stopped | same |
| DuckStation's replies, so the RAM the plugin decodes | whatever holds `127.0.0.1:<port>` (DuckStation, or another program or account on this machine), and the RAM's contents whoever can write it (the game; any local program; a web page, through the port: below), so untrusted | the plugin, as RAM bytes, after DUCK-04's checks; never into a message. What the plugin decodes reaches screens and, with chat on, the AI prompt, as for any route |
| A bad reply | the same | a local log line naming the read and the byte counts, never the reply's text; never in a report |
| The disc's path | the player (`GAMESLATE_NETCMD_DISC`) | the daemon reads the disc to identify it (NETCMD-12); screens see only its file name |
| The emulator and port | the player (`GAMESLATE_NETCMD_EMULATOR`, `GAMESLATE_NETCMD_PORT`) | nowhere |

**The reach into another process.** None by handle: GameSlate opens no process, asks for no
rights (`PROCESS_VM_READ` or any other), and reads no memory of DuckStation's own. It asks
DuckStation's debugger, over loopback TCP, for bytes of the emulated console's main RAM, and
DuckStation reads them through its emulated bus. The client's closed list (DUCK-01) and bound
(DUCK-03) are what keep it to PS1 RAM: the protocol itself could write RAM and registers, set
breakpoints and read the BIOS or I/O registers.

- **Anything a plugin controls is hostile.** The plugin chooses which RAM addresses are asked for.
  They go only to `127.0.0.1`, are bounded to the console's 2 MB, and carry nothing off the
  machine; what comes back is the console's RAM, which the plugin can already read. What it can't
  reach: DuckStation's memory, the BIOS, the console's hardware registers, any write, any other
  host. It can't choose when `c` goes: the core connects, and a plugin's reads can't drop the
  connection (a too-big read set is refused before it's sent; a slow or torn burst fails only
  the sample, DUCK-05, 06). So it can't undo the player's pause, nor make the game stutter by
  reconnecting.
- **The receiver may be the plugin's author**: no. The receiver is DuckStation on the same machine.
- **Reach, compared with `/proc` and RetroArch.** Like RetroArch's network commands: whichever
  program holds the port on this machine, only its emulated console's main RAM, only after the
  disc's pin and its code in RAM match (DUCK-08, NETCMD-12), and only when the player named a
  disc and the emulator (DUCK-09).
- **The open port is DuckStation's**, off by default; the player turns it on. It listens on
  loopback only (DUCK-11 warns if a build ever binds wider), so nobody on the Wi-Fi reaches it.
  While it's on, it has no authentication:
  - Any program and any other signed-in account on this PC can read and change the game, set
    breakpoints, or pause it. A program running as the player could already read DuckStation's
    memory with `ReadProcessMemory`; another account couldn't, so this widens what another local
    account can do to the game.
  - **A web page can write to it.** A browser can't open a raw socket, but a page can post an
    HTTP body to `127.0.0.1:2345`, and DuckStation's parser skips what isn't a packet and acts on
    what is: a write (`M`), the registers and program counter (`G`, `P`), a breakpoint, a pause
    (a lone `\x03` byte). With the program counter, a page runs its own code in the emulated
    console, which can write the memory card, and DuckStation saves the card to a file on the PC:
    the player's PlayStation saves can be overwritten. A page can't read anything back (the
    replies aren't HTTP, so no origin rule lets a script see them). Chrome's local-network
    blocking stops this; a browser without it doesn't. RetroArch's commands are UDP, which no page
    can send, so this is new with this route.
  - A page (or program) that writes RAM chooses what the plugin decodes, and that reaches the
    screens and, with chat on, the AI prompt. Most of a pack's state is its catalogue's own words
    chosen by ids, counts and flags, but a pack that copies text out of RAM (a character's name)
    would carry a page's words into the prompt, and the chat doesn't mark game state as untrusted
    today. Open: `docs/adversarial-review.md` M13.
  - So the README (DUCK-13) says it plainly: while DuckStation's GDB server is on, any web page you
    visit in a browser without local-network blocking can change the running game and its memory
    card; turn it off when you're not using GameSlate. Recorded in `docs/adversarial-review.md`
    as a risk the player takes by turning the port on; the tester's setup doesn't turn it on until
    the maintainer accepts it (DUCK-13).
- **Spoofing.** Another program holding the port can feed made-up RAM: while DuckStation doesn't
  hold it, and on Windows even while it does (DuckStation's listening socket takes
  `SO_REUSEADDR`, not `SO_EXCLUSIVEADDRUSE`, so a second program can bind the same address and
  take GameSlate's connection), and it can pass the disc's code through (DUCK-08 proves the game,
  not the program).
  The plugin decodes it in its sandbox as untrusted input; screens and the chat can show made-up
  state. Nothing leaves through it: GameSlate's packets carry only addresses.
- **Pause and resume.** Connecting pauses the game (DuckStation's choice) and `c` resumes it at
  once. If the player had DuckStation paused at that moment, it resumes; DuckStation also resumes
  a game when its last client disconnects if it was running when that client connected, so the
  daemon quitting, or dropping the connection (DUCK-04), while the player has paused resumes the
  game. Both are DuckStation's rules; DUCK-06 keeps connects to one per DuckStation session in
  normal running, and backs off when DuckStation keeps sending what isn't asked.
- **A plugin that reads too much** can't stall the game: a burst is capped (DUCK-05) and a
  sample's rounds and time bounded (NETCMD-07).

## Not in this slice

The setup script and README (DUCK-13); `ReadProcessMemory` or shared memory (native code: the
maintainer's call, a new dependency); other consoles in DuckStation (it emulates only the
PlayStation).
