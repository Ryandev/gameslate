---
description: Reading game memory — build pinning, offsetof verification, the route per console, ptrace, never guessing
paths:
    - 'packages/sources/**'
    - 'packages/drive/**'
---

# Memory offsets

What holds for every game comes first, then what stands in for each step on each console (the
table), then native PC builds, then what a new console needs before anything ships as verified.

## Pin the build

Every memory-read pack lists the exact builds it supports. An unknown build means **refuse to
attach** (fail loud). Never "try the nearest offsets".

- A native PC game is pinned by its **ELF/PE build id**.
- An emulated game is pinned by its image's **header id and its sha1**, both taken from
  `mabel drive sha1 <image>` or `mabel drive disc-check <disc>` (its "one to pin", not the sums
  to look up), which print them as the core reads them. The game's README
  names the full sha1 on a line saying where it came from, with the date
  (`plugin/pin-provenance.test.ts` checks the line). What the id is and what the sha1 covers
  differ per console (the table).
- Evidence counts only from runs on the pinned image.
- **A code anchor is not a build id.** Finding a program's RAM by a byte pattern in its code
  works, but two builds can share the pattern while their data moves: identify the build by its
  image's or module's hash. Why: on 2026-12-13 two builds of Uncharted Terra 2264 shared an
  anchor while `player` moved 0x8050.

## The decomp route

Offsets come from compiling a probe against the game's own headers: `offsetof()` and `sizeof()`
of the real structs. For SoH this is the `probe_soh.cpp` pattern:

- `sizeof(SaveContext) == 138240` confirms the headers match the shipped build.
- Then each field's `offsetof` is printed, and the value goes into `offsets.ts` with a comment
  naming the struct field.

A probe holds only for the source files whose includes it reproduces. Check each struct the pack
reads has one `sizeof` across every translation unit in the build's debug info (one pass of
`llvm-dwarfdump --debug-info`), and each global's size in the symbol map against count ×
`sizeof`. Any disagreement blocks the offsets until it's explained. Why: on 2026-12-13
Chocolate Doom's WebAssembly build made `boolean` a 1-byte `_Bool` in files that saw `stdbool.h`
first and a 4-byte enum elsewhere, so `player_t` was 268 bytes in 2 units and 288 in 30, and
`players[]` lived in a 268-byte one: a probe compiled the other way gave every offset wrong.

Header comments like `/* 0x0E9C */` are **not** a source. In SoH the layout drifts from the
decomp comments after `0x66`. If a field can't be verified (no source, no compiler), say so
in the code and the PR, and don't ship it as tracked.

On a console, the decomp must build the player's program **byte-identical** (the table says what
is compared), the probe compiles its headers for that console's CPU, and globals come from the
build's symbol map.

- **Check the region.** zeldaret/oot's Makefile builds `ntsc-1.2` as the Japanese ROM unless you
  pass `REGION=US`, and its own checksum step still says `OK`, against the JP checksum.
- A global pointer that outlives its object (OoT's camera `PlayState` pointer) is trusted only
  with a check from the same build, such as `state.main == Play_Main`.
- **Target hashes are not a build.** A decomp whose target checksums match the player's image only
  says which image it aims at. Until a recorded build matches, its symbols and probed offsets are
  leads, confirmed as on the route below. Say "target hashes match", never "byte-identical",
  unless the build was recorded. Why: the mabelguide-ps1 v0.3.1 review (2026-12-14) found
  offsets shipped on a decomp's matching target hashes that no build or run backed.

## The route without a usable decomp: addresses found from runs

The maintainer allowed it (2026-12-04) for the games in `docs/plan-4of5.md`'s cutoff that have no
decompilation, or one that doesn't build the player's image or names too little. The addresses
come from evidence, not guesses. The run is a TAS replay or an attract run, as the console's row
allows:

- **Search for a decomp first, and record it.** Before a game takes this route, search GitHub
  for a decompilation of it (and of a sister game on the same engine), and read the README of
  any recompilation (`*Recomp`): they name the decomp they draw on. The pack's README records
  the search as `Decomp search (YYYY-MM-DD): <what it found>`; a README saying "no decomp"
  without one fails the plugin's `decomp-search.test.ts`.
  A work-in-progress or unlicensed decomp still counts: its symbol names, struct layouts and
  type tables are facts (`data-licensing.md`), so use them to find addresses, cross-check
  run-found ones, and name what a run never shows (a status, which actor types are enemies).
  Why: on 2026-12-07 Bomberman Hero's README said no decomp covered it while
  Bomberhackers/bmhero decompiles the US ROM; `docs/plan-4of5.md`'s decomp column read "?"
  (unchecked) and the TAS route went ahead without the search.
- **Find** each address with `mabel drive find <snapshot dir>` over the run's snapshots
  (`--values` for a number the screen shows, `--changes` for one that changes at known frames),
  with cheat-code and other leads (below) as a starting point when they exist.
- **Confirm** each address in at least three snapshots where the screen (`screen.png`) shows
  its value, including at least one where it changes, and in a live run (RetroArch or the PC)
  before the pack ships as `live_route`. A value the screen never shows (a hidden flag) isn't
  shipped.
- **Record** the evidence beside each address in a hand-written `addresses.ts`: the run (named
  as the console's row says), the frames or snapshots checked and what the screen showed. Struct
  layouts found this way (a stride, a field offset) need the same evidence for at least two
  instances.
- **Fail loud** still, on what a field can't hold at all (an index past its table, a NaN), so a
  wrong address throws instead of showing nonsense. A player's value past what normal play allows
  (a hacked save's stats over 999) is the game's own and is shown: `fail-loud.md`, "The game's
  own value" (decided 2026-12-17).

Why: about half the cutoff (wrestling, racing, Pilotwings 64, the FPS ports) has no decomp, and
a TAS replay plays the whole game deterministically, so every value can be watched against the
screen across hundreds of frames.

**Decided (the maintainer, 2026-12-08): poke and watch.** Reading an address beside the screen is
not the strongest evidence: write a value there in the emulator (`mabel drive … --poke`,
`docs/emulator-driving.md`, "Poke and watch") and check the screen changes to match. A poke whose
effect the screen shows counts as screen evidence: it is the "change" in the three-snapshot
confirmation, and is stronger than reading alone. A poke the screen doesn't reflect proves nothing
either way, because the game may recompute the value, keep a copy, or redraw only on an event.
Pokes are planned before the run and followed blind; screenshots are read after it. Poked
snapshots are never the game's own state: they file apart and are marked (`poked.json`).
Why: on 2026-12-08 Castlevania: Legacy of Darkness's status byte had read 0x10 through a stretch
the HUD showed GOOD, so reading alone couldn't say which bit was which; poked, 0x08 showed POISON
and 0x04 VAMP.

**A position cheat read off the screen:** stop, pause the game, then type the cheat, so the
position it prints is the one in memory. A cheat's letters can be movement keys: on 2026-12-13
Doom's `idmypos` (D, S, O, P) moved the player while it was typed, and the printed position was
already stale.

### Leads from cheat codes

GameShark and Action Replay lists name RAM addresses directly, for nearly every N64 game in the
cutoff. Use them as the first place to look on the route above: `mabel drive codes
<snapshot dir> <cheats.txt>` reads each value a list names across a snapshot series
(`docs/emulator-driving.md`, "Leads from cheat codes"). The console's row says which lists it reads.

- **A lead, not a source**: each address still needs the route's confirmation (three
  snapshots against the screen, one a change, and a live run).
- **The list must be for the pinned revision**, and the snapshots from that image.
- **Find the field's real width and start**: a code writes the smallest width that works (often
  the low byte of a 32-bit count).
- **Record the list's URL** beside the address. Copy addresses, never the lists.

## What each verification label means

A build's `verification` (the README frontmatter) and any "verified" in prose name a run the
README's `## Verification` lists, with its date, on the console's route:

- `unit_only`: tests only, no run of the game.
- `attract_only`: an attract run, named, is the game's only run. It vouches for what its screens
  show (where the row makes attract the route's run, the addresses confirmed on them).
- `tas_verified`: a TAS replay checked against the screen (every address confirmed on it, or on
  the decomp route).
- `shared_save`: runs of saves shared online, on a console whose row makes them the route
  (GameCube, PS3, Dreamcast, Xbox 360). It vouches for the addresses its runs confirm as the row says (three snapshots
  from at least two saves, one a change the game made itself); the README names each save, where
  it was found and its sha1. Its presses only load a save and make that change.
- `live_route`: then a recorded live run of the route (`verify/*.json`). Attract run folders
  (RetroArch's or any other) don't count.
- `live_played`: played live on the PC.

A game with no TAS movie for its build stays at `attract_only` however many addresses its attract
runs confirm, until a live run lifts it to `live_route` (decided by the maintainer, 2026-12-13):
an attract run can't poke or press, so it never reaches what the player does.
Likewise a game whose runs are shared saves stays at `shared_save` until a live run lifts it to
`live_route`. Why: until 2026-12-14 no label named shared-save runs, and The Wind Waker's v0.1.0
borrowed `attract_only` for runs that pressed buttons.

**Decided (the maintainer, 2026-12-16): ship untested with a caveat.** A read the decomp names
unambiguously (a symbol, an `offsetof` probe that passed, the code that sets it) but that no
screen has shown yet may ship on, marked "(untested)" in the game README's `## Caveats` (before
`## Limitations`, linking to it), with a test that requires each such line. It is never called
verified, and doesn't lift the build's label. The caveat comes off only after a screen check,
recorded in `## Verification`, in the same change. Everything else, a lead (a RAM map, a cheat
code, a guess at a width) or a read the decomp leaves ambiguous, stays in an evidence group, off,
until its run (the build skill, §4, "evidence groups"). mabelguide-gamecube's
`plugin/wind-waker/README.md` and its `source.test.ts` (TWW-46) are the worked example. Why: the maintainer, keeping The Wind Waker's
capacities, Tingle Island's payment, two approximate sea pins and sea salvage off for want of a
screen: "why can we not do tingle island statue payment & just in caveat say its untested? same
with great fairies missing?", then "could we switch this on and manually test?" Three of the four
were checked on screen that evening.

## Each console's row

The emulator is only the container: the core finds the console's RAM by the game's own code
(`packages/sources/src/platforms/<id>/`), and the plugin reads guest addresses. A row says what
stands in for each step above on that console.

| Console | Header id | The sha1 covers | Decomp: compare, probe for | TAS replay | Attract | Cheat lists | Evidence names |
|---|---|---|---|---|---|---|---|
| N64 | the ROM header's code and version (`CZLE.2`) | the whole ROM, big-endian (`.z64`) bytes; must match the movie's | the decomp's ROM md5 with the player's; MIPS o32 | BizHawk or RetroArch, on the movie's ROM | `drive attract` (BizHawk or RetroArch) | N64 GameShark, Action Replay | the TASVideos id and frame numbers |
| PS1 | `<SERIAL>.<boot EXE crc32>` (`SLUS-01040.130240e8`) | the disc image's data track | the build's boot EXE with the disc's; MIPS little-endian (`mipsel`) | BizHawk, on a BIOS dumped from the maintainer's own console, where TASVideos has a movie for the build | `drive attract` (RetroArch, pcsx_rearmed's HLE BIOS), where there's no movie | PS1 GameShark | a replay: the TASVideos id and frame numbers; an attract run: its snapshot folders |
| Super Nintendo | `SNES-<title>.<checksum>.v<version>`, from the cartridge's own header (`SNES-THE-LEGEND-OF-ZELDA.AF0D.v0`) | the whole cartridge, a copier's 512 bytes left out | a disassembly's addresses, for the same cartridge's sha1; there is nothing to compile a probe from | none run yet | not used yet | SNES Game Genie, Action Replay | the recipe file and its snapshot folders |

### N64

Guest addresses are `0x80…` KSEG0, big-endian, 32-bit pointers
(`packages/sources/src/platforms/n64/n64.ts`).

- The decomp route compares the md5 of the decomp's output with the player's ROM; the probe
  compiles the decomp's headers for MIPS o32 (mabelguide-shipofharkinian's
  `tools/probes/probe-oot-n64.c`).
- Without a decomp, the TAS replay is the run, and the ROM's sha1 must match the one the movie was
  made on. Poke-and-watch and boot recipes apply on it.
- **libdragon games** (homebrew, jam games): the `offsetof` probe needs `-mabi=o64
  -march=vr4300`, `-include ktls.h` and `-I<libdragon>/…/newlib_overrides`. Browser emulators
  fail on them (2026-12-13): n64js breaks on libdragon's XKPHYS cart reads, and libdragon's
  IPL3 hangs old mupen cores (N64Wasm).

### PS1

Guest addresses are `0x80…` KSEG0 (or `0xA0…` KSEG1), little-endian, 32-bit pointers, in 2 MB of
main RAM (`packages/sources/src/platforms/psx/`). **Decided (the maintainer, 2026-12-13).**

- **The id** is the disc serial from `SYSTEM.CNF` and the CRC-32 of the whole boot PS-X EXE, so
  revisions sharing a serial differ. The EXE's CRC doesn't cover the rest of the disc (its data
  files, a patched image), so the data track's sha1 is pinned beside it; every run records it
  (`run.json`'s `dataTrackSha1`). The README quotes each run's `dataTrackSha1` beside the
  pinned sha1; a pinned disc no run has used yet (a Disc 2) says it waits on one.
- **The decomp route** compares the build's EXE with the disc's (its CRC is the id's). rood-reverse
  (Vagrant Story, CC0) is the first to try.
- **A TAS replay** (`drive tas … --emulator bizhawk`, `docs/emulator-driving.md`, "PS1 TAS
  replays") is the run where TASVideos has a movie for the build, on the movie's disc (drive
  refuses another by BizHawk's disc hash). The BIOS is dumped from the
  maintainer's own console (`PSX_BIOS`), never downloaded. A replay on another BIOS than the
  movie's (`--other-bios allow`) counts only once its own screens show it in sync at the frames
  the evidence names. Poke-and-watch and boot recipes apply on a replay.
- **`drive attract`** is the run where there's no movie. Its frames are counted by the clock, so
  the evidence names the snapshot folders (the run folder and frame folder), never a frame number.
  An attract run can't poke or press.
- **A BizHawk boot recipe with pokes** is the last resort where there's no movie and attract
  can't reach the value. **Decided (the maintainer, 2026-12-14): "not preferable, but if it can
  demonstrate that its changes are real and proven".** It counts only when the run proves the
  game itself made the change: the recipe (presses and pokes, timed from power-on) is written
  before the run and followed blind; a poke only sets the stage (a room, an item to use, a
  battle to start) and never writes the address under test or its struct; the value then
  changes through the game's own action (a press, a pickup, a hit), and the game's own screen
  shows it before and after; three snapshots name it, one of them the change. The evidence
  names the recipe file, its pokes and the snapshot folders, and the run's `dataTrackSha1`
  matches the pin. A value only a poke changed stays untracked.

### GameCube

Guest addresses are `0x80…` cached, big-endian, 32-bit pointers, in MEM1's 24 MiB
(`packages/sources/src/platforms/gamecube/`), read in RetroArch's Dolphin core.
**Decided (the maintainer, 2026-12-14).**

- **The id** is the disc header's game id and revision (`GZLE01.00`; zeldaret/tww's Korean
  release shares `GZLE01` at revision 48, so the revision is part of the id). The sha1 pinned
  beside it is the whole image's.
- **The decomp route** compares the decomp's target `main.dol` sha1 (dtk's `config.yml` `hash`)
  with the DOL taken from the player's disc (offset from header 0x420, length from the DOL
  header's sections), and, for a game whose code sits in RELs, the RELs it reads. Matching
  target hashes say which build the decomp aims at; until a recorded build matches
  (`ninja` reporting the build's sha1s OK), its symbols and probed offsets are leads, confirmed
  on the screen as below. The probe compiles the decomp's headers for PowerPC big-endian (the
  decomp's own compiler, or `clang --target=powerpc-eabi` with its packing rules checked by
  `sizeof` against the symbol map), and globals come from `symbols.txt`.
- **Shared saves first**, as the PS3: memory-card saves shared online (`.gci`), loaded in a
  headless-only memory card (its own folder, never the player's), compared across saves; presses
  only to load a save. An address counts when its value matches the game's own screen in three
  snapshots from at least two saves, one a change the game made itself. Pokes follow PS1's
  last-resort rule.
- **The evidence names** the saves (where each was found and its sha1, kept in the scratchpad or
  `private/`, never committed), the snapshot folders, and the run's image sha1 matching the pin.
- **The label** these runs earn is `shared_save`.
- **Decided (the maintainer, 2026-12-15): what a pause menu draws counts on the menus alone.**
  An inventory bit or slot the pause menu shows (The Wind Waker's items, equipment, songs, pearls
  and shards) ships tracked when it matches the menu of at least two shared saves, each bit seen
  set in one and clear in another, with no change made in a run. The maintainer checks it against
  an end-game save. Why: "pause menu alone is enough. I can verify with an 'end game' save after
  too" (2026-12-15), after the grids had waited since v0.2.0 for a pickup no blind run reached.

### PS3

Guest addresses are 32-bit, big-endian, in RPCS3's guest memory, found by the game's ELF header
(`packages/sources/src/platforms/ps3/`). **Decided (the maintainer, 2026-12-14): screen matching.**

- **The id** is `TITLE_ID.APP_VER` from the game's `PARAM.SFO` (`BLES00932.01.00`), and the sha1
  pinned beside it is the `EBOOT.BIN`'s. A game with an update installed in RPCS3 runs the
  update's EBOOT, so it is refused until that build is pinned.
- **No decomp and no TAS:** RPCS3 can't record or replay input, and no big PS3 game has a
  decomp. Community cheat tables and RPCS3 patches are leads only.
- **Shared saves first.** **Decided (the maintainer, 2026-12-14): "I would prioritize online game
  saves … boot it up and see how the memory addresses change".** Gather saves shared online, load
  each on the PC in RPCS3 under the headless profile (its own save folder, never the player's),
  and compare memory across them: an address follows a value when it differs between saves as
  their screens differ. Presses are only the few that load a save (title, Load, the slot); a
  generated press sequence that plays the game is the weakest lead, used only where no save
  reaches the moment.
- An address counts when its value matches the game's own screen in three snapshots, from at least
  two saves; a change the game made itself (a press, a pickup, a hit) in one of them where the
  value can change in play. A save's page is a lead: what counts is its screen. Pokes follow
  PS1's last-resort rule above.
- **Decided (the maintainer, 2026-12-15): the player's own save and edited shared saves count.**
  The maintainer's own save (copied into the headless profile, never loaded from theirs) may be
  one of the two saves. A shared save edited with a save tool counts once the edit is proved:
  the README names the tool, the bytes it changed and the save's sha1 before and after, and the
  game's own screen shows what the edit set (Demon's Souls' HUD naming the world a moved save
  loads in). The edit says which value goes with which screen; that the address follows play
  still rests on an unedited save or a change the game made. Why: "my save is fine to count,
  edited shared save is fine, provided you prove it" (2026-12-15), when only one Demon's Souls
  save shared online could be fetched.
- **The evidence names** the saves (where each was found and its sha1, kept in the scratchpad or
  `private/`, never committed) and the snapshot folders, and the run's EBOOT sha1 matches the pin.
- **The label** these runs earn is `shared_save`.

### Dreamcast

Guest addresses are `0x8C…` (P1, cached), little-endian, 32-bit pointers, in main RAM's 16 MiB
(`packages/sources/src/platforms/dreamcast/`), read in RetroArch's Flycast core.
**Decided (the maintainer, 2026-12-14): the PS3 and GameCube pattern.**

- **The id** is IP.BIN's product number and version (`T-00001.V1.002`; `.d2` for a game's later
  disc), and the sha1 pinned beside it is the `.gdi`'s high-density data tracks', one after
  another.
- **The best source there is**: a decomp if the game has one (its build compared with the disc's
  boot file, its probe compiled for SH-4 little-endian), else community leads (RAM maps,
  RetroAchievements code notes, Action Replay and CodeBreaker codes, a PC port's symbols where they
  name the same field). All are leads, each confirmed on the screen as below.
- **Attract demos and shared saves.** An attract run (`gs-game headless`, no input) is a run;
  so are VMU saves shared online, loaded in a headless-only save folder (never the player's),
  with presses only to load a save. An address counts when its value matches the game's own
  screen in three snapshots, from at least two saves or demos, one a change the game made itself.
  Pokes follow PS1's last-resort rule.
- **The evidence names** the runs' snapshot folders, the saves (where each was found and its
  sha1, kept in the scratchpad or `private/`, never committed), and the run's image sha1 matching
  the pin.
- **The label** attract runs alone earn is `attract_only`; shared-save runs earn `shared_save`.

### Xbox 360

Guest addresses are 32-bit, big-endian, in Xenia's views of the guest, found by the executable's
PE image (`packages/sources/src/platforms/xbox360/`), read in Xenia Canary under Proton.
**Decided (the maintainer, 2026-12-14): the PS3 and GameCube pattern.**

- **The id** is the disc's `default.xex`: its title id and the disc's media id
  (`53450812.77A0CF1B`), and the sha1 pinned beside it is the whole `.iso`'s. A title update
  Xenia applies runs other code, so it is refused until that build is pinned.
- **The best source there is**: no decomp exists; a recompilation's reverse-engineered symbols
  and headers (Sonic Unleashed: Unleashed Recompiled) and community cheat tables are leads, as
  are a PC port's symbols where they name the same field. Each is confirmed on the screen as
  below.
- **Shared saves and attract demos.** Saves shared online, loaded in the headless Xenia
  profile's own content folder (never the player's), with presses only to load a save; an
  attract run (`gs-game headless`, no input) is a run too. An address counts when its value
  matches the game's own screen in three snapshots, from at least two saves or demos, one a
  change the game made itself. Pokes follow PS1's last-resort rule.
- **The evidence names** the runs' snapshot folders, the saves (where each was found and its
  sha1, kept in the scratchpad or `private/`, never committed), and the run's image sha1
  matching the pin.
- **The label** attract runs alone earn is `attract_only`; shared-save runs earn `shared_save`.

### Super Nintendo

**Decided (the maintainer, 2026-12-31):** "rule sounds fine", to: a value counts as proven once Mabel's
reading matches the game's own screen at three moments, at least one of them a change the game made
itself, and a save edited by hand never counts as proof.

Guest addresses are work RAM's, `0x7E0000` to `0x7FFFFF`, little-endian
(`packages/sources/src/platforms/snes/`), read in Snes9x. A cartridge with an SA-1 chip (Super
Mario RPG) has two areas more: the chip's 2 KB from `0x003000`, and the cartridge's RAM from `0x400000`.

- **The id** is the cartridge header's title, checksum and version byte. The checksum is only 16 bits,
  so the sha1 of the whole cartridge is pinned beside it, a copier's header left out.
- **The addresses** come from a public disassembly (or a RAM map) of the same cartridge: the sha1 it
  names is the player's. A variable there has no type or size to probe, so each address is a lead
  until the game's own screen shows it. A disassembly is facts only: no line of it is copied.
- **A run** is a boot recipe: timed presses written before it and followed blind, in a silent Snes9x
  on the pinned cartridge. An address counts when its value matches the game's own screen in three
  snapshots, one of them a change the game made itself (a chest opened, a rupee picked up).
- **A save changed by hand is a poke**: it only sets the stage (a place, an item to use) and never
  counts for a value it wrote. A value nothing but such a save changed is "(untested)".
- **The evidence names** the recipe file, the save it started from and what was changed in it, the
  snapshot folders, and the run's sha1 matching the pin.

## A new console

No plugin for a console ships anything above `attract_only` or `unit_only` as verified until the
console's row is written here (in the sdk template, `packages/sdk/template/claude/rules/`, and
the core's copy) and agreed by the maintainer. Why: the PS1 landed on 2026-12-11 with no route,
and its proposal waited two days for a decision while no PS1 address could ship.

## Native PC builds (ELF/PE)

Pinned by build id (above). Ports built from source (Ship of Harkinian, dsda-doom, the Perfect
Dark port) take the decomp route's `offsetof` probe against their own headers.

### WebAssembly builds

A program compiled to WebAssembly (an engine run in a browser) is pinned by the **sha256 of the
exact bytes handed to the runtime** (emscripten's `wasmBinary`), and a page refuses any other.
Globals come from the linker's map (`-Wl,-Map`), with debug info in a sidecar
(`-gseparate-dwarf`) for the probe check above. Build with `-ffile-prefix-map` for the source,
the cache and the toolchain, and install the toolchain at a fixed path: otherwise `__FILE__`
strings move the data segment, and the hash and every global change with the checkout's path.
Why: on 2026-12-13 the same Chocolate Doom source built at another path got another sha256 and
moved `players` by 0x10.

### Unity games on Mono

A Unity game written in C# keeps its state as Mono objects that move from run to run, so nothing is
pinned to an address: `memory.mono.find()` (sdk 0.29.0) finds classes and fields by name.

- **Pin the game's code too.** A Unity program can be the stock player, the same file in many games.
  The build lists the sha1 of `<program>_Data/Managed/Assembly-CSharp.dll` in `gameCodeSha1`, with
  `minSdk` 0.29.0; the core reads no Unity game without it.
- **Names come from the game's own DLLs** (a decompiler's class list, on your PC, never committed).
  A class and field name is a fact; the decompiled code is the game's.
- **A class inside another** is asked for by its path, `name: 'Outer/Inner'`, with the outer one's
  namespace (`minSdk` 0.31.0).
- **Ask every poll until `found`.** Mono lists a class only when the game first uses it, so `waiting`
  at the title screen is normal; `refused` is a mistake in the query, or a Mono version the core has no
  layout for. Follow pointers again each poll: objects come and go with each scene.
- **A destroyed Unity object stays in memory** with its last values. Check `m_CachedPtr`
  (`UnityEngine.Object`) is not 0 before believing it.
- **Where an object stands** is in Unity's own memory, not in a field: `readUnityPlaces(memory,
  found.native, objects)` (sdk 0.34.0) takes the addresses of components, a poll's in one call. Leave out
  a `destroyed` one. For an `unread` one call `memory.refreshMappings()` (a new room may be in memory
  mapped since) and keep its last place no longer than a poll or two. It says
  `refused` for a Unity version the core has no layout for: say so in the README.
- **Whether it can be seen** comes with each place, as `seen` (sdk 0.34.0): `active` (its GameObject and
  every parent switched on), `renderer` (`enabled`, only for a renderer: ask for the address of the
  `SpriteRenderer` an enemy's class keeps, since the enemy itself says `none`) and a sprite's `alpha`.
  `unknown` is neither seen nor hidden, and may last: keep what you showed for a poll or two at most,
  then leave the object out or fall back on what the game's own classes say. `on` isn't "on
  screen": an object behind another, off the camera or drawn with a clear picture says `on` too.
- **A static of a per-thread kind, a constant and a struct are refused**, and a class still being set
  up is waited for: Mono writes a static's final offset only then.
- Lists of objects read as `` List`1 `` in `mscorlib` (`_items`, `_size`); read their items with
  `memory.readMany()`, one call for a thousand.

### Leads from LiveSplit (closed-source builds)

When a game has no source to compile a probe against (a closed re-release such as Doom's KEX
port), check LiveSplit's autosplitters first: `node tools/livesplit-lookup.mjs "<game>"`
(`--fetch <dir>` downloads the scripts). Speedrunners have already found where many games keep
their level, game state and loading flags, often by signature scan, so the reads survive patches
and store versions.

- **A lead, not a source.** Verify each value against the real build: watch it change as the
  game changes, across levels, menus and loads. Pin the build id as usual.
- **Record where it came from** in `offsets.ts`: the autosplitter's URL and what you checked.
- **Keep their signatures as signatures.** When the lead is a byte pattern, read it with
  `memory.scan()` (sdk 0.3.6) instead of freezing the address it finds today: that's what makes
  it survive patches. The pattern must match exactly once; the core refuses otherwise.
- **Never copy script code.** Most autosplitter repos have no licence. Addresses and byte
  patterns are facts about the game; the scripts are someone else's code.
- **They cover what timing needs**, not what Mabel needs: expect level and state, rarely
  position, inventory or collectibles. Those still need their own research.
- **Anti-cheat still rules it out.** An autosplitter existing for a VAC or EAC game (Black Mesa,
  Halo MCC, Left 4 Dead) doesn't make reading it acceptable here.

## Read cheaply

- Prefer fields inside blocks already read each tick (the save block is read in one
  `0x1430`-byte read) over new reads.
- Sample consistently (`seqlockSample`) so one frame isn't half old and half new.
- **A failed read drops the whole sample; it is never a 0.** What is absent by design (a null pointer,
  a field this build has no offset for) is never read. A failure in an attempt the frame check throws
  away doesn't count against the next one. Why: until 2026-12-25 one failed read in Zelda unticked a
  switch or lost Link for a sample (mabelguide-shipofharkinian's `plugin/zelda/sample.ts`).

## ptrace

ChimeraOS uses `ptrace_scope=1`, so only an ancestor may read a process. That's why games launch
through `mabel run -- <game>`. Consequences:
- Plugin changes reach a running game only after it is relaunched through the wrapper.
- Never read memory of anti-cheat-protected processes (Black Mesa/VAC, Halo MCC/EAC). Use their
  cooperative interfaces (console, mods) or skip the game.
