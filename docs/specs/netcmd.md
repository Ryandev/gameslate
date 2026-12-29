# Reading a game through RetroArch's network commands

A PlayStation game in RetroArch is read through RetroArch's own command port (UDP,
`network_cmd_enable`) instead of the emulator's memory, with no launch wrapper and no
privileges. It was the first slice of #21 (the maintainer, 2026-12-16: a tester's Windows 10
laptop, Castlevania: Symphony of the Night in RetroArch, their phone as the second screen), steps
1 and 2 of the spike's build order (#20). The packs don't change.

**It is the macOS route now, not yet started there** (**Decided**, the maintainer, 2026-12-18):
Apple blocks reading another process's memory, so on macOS (#22, #20) these commands are the way
in. On Windows the daemon reads the emulator's memory directly and never starts this reader
(`windows-memory.md`, WINMEM-12), and the Windows setup no longer turns RetroArch's port on. On
Linux it starts only when a disc is named (NETCMD-11), which only the Windows setup did; Linux
reads games through the launch wrapper. The code and its tests stay for macOS.

What the spike measured (RetroArch 1.22.2, the 2025-11 cores, SotN US) and this design rests on:

- pcsx_rearmed maps main RAM at `0x0` for `READ_CORE_MEMORY`; Beetle PSX and SwanStation (2025-11)
  give no map, but answer `READ_CORE_RAM` with RAM at `0x0` (achievements off, no login).
- RetroArch answers every queued command in one go, once a frame. A reply is the bytes as
  three characters each in one datagram; RetroArch master caps a read at 16 KB.
- `READ_CORE_RAM` in 1.22.2 reads past the end of RAM (`READ_CORE_RAM 1ffff0 48` returned an ELF
  header from RetroArch's own memory). `GET_STATUS` crashes 1.22.2. `LOAD_CORE` loads any path.
  The port binds every interface with no authentication.
- **The whole 2 MB doesn't fit a frame.** The spike's 2 MB burst took ~110 ms in one frame on a
  quiet machine; measured again here under load (2026-12-16, load average 6) it took 270-455 ms,
  16-27 frames, so a whole-RAM copy can't be one frame's at 5 Hz. The SotN pack's own reads
  (38 KB) took 4 ms. So the snapshot is of what the plugin reads (NETCMD-07), not of all RAM.

## Criteria

### The client (`packages/sources/src/platforms/common/netcmd-*.ts`)

- **NETCMD-01** GameSlate sends RetroArch only `VERSION`, `READ_CORE_MEMORY` and `READ_CORE_RAM`.
  Any other command, `GET_STATUS` and every write among them, is refused before it's sent.
  _(#20; the spike: `GET_STATUS` crashes 1.22.2)_
- **NETCMD-02** It talks to this machine only: its socket is bound to `127.0.0.1` and sends to
  `127.0.0.1:<port>`. No setting names another host. _(#20)_
- **NETCMD-03** Every read lies inside the console's RAM (its offset plus its length at most RAM's
  size: a read ending on RAM's last byte is sent, one byte more is refused), is at most 16 KB, and
  doesn't cross a seam where the core's memory regions meet. A read that would is refused before
  it's sent. _(the spike: 1.22.2's `READ_CORE_RAM` reads past a region's end)_
- **NETCMD-04** A reply is used only when it comes from `127.0.0.1:<port>`, is in its place
  (replies come in the order asked, and name the command and address of the read in that place),
  and holds exactly the bytes asked, each as two hex digits. A reply from another port is dropped;
  a short, oversized or malformed one fails the burst, which is logged once and never decoded. A
  reply's text never reaches a message to a screen, a log line or a report. _(#20: replies are
  untrusted)_
- **NETCMD-05** A sample's reads go out as one burst, at most 256 KB of reply text (about 85 KB of
  RAM), and never more than half the receive buffer the system granted; a bigger read set fails
  the sample, logged as the plugin reading too much. A lost reply sends the whole burst again on a
  new socket, three tries at most. _(the spike: a 2 MB burst overflowed the receiving socket; the
  correctness review: a range asked again alone lands in a later frame)_
- **NETCMD-06** A sample is one frame's, as far as the plugin's own frame counter can say: the
  burst opens and closes with the plugin's first read of its last poll (its frame counter, for a
  pack sampled through the sdk's `seqlockSample`: every PS1 pack today), both sent with the rest,
  and when the two differ the copy is thrown away and fetched again. Each try has its own socket,
  bound before the last one is closed, so a late reply can't land in a later try. A first read
  that doesn't change every frame proves less; that is the limit of a counter the core doesn't
  choose. _(#20: frame-counter bracketing as the seqlock)_
- **NETCMD-07** The plugin reads synchronously, unchanged, from a frozen copy of the ranges it read
  in its last 25 polls (merged, in reads of 16 KB at most). A read the copy lacks returns nothing
  and joins the set; that poll's state is thrown away, and the whole set is fetched again in one
  burst before the poll runs again: up to 4 rounds, within 1 s, a sample. So a pointer chain is
  followed within a sample, and a poll's values all come from one copy. _(the measurement above)_

### The PlayStation (`packages/sources/src/platforms/psx/psx-netcmd.ts`)

- **NETCMD-08** A plugin reads PlayStation addresses as through `/proc` (one function serves
  both): KSEG0 (`0x80…`) or KSEG1 (`0xA0…`), sign-extended or not, masked with `0x1FFFFFFF` into
  the 2 MB of main RAM; anything else reads nothing.
- **NETCMD-09** RAM is read with `READ_CORE_MEMORY` at 0 when the core maps it, else with
  `READ_CORE_RAM` at 0, and only when RAM's first and last bytes and both sides of each seam
  answer (rcheevos splits the PlayStation's RAM at `0x10000`), so a core reporting less RAM is
  never read past its end. A core that answers neither is said to the player ("RetroArch's core
  gives GameSlate no PlayStation RAM"), never taken for "no game".
- **NETCMD-10** A game is read only once RetroArch's RAM holds the named disc's code where the
  BIOS puts it (its boot EXE's code at its load address, or the plugin's RAM anchor). That code is
  read again in every burst, and a sample whose copy doesn't hold it isn't decoded. RetroArch on
  its BIOS screen, or running another game, isn't read.

### The daemon (`packages/daemon/src/attach/netcmd-attach.ts`)

- **NETCMD-11** The daemon reads over network commands only when the player names the disc
  RetroArch runs (`GAMESLATE_DISC`; the old name `GAMESLATE_NETCMD_DISC` is still read, DISC-04), and never on Windows (WINMEM-12); without it nothing
  is sent to RetroArch's port. Until the player has allowed the disc's build only `VERSION` is sent, to
  know a RetroArch is there to ask about (SETTINGS-120). The
  port is `GAMESLATE_NETCMD_PORT`, RetroArch's 55355 by default; a value that isn't a port stops
  the daemon with its name.
- **NETCMD-12** The named disc is identified as a disc on an emulator's command line is: its
  build id, its plugin's pin (sha1), and an unverified revision said to the player.
- **NETCMD-13** When the player has allowed the game (SETTINGS-120) and a RetroArch answers and holds
  the disc's code, the game's plugin streams its
  state to every screen, one sample at a time, 200 ms after the last one ended.
- **NETCMD-14** When RetroArch's RAM stops holding the disc's code (another game, a reset to the
  BIOS) the game is reported stopped at once; when RetroArch stops answering, after three failed
  samples in a row. Then the daemon looks again.
- **NETCMD-15** It stays off while a launch wrapper is connected, so one game never has two
  readers. A wrapper connecting mid-stream stops it before the wrapper's first message is handled,
  without reporting the game stopped, and a sample still running then is dropped.
- **NETCMD-16** On Windows the daemon doesn't scan `/proc` (there is none), so no "couldn't check
  the running games" notice shows there.
- **NETCMD-17** Live (gated: `GAMESLATE_NETCMD_LIVE=1`): RetroArch with pcsx_rearmed running
  SotN streams a state the SotN plugin decoded, through the daemon's loop.
- **NETCMD-18** When it starts reading, the daemon checks where RetroArch's port listens
  (`/proc/net/udp` on Linux, `netstat` on Windows) and, when it listens beyond this machine, logs
  a warning that names the port and the fix. _(the security review: the port is the slice's
  biggest risk)_
- _NETCMD-19 (not built: it needs a notice channel on the screens, and the Settings work belongs
  with the tester's setup, #23) Settings shows NETCMD-18's warning while it holds._

## Security design (`.claude/rules/security-design.md`)

Nothing new leaves the PC. The table lists what crosses each new boundary.

| What | Controlled by | Goes to, through |
|---|---|---|
| The command word (`VERSION`, `READ_CORE_MEMORY`, `READ_CORE_RAM`) | the core (a closed list, NETCMD-01) | RetroArch on this machine, UDP to `127.0.0.1:<port>` (NETCMD-02) |
| A read's address and length | the plugin chooses the address (its reads), the core bounds both to RAM (NETCMD-03, 08) | same |
| RetroArch's read replies | whatever holds `127.0.0.1:<port>` (RetroArch, or another program or account on this machine), so untrusted | the plugin, as RAM bytes, after NETCMD-04's checks; never into a message |
| RetroArch's `VERSION` reply (asked before the player's yes, SETTINGS-120, and of a disc in a version not checked, SHELL-33) | the same | taken only in a version's form (`1.22.2`), never shown |
| A bad reply | the same | a local log line naming the read and the byte counts, never the reply's text; never in a report |
| The disc's path | the player (`GAMESLATE_DISC`, or its old name) | the daemon reads the disc to identify it; the screens see only its file name in a notice, as today |
| The port | the player (`GAMESLATE_NETCMD_PORT`) | nowhere |

- **Anything a plugin controls is hostile.** The plugin chooses which RAM addresses are asked
  for. They go only to `127.0.0.1`, are bounded to the console's 2 MB, and carry nothing off the
  machine; what comes back is the console's RAM, which the plugin can already read. What it
  can't reach: RetroArch's own memory (the bound in NETCMD-03 closes 1.22.2's overread), any
  other command, any other host.
- **The receiver may be the plugin's author**: no. The receiver is RetroArch on the same machine.
- **Reach, compared with `/proc`.** `/proc` reads only a process descended from a connected
  launch wrapper. Network commands reach whichever RetroArch holds the port on this machine, but
  only its emulated console's RAM, only after the disc's pin and its code in RAM match
  (NETCMD-10, 12), and only when the player named a disc (NETCMD-11) and allowed its game
  (SETTINGS-120).
- **The open port is RetroArch's**, and it's open to the network in 1.22.2: anyone on the Wi-Fi
  can read and write the game's RAM, crash RetroArch, load a core from a path (on Windows a
  `\\host\share` path), or read past RAM's end. GameSlate doesn't open it. The Windows setup
  used to turn it on behind firewall block rules; since 2026-12-18 it doesn't, and offers to put
  an earlier setup's change back (`windows.md`, WINDOWS-25). The daemon warns while the port
  listens beyond this machine (NETCMD-18). On Linux the route is for development: ChimeraOS has
  no firewall, and its games are read through the launch wrapper. **Before it starts on macOS**,
  the port's exposure there needs its own design (macOS's firewall filters by application, not
  port). Recorded in `docs/adversarial-review.md` M11.
- **Spoofing.** Another program or account on this PC holding the port (while RetroArch doesn't,
  or bound more narrowly than RetroArch's `0.0.0.0` on Windows) can feed made-up RAM. The plugin
  decodes it in its sandbox as untrusted input, and screens and the chat can show made-up state.
  Nothing leaves through it: GameSlate's requests carry only addresses.
- **A plugin that reads too much** can't stall the game: a sample's burst is capped (NETCMD-05)
  and its rounds and time bounded (NETCMD-07).
- **The Windows daemon** runs without the systemd unit's hardening (`ProtectHome`,
  `InaccessiblePaths`, the system-call filter), so a sandbox escape there has the player's files.
  Recorded as a residual risk in `docs/plugin-architecture.md`; accepted for one tester.

## Not in this slice

The Windows game folders and the tester zip with its setup script (spike steps 4 and 5: since
built, `docs/specs/windows.md`);
identification without a disc (a RAM fingerprint, step 3); other consoles (the client is shared,
`platforms/common/`, and a console opts in by giving its RAM's layout).

On Windows the daemon reads the emulator's memory directly (`windows-memory.md`, decided by the
maintainer 2026-12-18) and never starts these commands (WINMEM-12). macOS, where they are the
way in, isn't started: its daemon, its port's protection and its setup are #22.
