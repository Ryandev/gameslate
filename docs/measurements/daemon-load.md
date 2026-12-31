# The daemon's memory and processor load

Ticket #339. Figures only: no limit is set and nothing is fixed here. The maintainer's ask
(2026-12-31): measure first, and talk about whether the core stays on Node with numbers in hand.
The one earlier data point: the service on the gaming PC held about 480 MB after 77 minutes with
no game running.

**Taken: 2026-12-31, on the dev iMac only.** macOS (Darwin 22.6.0), x64, 4 cores, Node v24.21.0
(the docs name 24.5.0; this machine's `node` is newer), the build of this checkout's `main`
with the 14 pinned plugins fetched by `yarn build`.

**Not measured, and why**

- **A played game.** The iMac has no game and no emulator, and the measuring script starts the
  daemon with game attach off (`MABEL_DIRECT_ATTACH=0`), so no reader ran and no page was
  connected. The cost of a live reader, of the 5 Hz state stream, of the views a pack computes per
  state, and of connected phones is **unknown** here.
- **A map build.** A build needs the player's game files (the extractors read them), and no
  fixture build runs offline: `tools/fixtures/doom-freedoom` is a finished map for the demo, not
  an input for an extractor, and the Freedoom extractor check needs a WAD this machine doesn't
  have (`MABEL_FREEDOOM1_WAD`). Asset code runs in a worker with its own QuickJS sandbox (cap
  1 GiB, `packages/sdk/src/host/asset-sandbox-core.ts:24`), so a build is where a large peak would
  come from; it is **not** in the figures below.
- **Linux, the PC, the shipped bundle (`dist/mabel.mjs`).** Everything here is the demo's entry
  (`dist/mabel-demo.mjs`: the same daemon on a demo OS layer), on macOS. The PC's 480 MB can't be
  explained by these figures alone: take them on the PC (runsheet at the end).
- **Windows**, and runs longer than 10 minutes (the PC's 77 minutes).

## How each figure was taken

`tools/measure-daemon.mjs` (pure parts tested in `tests/measure-daemon.test.ts`). It starts the
daemon as a child it owns, with a throwaway `HOME` in a temp folder, a port the system gives, a
temp socket, game attach off, the built web app, and a plugins folder it fills with copies of the
built plugins asked for. It never touches the player's folders, reads no game file, and stops only
its own child, by its pid. A preloaded probe (`tools/measure-daemon-probe.mjs`) answers each sample
over the child's IPC with the daemon's own `process.memoryUsage()` and `process.cpuUsage()`; `ps -o
rss=,vsz=,time= -p <pid>` is read beside it (the two RSS columns agree).

**Own memory** is what the 100 MB target counts: the pages only this process holds, `Private_Clean` +
`Private_Dirty` from `/proc/<pid>/smaps_rollup`, read by the tool from outside. It leaves out pages shared with
other processes and memory a module has set aside but never touched. Only Linux has it: on macOS and Windows the
table's column says "n/a (not measured on this OS)", and the run says so. The tool also prints the V8 heap by
space (`new_space`, `old_space`, `code_space`, `large_object_space`: size and used) and the exact node flags
(`--node-args`) it ran with, in the table and in `--json`. The figures below were taken before this column
existed, so they are RSS only.

| Table | Command |
|---|---|
| 1, 2 and 4 (idle, then packs) | `node tools/measure-daemon.mjs --minutes 10 --interval 60 --packs --after-minutes 3` |
| 1 (no plugins) | `node tools/measure-daemon.mjs --minutes 10 --interval 60 --plugins none` |
| 3 (each plugin alone) | `node tools/measure-daemon.mjs --each-plugin` (one run per plugin: a start-up sample, one 20 s later, then its packs) |

`start` is the first sample once `/healthz` answers and 5 s have passed. "Packs" is
`GET /api/packs/<game>` for every game of the loaded plugins (66), once each, with no pairing
asked (the route answered 200 for each). All sizes are MB. One run each: no repeats, so the second
decimal means nothing.

## 1. Idle: 14 plugins against none

| | start | 60 s on | after 10 min | change over the 10 min |
|---|---|---|---|---|
| RSS, 14 plugins | 530.8 | 394.0 | 394.2 | +0.2 |
| RSS, no plugins | 94.7 | 78.1 | 78.7 | +0.6 |
| heapUsed, 14 plugins | 85.0 | 83.9 | 84.3 | |
| heapUsed, no plugins | 22.8 | 16.1 | 17.0 | |
| external, 14 plugins | 296.5 | 296.5 | 296.5 | 0 |
| external, no plugins | 24.6 | 24.6 | 24.6 | 0 |
| heapTotal, 14 plugins | 214.4 | 86.4 | 86.4 | |
| CPU seconds used, 14 plugins | 12.9 | 13.3 | 14.4 | 1.1 in 540 s (about 0.2 % of a core) |
| CPU seconds used, no plugins | 0.4 | 0.6 | 1.5 | 0.9 in 540 s (about 0.17 % of a core) |

- **Start-up peaks, then settles.** With 14 plugins the process reaches about 530 MB, and falls to 394 MB
  within a minute (the V8 heap total drops from 214 to 86 MB); it takes 13 CPU seconds to start. With
  no plugins: 95 MB, then 78 MB, 0.4 CPU seconds.
- **Flat at idle.** No growth to see in 10 minutes (+0.2 MB). That says nothing about hours: a leak of
  a few MB an hour would not show.
- **The plugins don't change the idle CPU** (0.2 % against 0.17 % of a core); what polls, polls with or
  without them.

## 2. What the 66 packs cost (14 plugins, after 10 idle minutes)

| | RSS | heapUsed | external | arrayBuffers |
|---|---|---|---|---|
| before the requests | 394.2 | 84.3 | 296.5 | 1.3 |
| right after 66 `GET /api/packs/<game>` | 399.6 | 85.6 | 300.0 | 4.8 |
| 3 minutes later | 398.9 | 84.8 | 299.6 | 4.4 |

About **+5 MB** for every pack asked once (the gzipped bodies kept per game,
`packages/daemon/src/http/pack-routes.ts:10`, and the pack answers kept per game,
`packages/daemon/src/pack/pack-views.ts:31`). A pack's cost is small; the plugins' cost is in loading them.

## 3. What each plugin costs alone

One plugin in the folder, nothing else. "Settled" is 20 s after start. "Over none" subtracts the
no-plugin run's 78 MB.

| plugin | games | RSS at start | RSS settled | over none | external | after its packs |
|---|---|---|---|---|---|---|
| (none) | 0 | 94.7 | 78.1 | | 24.6 | |
| timesplitters-2 | 1 | 135.3 | 116.2 | +38 | 58.4 | 116.3 |
| hollow-knight | 1 | 151.3 | 116.6 | +38 | 58.4 | 116.9 |
| idtech1 | 1 | 144.7 | 119.9 | +42 | 58.4 | 120.2 |
| blasphemous | 1 | 156.7 | 122.3 | +44 | 58.4 | 122.9 |
| xbox360 | 1 | 148.3 | 122.3 | +44 | 58.4 | 122.6 |
| perfect-dark | 1 | 144.8 | 122.2 | +44 | 58.4 | 122.1 |
| ps3 | 1 | 158.6 | 124.6 | +46 | 65.1 | 127.3 |
| dreamcast | 1 | 160.4 | 125.0 | +47 | 58.4 | 125.5 |
| twilight-princess | 1 | 161.3 | 125.9 | +48 | 58.4 | 126.7 |
| snes | 4 | 179.2 | 129.1 | +51 | 65.1 | 130.7 |
| shipofharkinian | 2 | 210.8 | 136.2 | +58 | 67.5 | 137.2 |
| gamecube | 7 | 216.7 | 143.2 | +65 | 69.6 | 141.3 |
| n64 | 28 | 220.7 | 150.6 | +72 | 79.7 | 144.7 |
| ps1 | 16 | 290.2 | 170.0 | +92 | 92.3 | 171.3 |

- The first plugin brings the **QuickJS WebAssembly module** shared by all: `external` goes from 24.6 to 58.4 MB
  at once, whichever plugin it is (about +34 MB). That is memory **set aside**, not memory used: on Linux the
  gaming PC showed about 2 MB of the first 16 used in the process's own memory (Private_Clean + Private_Dirty,
  below). The iMac's RSS counts set-aside pages as resident, so its figures overstate what a Linux process
  holds. Each plugin after the first adds less: 14 together settle at
  394 MB (+316), not 14 times the +38 to +92 above.
- The three biggest alone are ps1 (+92), n64 (+72) and gamecube (+65); the one-game plugins sit between +38 and +48.
- Each plugin's start-up peak is far over its settled size (ps1: 290 against 170), so a machine short of
  memory feels the start-up, not the idle.

## 4. Where the 394 MB goes (14 plugins, settled, no game, no page)

Ranked by what the Node counters say; they overlap, so they don't add up to the RSS.

| Rank | What | MB | Source |
|---|---|---|---|
| 1 | **WebAssembly memory outside the V8 heap** (`external`), mostly set aside rather than used: the QuickJS module and one runtime per loaded plugin (14 live sandboxes), each capped at 32 MiB (`packages/sdk/src/host/sandbox-limits.ts:4`) | 296.5, of which 24.6 is there with no plugin | Tables 1 and 3 |
| 2 | **The V8 heap**: the plugins' packs as the daemon holds them (catalogues, maps, guides) plus the daemon's own objects | 84.3 used, 86.4 total; 16 used with no plugins | Table 1 |
| 3 | **The rest of the process**: the Node binary, the daemon's code, other native memory | about 12 to 35 | RSS minus the two above (the no-plugin run: 78 − 18 − 25) |
| 4 | **Packs asked for** (gzip bodies and answers) | +5 | Table 2 |

Nothing here measures the time a plugin's sandbox holds more than it did at the start (a pack's views run on each
live state); a played game may move rank 1 and 2. **Whether the 296 MB are all resident**, or are mostly
reserved WebAssembly memory a plugin never touches, is not shown by the iMac's figures (macOS counts set-aside
pages in RSS). Own memory on Linux answers it: the gaming PC's first measurement found about 2 MB of the first
16 used. Run the tool there for the real total (`MEMORY-02`).

## Long-lived holders with no bound, by reading

Read, not run. "No bound" means nothing in the code evicts or caps it while the process lives; most are small
and keyed by something that is itself bounded. Listed from the likeliest to grow.

| File:line | What | Keyed by | Why it can grow |
|---|---|---|---|
| `packages/daemon/src/pack/image-hashes.ts:85` (`known`), `:86` (`failureSaid`), `:87` (`failedAt`) | the sha1 of each console image seen | path + size + mtime | A changed file has a new key (`:64`, `:103`) and the old one stays; nothing deletes (no `delete` or `clear` in the file). One entry per image per change |
| `packages/daemon/src/game-folders/running-folders.ts:159` (`loggedRefusals`) | each refusal line already logged | the whole log line, with the candidate's path and the reason | A set of strings that never shrinks; new text for each new candidate path |
| `packages/daemon/src/game-folders/running-folders.ts:168` (`noted`) | the notes last logged | game id | Bounded by the games; one string each |
| `packages/daemon/src/http/pack-routes.ts:10` (`zipped`) | the gzipped body of each game's latest pack | game id | Bounded by the games (66 here, about 3.5 MB measured); replaced, never cleared, so it also outlives a plugin that is removed |
| `packages/daemon/src/pack/pack-views.ts:31` (`answers`), `:36` (`labelsReported`) | each game's pack, asked once | game id | Bounded by the games, and a reload makes a new catalogue; this is the pack data of rank 2 |
| `packages/daemon/src/attach/never-read.ts:15` (`logged`), `packages/daemon/src/attach/path-refused.ts:32` (`unreadableSaid`) | what was said once | a program name / an error code | Small, but process-wide and never cleared |
| `packages/sources/src/mono/mono-memory.ts:26` (`names`), `packages/sources/src/mono/mono-class-path.ts:17` (`outers`) | names and outer classes read from a Unity game | address | Per reader; no cap in the file. Their lifetime is the reader's, which I did not trace |
| `packages/daemon/src/http/storage-routes.ts:70` (`kept`) | the last storage answer | home folder + assets folder | One key in practice; cleared on a delete of maps |

Bounded, for the record (by reading): `code-positions.ts:70` (4 maps), `disc-search.ts:313` (`MAX_KNOWN`, then
cleared), `psx-process.ts:118` (evicts the oldest), `pairing/store.ts:449` (throttles evict the oldest),
`ws-limits.ts:180` (per address, deleted at zero), the websocket sessions' queues (`http/ws-session.ts:97,118`:
a screen with too many bytes unread is cut off), `program-attach.ts:249-252` (dropped when the pid is gone),
`consent-desk.ts` (deleted per game), `mono-reader.ts:103` (`MONO_LIMITS.queries`), `problem-log.ts:101`
(deleted with the record at `:221`, and the log is capped per source).

## What these figures answer, and don't

- **Answer:** the daemon with all pinned plugins and no game idles at about 394 MB and 0.2 % of a core on this
  machine, flat over 10 minutes; about three quarters of that is the plugins' WebAssembly sandboxes, one runtime
  each; with no plugins it is 78 MB. A start-up peaks near 530 MB (seen at about 18 s) and takes 13 CPU seconds.
- **Don't answer:** the cost of a game being read, of connected pages, of a map build, of hours of running, or
  of Linux. Whether Node is the reason for the number is not shown by any of this: the sandboxes are WebAssembly
  and would cost the same under another host.

## Runsheet for the gaming PC

Taken on the PC, as a developer, with no game running first. The script starts its own daemon on a free port in a
temp `HOME`, so the PC's `mabel.service` and the player's folders are untouched; stop nothing. Check first that
no game is the player's: `ssh "$MABEL_PC" .local/bin/gs-game running` should say `player: none | agent: none`.

1. Build here, then copy what the script needs (the shipped bundle, the built web app, the plugins, the tools)
   to a folder of its own on the PC (never the runner's, never the player's):
   `yarn build`, then `ssh "$MABEL_PC" mkdir -p mabel-measure` and
   `scp -r dist packages/web/dist tools "${MABEL_PC}:mabel-measure/"` (keep the layout: the script finds
   `dist/plugins` and `packages/web/dist` beside `tools/`: copy `packages/web/dist` to
   `mabel-measure/packages/web/dist`).
2. Idle, 14 plugins, then the packs, 10 minutes (the shipped bundle, Linux):
   `ssh "$MABEL_PC" "cd mabel-measure && timeout 1500 node tools/measure-daemon.mjs --bundle dist/mabel.mjs --minutes 10 --packs --after-minutes 3 --json idle-all.json"`
3. The same with no plugins: `--bundle dist/mabel.mjs --minutes 10 --plugins none --json idle-none.json`. And each
   plugin alone: `node tools/measure-daemon.mjs --each-plugin --bundle dist/mabel.mjs`.
4. **What the script can't do: the same service the player runs.** For the real `mabel.service` at 77 minutes, with
   and without a game, read its pid and ask `ps`: `ssh "$MABEL_PC" 'systemctl --user show -p MainPID --value mabel.service'`,
   then `ssh "$MABEL_PC" ps -o rss=,vsz=,time= -p <that pid>` every minute. That gives RSS and CPU only, not the
   heap split. A heap split of the live service, and the cost of a played game, need a flag that attaches the measured
   daemon to a game (`MABEL_DIRECT_ATTACH`, the launch wrapper): not built; ask first.
5. Copy `idle-all.json`, `idle-none.json` back and add them to this file as a second machine, with the date,
   the node version (`ssh "$MABEL_PC" node -v`), the cores (`nproc`) and the command lines used.
