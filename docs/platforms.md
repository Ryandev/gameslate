# Platforms: one folder per console, one interface

**Decided (the maintainer, 2026-12-11): "sounds fine, also that platforms should not edit each
others platform code, maybe a utils folder for common logic too".** PS1 landed first in today's
shape ("land it first"), so the steps below move both consoles.

The maintainer, 2026-12-11: "we need a discussion around splitting logic per platform instead of
just src/n64.ts [so] we have a structure and it's clear how to add/extend without breaking
existing code".

The OS layer (Linux, Windows, macOS) is the same split one level down: `docs/os.md`.

## What stays as decided

The core keeps **platform shims** (decided 2026-11-28, `plugin-architecture.md` § Platforms): a
plugin is sandboxed and can't open a process or a file, so the core finds where an emulated
console's RAM sits inside the emulator and translates the plugin's console addresses. Games stay
in plugins. This proposal is only about how the shims are laid out in the core.

## The problem today

The N64 is a special case written into shared code, not a plugged-in platform:

| Where | What names the N64 |
|---|---|
| `packages/sources/src/` | `n64.ts`, `n64-search.ts`, `n64-process.ts`, `n64-live-copy.ts`, `n64-video.ts` beside the generic `memory.ts`, `elf.ts`, `pe.ts` |
| `packages/daemon/src/attach/process-match.ts` | `matchN64Rom`, an `n64Rom` field on every match |
| `attach/direct-attach.ts`, `attach/launch-wrapper.ts` | pass `n64Rom` into `openPluginSession`; the launcher hint `n64-mabel` |
| `packages/sdk/src/plugin/contract.ts` | `N64RamAnchor` as `BuildSupport.ramAnchor` |
| `packages/drive/src/drive.ts` | the `peek` path |

Adding the PS1 (Gemini's branch `psx-core`) had to edit every row: a `psxDisc` field threaded
beside `n64Rom` through matching, both attach paths and session opening, `launchThroughMabel`
grown from a boolean to `boolean | 'n64' | 'psx'`, and the shared `memory.ts` and N64 search
changed to fit the PS1's mirrored RAM. A third console would add a third field to each, and any
of those edits can break the N64 games.

## Proposal

### Layout

```
packages/sources/src/
  memory.ts, elf.ts, pe.ts, …       generic: process memory, executables
  platforms/
    platform.ts                     the Platform interface, the list of platforms
    platform-contract.test.ts       one test every platform passes
    common/                         what more than one console uses: the background RAM
                                    search, the live-copy picker, shared-mapping (rw-s)
                                    collapse, boot-code anchors
    n64/                            today's n64*.ts, moved, plus its fakes and tests
    psx/                            today's psx*.ts
```

### The interface

As built (`platforms/platform.ts`). The proposal had `Platform<Image>` with
`attach(mem, image, build)`; a list of platforms over different image types can't be typed
without a cast, so `identify` returns the image with its own methods and its platform, and the
platform's file access is given when it's created (`createN64Platform({ readHead, readBytes })`,
`createPsxPlatform({ discFs, readBytes })`) instead of on each call. `Platform<I>` keeps the
image's own type for a caller holding one platform (`Platform<N64Image>` gives `.rom`).

```ts
interface Platform<I extends ConsoleImage = ConsoleImage> {
    id: string;                         /* "n64", "psx" */
    label: string;                      /* "Nintendo 64", for notices */
    launcherHint?: string;              /* "for ChimeraOS's N64 launcher, use ~/.local/bin/n64-mabel" */
    /** the game an emulator was started with, from its arguments; null when none is this
     *  platform's; throws, naming the file, when one is there but can't be read */
    identify(args: readonly string[]): I | null;
}
interface ConsoleImage {
    platform: Platform;                 /* the platform that read it */
    buildId: string;
    path: string;
    /** with the bytes its plugin's BuildSupport.ramAnchor names, read from its file; throws */
    withRamAnchor(anchor: N64RamAnchor): this;
    /** "SLUS-01041 (buildId … not in verified offset table)" when a plugin knows another build */
    unverifiedRevision(verifiedBuildIds: readonly string[]): string | null;
    /** the console's RAM as a GameMemory the plugin reads with console addresses; null while the
     *  search runs; throws (naming why) when it can't be pinned */
    attach(mem: ProcessMemory, commandLine: readonly string[], search: RamSearch): ConsoleMemory | null;
}
```

- `attach/process-match.ts` loops over the platforms list instead of naming one: a match is
  `{ plugin, console?: ConsoleImage }` (the image carries its platform, so the two can't
  mismatch), one field however many consoles there are. A platform that can't read its file
  doesn't stop the others: a later verified match wins, else its detail is said.
- `openPluginSession` calls `match.console.attach(…)`. The daemon never names a console.
- **Two entry points.** `@mabelguide/sources` has the generic modules, `platforms/common/`, the
  interface and `PLATFORMS`; each console's own modules are `@mabelguide/sources/consoles/<id>`
  (`consoles/n64`, `consoles/psx`), for `drive` and tests, and `@mabelguide/sources/consoles` has
  them all (for the daemon's tests and drive's commands). ESLint refuses every consoles entry in
  `packages/daemon/src` outside tests.
- The notice uses `platform.launcherHint`; `launchThroughMabel` loses its flag.
- `BuildSupport.ramAnchor` becomes per-platform data the sdk types by platform
  (`{ platform: 'n64', romOffset, ramAddress }`), so a PS1 anchor can't be given to the N64 shim.
  **Not done:** it is an sdk change, which needs a publish; steps 1-3 left the sdk alone and
  `ramAnchor` keeps the `N64RamAnchor` shape (for the PS1 its `romOffset` is into the boot EXE).

### How it stays safe to extend

- **A platform never imports or edits another platform's folder.** What two consoles share moves
  to `common/` first, in its own commit, with its own tests; a console's folder imports only
  `common/`, the generic sources (`memory.ts`) and the sdk. Lint rules enforce it
  (`@typescript-eslint/no-restricted-imports`, built from the folders on disk): `platforms/<a>/`
  may not import `platforms/<b>/` (statically or with `import()`), the package's barrels, or the
  `PLATFORMS` value (the interface's types stay allowed); the generic sources and `common/` may
  not import a console's folder. `tests/platform-lint.test.ts` checks the rules fire. Why: adding the PS1
  edited the N64's search and live-copy code to fit it (2026-12-11), which could have broken
  every N64 game.
- **A new console's verification route is written first**: its row in `memory-offsets.md`
  (`packages/sdk/template/claude/rules/` and the core's `.claude/rules/`, word for word), agreed
  by the maintainer. Until then no plugin for it ships anything above `attract_only` or
  `unit_only` as verified.
- **Adding a console touches only `platforms/<id>/` and one line in the list.** If it needs more,
  the interface is missing something: extend it, with a test, as the pack boundary does.
  Two of the daemon's attach tests also list every platform, so that none is forgotten:
  `EMULATOR_NAMES` in `path-refused.test.ts`, a name for each of its programs, and the platform
  rows and ids in `process-match.test.ts`. Both fail until the new one is added.
- **The contract test** runs every platform against a fake emulator: identifies its own image and
  no other platform's, attaches to RAM placed at a random offset, refuses an ambiguous or missing
  match loudly. A new platform gets these for free.
- **A lint rule** like the game-id one: no console names (each folder's name plus the aliases
  in `CONSOLE_ALIASES`, `eslint.config.mjs`: a new console adds its other names there) in the
  daemon, the generic sources or `common/` (`drive`, which drives emulators, and tests are
  exempt).
- **Generic code changes for one console get their own commit and the N64 checks**: the shared
  `memory.ts` change on `psx-core` (rw-s mirrors) is that kind.

## Steps, each through check and review

1. Add `platforms/platform.ts` and `common/`: move the shared search, live-copy picker and
   mapping collapse out of `n64-search.ts` / `n64-live-copy.ts` into `common/`, no behaviour
   change. **Done** (`29d457b`): `common/` holds `ram-search.ts` (the worker search,
   `MemorySearches`), `live-copy.ts`, `code-search.ts` (the synchronous search, `distinctBases`:
   the `rw-s` alias collapse, `oneBase`), `ram-locator.ts` (the attach loop both consoles ran,
   `locateRam`, `RAM_NOT_FOUND_MS`), `console-memory.ts` (the shared types) and `crc32.ts`. Each
   console still judges its own hits (osMemSize for the N64, cached PS-X EXE copies for the PS1).
   One unification: the N64's search now checks word alignment on the address, as the PS1's and
   the worker's did, not on the offset into its 16 MB chunk; the same for every mapping, as
   `/proc` mappings start page-aligned.
2. Move the N64 files into `platforms/n64/` and the PS1 files into `platforms/psx/`, each behind
   the interface, no behaviour change (the N64 tests and a TAS replay prove it). **Done**
   (`c2e22cb`), with `platform-contract.test.ts` (brought forward from step 3, as it tests what
   this step added). Proved 2026-12-11 by Gopher64 + Dr. Mario 64's attract demo, `drive peek`
   of 7 addresses (osTvType, osMemSize, boot and code words) identical from main's and the
   branch's builds, twice (before and after the review fixes).
3. Switch the daemon to the platforms list; delete the `n64Rom` and `psxDisc` fields; add both
   lint rules (no console names outside `platforms/`, no platform importing another). **Done**
   (`19389b3`). The console-name rule covers `packages/daemon/src` and the generic
   `packages/sources/src/*.ts`, outside tests and import paths.
4. Then `drive`. **Done** (branch `drive-psx`): `console-attach.ts` identifies the command line
   through `PLATFORMS` and attaches through the image, as the daemon does; drive's code moved
   into `packages/drive/src/n64/` (BizHawk, movies, the RetroArch N64 replay, N64 cheat leads,
   pokes and presses), `common/` (attach, RetroArch's network commands and RetroPad, X11 input,
   the snapshot series, `find`, cheat lines and their report) and `psx/` (PS1
   attract runs in RetroArch with pcsx_rearmed's HLE BIOS, PS1 GameShark lists); the commands
   stay in `src/*.ts`, and look a console up in one table (`DriveConsole`, `drive-consoles.ts`:
   its attract, its cheat lists, how its series reads, the flags it takes); a console with no
   entry is refused by name. ESLint, from the same folder lists, keeps drive's console folders
   importing only their own console's sources (`@mabelguide/sources/consoles/<id>`), never each
   other or the commands, and `common/` from importing a console's folder or sources or naming
   a console; dynamic `import()`s too, in tests as well (`tests/platform-lint.test.ts`). What
   only one console uses stays in its folder until a second needs it (the Windows host and run
   files, the N64's `READ_CORE_MEMORY` swap, its `rdram.bin`, which `common/` reads only as an
   old format the N64 names). A snapshot's RAM says how it reads (`ram.json`), so `find` and
   `codes` work on either console's series (`docs/emulator-driving.md`, "PS1").
5. Review fixes (2026-12-11, `8f97f8f`): the consoles entry point and the wider lint rules above, the image
   carrying its platform, `matchConsole` going on past an unreadable file, the N64's own guard
   against `rw-s` collapse (in `liveRdramBases`, with a test), `LiveCopyPicker`'s sample size
   given by each console, and the code search resuming one byte after a misaligned match, as
   the worker does.

## Settled in the discussion

- The unit is the console, with emulator quirks inside its folder (the PS1's mirrors).
- PS1 landed before the restructure (`bbd7b54`); steps 1-3 move it with the N64.

## Verifying a PS1 address

**Decided 2026-12-13 (the maintainer):** the PS1 row in `.claude/rules/memory-offsets.md` (the
sdk template's copy is the source plugin repos get). A TAS replay in BizHawk on a BIOS dumped
from the maintainer's own console where TASVideos has a movie for the build, `drive attract`
where it hasn't; the proposal it came from is in this file's git history.

## PlayStation 3 (RPCS3)

**Decided (the maintainer, 2026-12-14, #34): the easiest route first**: read RPCS3's memory
directly through `/proc`, with no RPCS3 config change (PINE, which needs RPCS3's IPC server on,
comes later, to make it easier for the player). `platforms/ps3/`:

- **Which game** (`ps3-platform.ts`): the `EBOOT.BIN` in a `USRDIR` on RPCS3's command line
  (`deploy/ps3-mabel` starts `rpcs3 --no-gui <game>/PS3_GAME/USRDIR/EBOOT.BIN`), and the
  `PARAM.SFO` beside that `USRDIR` (`param-sfo.ts`). The build id is its `TITLE_ID` and
  `APP_VER` (`BLES00932.01.00`); the image's sha1 is the `EBOOT.BIN`'s. The id comes from the
  file, never from memory: RPCS3's heap holds about 136 copies of it. The `EBOOT.BIN` must
  start as an executable does (`SCE\0`, or `\x7fELF` decrypted). A game with an update
  installed (a `PARAM.SFO` in `dev_hdd0/game/<TITLE_ID>/`, dev_hdd0 found through RPCS3's
  `vfs.yml`, which EmuDeck points elsewhere) is refused: RPCS3 boots the update's executable,
  so the disc's files would name a version that isn't running (`rpcs3-folders.ts`). Not yet
  handled: identifying an updated game, and a game started from its folder rather than its
  `EBOOT.BIN`.
- **Its memory** (`ps3-memory.ts`): RPCS3 reserves the 32-bit guest at a 4 GiB-aligned address
  (usually 0x3_0000_0000, stepping up 4 GiB when that's taken) and maps it again, writable,
  4 GiB above. The game's PPU executable is at guest 0x10000, so the base is found by its ELF
  header (`7f454c4602020166`) at a 4 GiB step + 0x10000 in shared memory, never assumed; the pair
  4 GiB apart must be one memfd at one offset. Reads go through the writable view, big-endian,
  bounded to the 32-bit guest; an unallocated page reads as nothing. RPCS3 maps pages as the game
  allocates them, so `ConsoleMemory.refreshMappings` reads the mappings again
  (`ProcessMemory.refreshMappings`).
- **Which process**: the one holding the guest is `AppRun.wrapped`, a child of the AppImage's
  runtime; both carry the game on their command line, and only the first finds its memory.
- **No plugin yet** (mabelguide-ps3#1): a game no plugin reads stays quiet in the app, as on
  every console. The launch log (`~/.local/share/mabel/ps3-launch.log`, on while `DEBUG`
  names `mabel:*`) says what the core made of it (`attach/unclaimed-console.ts`, any console): the
  game's build id, and whether its RAM was found. For an N64 or PS1 game that means one
  background RAM search at launch, as a plugin's would.
- **Not decided yet**: the PS3's row in `memory-offsets.md` (the verification route). Until the
  maintainer agrees one, no PS3 plugin ships anything above `attract_only` or `unit_only`.

## GameCube (RetroArch's Dolphin core)

**#34, 2026-12-14**: the first step reads RetroArch's Dolphin core (ChimeraOS's `/usr/bin/ngc`,
started through `deploy/ngc-mabel`), the way N64 and PS1 games are read. `platforms/gamecube/`:

- **Which game** (`gamecube-platform.ts`, `gamecube-disc.ts`): the disc image on RetroArch's
  command line (`.iso`, `.gcm`) whose header carries the GameCube magic word (0xc2339f3d at 0x1c).
  The build id is the header's game id and revision byte (0x07), `GZLE01.00`; the sha1 plugins
  pin is the whole image's, as a PS1 disc's data track: the header names the code's revision, the
  sha1 covers the data files and a trimmed or patched image. Not yet handled: Dolphin's
  compressed images (`.rvz`, `.gcz`, `.ciso`) and Wii discs. A two-disc game's second disc adds
  its number (`GXXE01.00.d2`): each disc is its own image with its own pin. A disc swapped in
  RetroArch while the game runs isn't seen (the command line still names the first), as PS1's
  `.m3u`.
- **Its memory** (`gamecube-memory.ts`): Dolphin keeps the console's physical memory in one
  shared-memory object, `/dev/shm/dolphin-emu.<pid>` (unlinked once mapped), and maps it about 25
  times. MEM1 is its first 24 MiB: any mapping of the object at file offset 0 is a view of it,
  and guest 0x80000000 is its first byte. No search: the object is found by its name in the
  mappings (`SharedMapping.path`), and two objects are refused. RetroArch's heap holds copies of
  the disc header, so nothing outside the object is read. The game has booted once MEM1 starts
  with the disc header's first 8 bytes (id, disc, revision), checked against the image on the
  command line. Reads are big-endian, from 0x80000000 to 0x817fffff only.
- **Which process**: RetroArch itself; under the Dolphin core its `comm` becomes `Video thread`,
  so it's matched by its command line, as every console is.
- **Standalone Dolphin (the Flatpak)** names its object the same way, but inside its own
  `/dev/shm` and pid namespace; it is read through the launch wrapper (#193, 2026-12-27). Not yet:
  the GameCube's row in `memory-offsets.md` waits on the maintainer; until then no GameCube
  plugin ships anything above `attract_only` or `unit_only`.

## Dreamcast (RetroArch's Flycast core)

**#34, mabelguide-dreamcast#1, 2026-12-14**: RetroArch's Flycast core (ChimeraOS's
`/usr/bin/dreamcast`, started through `deploy/dreamcast-mabel`). `platforms/dreamcast/`:

- **Which game** (`dreamcast-platform.ts`, `dreamcast-disc.ts`): the `.gdi` on RetroArch's
  command line. Its high-density area starts at sector 45000 with IP.BIN, whose product number
  and version make the build id (`T-00001.V1.002`; a later disc of a game adds its number from
  IP.BIN's `GD-ROM2/2`, `.d2`). Why not a CRC of the boot file, as PS1's id has its EXE's: a PS1
  serial stays the same across revisions, while IP.BIN's version is SEGA's own mark for one;
  a re-press that kept it is still caught by the sha1 pinned beside it, which covers the
  high-density area's data tracks one after another (the code and the data files; a game may
  put its boot file in the last track, past audio). The image's file is the first of those
  tracks, and the others are its `otherFiles`, which the hash cache stamps with it, so a later
  track replaced on its own is hashed again. Each is hashed only as a regular file (a `.gdi` can
  name any path). Not yet handled: `.chd` (compressed, and PS1 discs use the form too)
  and `.cdi` (DiscJuggler's layout), each needing its own reader.
- **Its memory** (`dreamcast-memory.ts`): Flycast keeps the console's memory in one shared-memory
  object opened by a fixed name, `/dev/shm/dcnzorz_mem`, unlinked at once: RAM is its first
  16 MiB (VRAM at 0x1000000, sound RAM at 0x1800000), mapped several times. Any mapping of the
  object at file offset 0, at least 16 MiB long, is a view of RAM, and guest 0x8C000000 is its
  first byte, little-endian. No search; two objects in one process are refused (the name has
  no pid in it). The game has booted once RAM holds the disc's IP.BIN (its first 256 bytes) at
  0x8C008000, where the boot ROM loads it. Reads go from 0x8C000000 to 0x8CFFFFFF only.
- **Which process**: RetroArch itself, matched by its command line.
- `CONSOLE_ALIASES`: looked, added none: `dc` would match ordinary identifiers, and Flycast is
  an emulator, not a console.
- **Decided (the maintainer, 2026-12-14)**: the Dreamcast's row in `memory-offsets.md`, the PS3
  and GameCube pattern: the best source there is, confirmed on the game's own screen in attract
  runs and shared VMU saves.

## Xbox 360 (Xenia under Proton)

**#34, mabelguide-xbox360#1, 2026-12-14**: Xenia Canary's Windows build under Proton, as EmuDeck
installs it, started through `deploy/xbox360-mabel`. One game proves it: Sonic Unleashed
(the maintainer: "keep to xenia emulator for now"). `platforms/xbox360/`:

- **Which process** (`xbox360-platform.ts`): Xenia itself, whose command line starts with its
  executable (`Z:\…\xenia_canary.exe`, as Wine shows it). The shell, Proton's Python and Wine's
  `steam.exe` above it carry the disc's path too, and are never read: their memory holds no
  guest, and a search there would end in "not found" while Xenia ran fine.
- **The launch wrapper's reach**: Wine starts each Windows program with a double fork, so Xenia's
  parent becomes the nearest subreaper (Steam's `reaper`, a headless gamescope's
  `gamescopereaper`), not `mabel run`, and `ptrace_scope=1` refused the read. The wrapper
  runs the launcher under its own `gamescopereaper`, which makes Xenia its descendant again
  (seen on the PC, 2026-12-14). The same holds for any Proton game read through the wrapper.
- **Which game** (`xbox360-disc.ts`, `xdvdfs.ts`, `xex.ts`): the `.iso` after Xenia's executable.
  Its XDVDFS volume (at 0, 0xFD90000 on XGD2, 0x2080000 on XGD3) holds `default.xex`, whose XEX2
  header gives the title id and the disc's media id: the build id is `53450812.77A0CF1B`. The
  sha1 plugins pin is the whole image's. A disc with no `default.xex`, or one whose header can't
  be read, is said to the player by its file's name. Not yet handled: extracted folders and
  GOD/STFS containers, and Windows paths (`Z:\…`) for the disc.
- **Its memory** (`xbox360-memory.ts`): Xenia (`src/xenia/memory.cc`) maps one file mapping
  (under Wine a memfd, `/memfd:wine-mapping`) as views at the first power of two from 4 GiB where
  they fit (0x2_0000_0000 on the PC): guest address A at base + A, the file offset equal to A in
  the virtual heaps and the executable's heap, and the physical views at file offset
  0x1_0000_0000. From 0xE0000000 up a guest address is 0x1000 further on (Xenia's
  `TranslateVirtual` on Windows). The base is a mapping's start minus its file offset where that
  is a power of two from 4 GiB; the game has loaded once the PE image at its executable's load
  address (0x82000000 for Sonic Unleashed) has the checksum and timestamp the disc's XEX header
  names. Another executable there (a title update Xenia applied) is refused, never read as the
  disc's; two guests are refused. Reads are big-endian, by 32-bit guest address, never across
  0xE0000000.
- `CONSOLE_ALIASES`: `xbox` (shared code names no Xbox). Xenia is an emulator, not a console.
- **Decided (the maintainer, 2026-12-14)**: the Xbox 360's row in `memory-offsets.md`, the PS3
  and GameCube pattern: no decomp exists, so Unleashed Recompiled's reverse-engineered symbols
  and community cheat tables are leads, each address confirmed on the game's own screen in three
  snapshots from shared saves; attract demos count too.

## Super Nintendo (Snes9x)

`platforms/snes/` reads the console's 128 KB of work RAM inside Snes9x, RetroArch's core:

- **Which game** (`snes-platform.ts`, `snes-rom.ts`): the `.sfc` or `.smc` on the command line,
  known by the header at 00:FFC0 (its checksum beside the checksum's complement), with or without a
  copier's 512 bytes in front. The build id is `SNES-<title>.<checksum>.v<version>`; the sha1 leaves
  a copier's header out.
- **Its memory** (`snes-memory.ts`): a cartridge runs from ROM, so RAM holds no code to search for.
  Snes9x keeps a table of pointers for the console's address space, and that table is found
  through the cartridge's own header: its blocks for 00:8000 to 00:FFFF must lead to the bytes the
  header was found in. The table then names RAM three ways (7E, 7F and 00:0000 to 00:1FFF), which
  must agree. It is the table the emulator itself reads through, so it names the live RAM, not a copy.
- **An SA-1 cartridge** (`sa1-areas.ts`) has two areas more, which a plugin reads by the console's own
  addresses, like work RAM: the chip's 2 KB, `0x003000` to `0x0037FF`, and the cartridge's RAM from
  `0x400000`, as much as its header says (32 KB in Super Mario RPG). The same table names them: block 3
  of banks 00 to 3F and 80 to BF, and banks 40 to 43. Snes9x keeps both in rooms it asks for anew with
  each cartridge, so their place is taken from the table for every read, never kept as work RAM's is.
  Only Snes9x 1.63 was checked. Others lay the banks past the cartridge's RAM out differently, so only the banks its size needs are
  looked at. A header that says more than 128 KB is refused: Snes9x 1.60 has no more room than that.
- **Another game loaded**, or the same one again, in the same RetroArch: every read checks that the
  table still names the same RAM and leads to this cartridge's header, wherever that is now. It reads
  on when only the cartridge moved. Otherwise it gives nothing, and after five seconds in a row says
  it is gone (`ConsoleMemory.isGone`): the launch wrapper and the Windows reader end the session and
  look for the game afresh. No other console says so yet.
- **Checked** on 2026-12-29 in RetroArch 1.22.2 with Snes9x 1.63 on Linux, paused, against
  RetroArch's own `READ_CORE_RAM`: A Link to the Past and Super Metroid, all 128 KB equal in each.
  Snes9x keeps 8 MB for a cartridge of any size, so its header is looked for only in regions as large.
- **Checked** on 2026-12-30, the same RetroArch on Linux: a game closed and loaded again. The cartridge
  moved and the work RAM didn't. The session ended about five seconds after the close, and the game
  was read again about five seconds after it was back.
- **Checked** on 2026-12-31 with Super Mario RPG, on Linux. In Snes9x 1.63's core alone, at six points from power-on to the name's
  page, all of the three areas equal what the core itself gives (its save memory and its save state), the first and last byte of each
  among them. In RetroArch on the gaming PC, from a save of our own, the room, where he stands and a mark of the story agreed with the
  game's screen in three pictures, and nothing beside the areas was read. Both areas took 0.14 ms a time.
- **Not checked:** RetroArch on Windows, standalone Snes9x on Linux, a HiROM cartridge in a real
  emulator (a fake one only).
- **Not read:** standalone Snes9x on Windows, though its program's name is known, so that no plugin takes it
  for a game.
- **Not handled:** other emulators (bsnes, Mesen), cartridges in a `.zip` or `.7z`, attaching over
  network commands, Super FX cartridges (refused, by the header's chips byte), ExHiROM (its
  header is elsewhere in the file), a HiROM cartridge of 256 KB or less (its address repeats in the
  table more often than a search may answer), a game that pages another megabyte of its cartridge into
  00:8000 (an SA-1's can: it isn't found, or reads as gone, and nothing wrong is given), and RetroArch's run-ahead with a second instance: the
  game then runs in two cores, and the message says so.
- Its row in `memory-offsets.md` was agreed by the maintainer on 2026-12-31. The first two releases (0.1.0 and
  0.2.0) went out before that, on a yes to the repo alone: before a new console's first tag, look for its row's "Decided".
