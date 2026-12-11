---
description: Reading game memory — build-id pinning, offsetof verification, ptrace, never guessing
paths:
    - 'packages/sources/**'
    - 'packages/sources/**'
---

# Memory offsets

## Pin the build

Every memory-read pack lists the exact builds it supports by **ELF/PE build id**. An unknown
build id means **refuse to attach** (fail loud). Never "try the nearest offsets".

## Verify every offset against source

Offsets come from compiling a probe against the game's own headers: `offsetof()` and `sizeof()`
of the real structs. For SoH this is the `probe_soh.cpp` pattern:

- `sizeof(SaveContext) == 138240` confirms the headers match the shipped build.
- Then each field's `offsetof` is printed, and the value goes into `offsets.ts` with a comment
  naming the struct field.

Header comments like `/* 0x0E9C */` are **not** a source. In SoH the layout drifts from the
decomp comments after `0x66`. If a field can't be verified (no source, no compiler), say so
in the code and the PR, and don't ship it as tracked.

## Emulated consoles (N64)

The emulator is only the container: the core finds the console's RAM by the game's own code
(`packages/sources/src/platforms/n64/n64.ts`) and the plugin reads guest addresses (`0x80…`, big-endian,
32-bit pointers). The build id is the ROM header's code and version (`CZLE.2`).

- Offsets and addresses come from a decompilation build that is **byte-identical to the
  player's ROM**: compare the md5 of the decomp's output with the ROM. The probe compiles the
  decomp's headers for MIPS o32 (gameslate-shipofharkinian's `tools/probes/probe-oot-n64.c`); globals come
  from the build's symbol map.
- **Check the region.** zeldaret/oot's Makefile builds `ntsc-1.2` as the Japanese ROM unless you
  pass `REGION=US`, and its own checksum step still says `OK`, against the JP checksum.
- A global pointer that outlives its object (OoT's camera `PlayState` pointer) is trusted only
  with a check from the same build, such as `state.main == Play_Main`.

## N64 games without a usable decomp: addresses found from TAS runs

The maintainer allowed it (2026-12-04) for the games in `docs/plan-4of5.md`'s cutoff that have no
decompilation, or one that doesn't build the player's ROM or names too little. The addresses
come from evidence, not guesses:

- **Search for a decomp first, and record it.** Before a game takes this route, search GitHub
  for a decompilation of it (and of a sister game on the same engine), and read the README of
  any recompilation (`*Recomp`): they name the decomp they draw on. The pack's README records
  the search as `Decomp search (YYYY-MM-DD): <what it found>`; a README saying "no decomp"
  without one fails the plugin's `decomp-search.test.ts`.
  A work-in-progress or unlicensed decomp still counts: its symbol names, struct layouts and
  type tables are facts (`data-licensing.md`), so use them to find addresses, cross-check
  TAS-found ones, and name what a replay never shows (a status, which actor types are enemies).
  Why: on 2026-12-07 Bomberman Hero's README said no decomp covered it while
  Bomberhackers/bmhero decompiles the US ROM; `docs/plan-4of5.md`'s decomp column read "?"
  (unchecked) and the TAS route went ahead without the search.
- **Find** each address with `gameslate drive find <snapshot dir>` over a TAS replay's
  snapshots (`--values` for a number the screen shows, `--changes` for one that changes at
  known frames), with cheat-code and LiveSplit leads (below) as a starting point when they
  exist.
- **Confirm** each address in at least three snapshots where the screen (`screen.png`) shows
  its value, including at least one where it changes, and in a live run (RetroArch or the PC)
  before the pack ships as `live_route`. A value the screen never shows (a hidden flag) isn't
  shipped.
- **Pin** the build as usual (ROM header code and version), and the ROM's sha1 must match the one
  the movie was made on.
- **Record** the evidence beside each address in a hand-written `addresses.ts`: the movie
  (TASVideos id), the frames checked and what the screen showed. Struct layouts found this way
  (a stride, a field offset) need the same evidence for at least two instances.
- **Fail loud** still: bound every value by what the game can hold, so a wrong address throws
  instead of showing nonsense.

Why: about half the cutoff (wrestling, racing, Pilotwings 64, the FPS ports) has no decomp, and
a TAS replay plays the whole game deterministically, so every value can be watched against the
screen across hundreds of frames.

**Decided (the maintainer, 2026-12-08): poke and watch.** Reading an address beside the screen is
not the strongest evidence: write a value there in the emulator (`gameslate drive … --poke`,
`docs/emulator-driving.md`, "Poke and watch") and check the screen changes to match. A poke whose
effect the screen shows counts as screen evidence: it is the "change" in the three-snapshot
confirmation, and is stronger than reading alone. A poke the screen doesn't reflect proves nothing
either way, because the game may recompute the value, keep a copy, or redraw only on an event.
Pokes are planned before the run and followed blind; screenshots are read after it. Poked
snapshots are never the game's own state: they file apart and are marked (`poked.json`).
Why: on 2026-12-08 Castlevania: Legacy of Darkness's status byte had read 0x10 through a stretch
the HUD showed GOOD, so reading alone couldn't say which bit was which; poked, 0x08 showed POISON
and 0x04 VAMP.

## Emulated consoles (PS1)

**Proposed (2026-12-11), awaiting the maintainer's decision.** The PlayStation's route, the
N64's adapted: the emulator is the container, the core finds the 2 MB RAM by the boot EXE's
code (`packages/sources/src/platforms/psx/`), and the plugin reads guest addresses (`0x80…` KSEG0,
little-endian, 32-bit pointers).

- **Pin the build** by its id, `<SERIAL>.<exe crc32>` (`SLUS-01040.130240e8`): the disc serial
  from `SYSTEM.CNF` and the CRC-32 of the whole boot PS-X EXE. Revisions sharing a serial differ
  in the CRC; an unknown one is refused.
- **A decomp that builds the player's EXE byte-identical**, where one exists: compare the build's
  EXE with the disc's (its CRC is the build id's), take globals from its symbol map, and field
  offsets from an `offsetof` probe compiled for MIPS little-endian (`mipsel`) against its headers.
  rood-reverse (Vagrant Story, CC0) is the first to try.
- **Otherwise, from snapshots**: the N64's TAS route above, with `drive attract` on the disc
  (RetroArch, pcsx_rearmed's HLE BIOS; docs/emulator-driving.md, "PS1") standing in for the TAS:
  search for a decomp first and record it, find with `drive find`/`codes` (PS1 GameShark lists
  as leads, never sources), and confirm each address in **at least three snapshots whose
  `screen.png` shows its value**, one of them a change, before it ships as tracked. Record the
  evidence beside the address: the build id, the run folder, the frames and what the screen showed.
  A PS1 run's frame names come from the clock, so name the snapshot folders, not frame numbers.
- **A value the screen never shows isn't shipped**, and values stay bounded so a wrong address
  throws, as on the N64.

## Leads from cheat codes (N64)

GameShark and Action Replay lists name RAM addresses directly, for nearly every N64 game in the
cutoff. Use them as the first place to look in the TAS route above: `gameslate drive codes
<snapshot dir> <cheats.txt>` reads each value a list names across a snapshot series
(`docs/emulator-driving.md`, "Leads from cheat codes").

- **A lead, not a source**: each address still needs the TAS route's confirmation (three
  snapshots against the screen, one a change, and a live run).
- **The list must be for the pinned revision**, and the snapshots from that ROM.
- **Find the field's real width and start**: a code writes the smallest width that works (often
  the low byte of a 32-bit count).
- **Record the list's URL** beside the address. Copy addresses, never the lists.

## Leads from LiveSplit (closed-source builds)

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
- **They cover what timing needs**, not what GameSlate needs: expect level and state, rarely
  position, inventory or collectibles. Those still need their own research.
- **Anti-cheat still rules it out.** An autosplitter existing for a VAC or EAC game (Black Mesa,
  Halo MCC, Left 4 Dead) doesn't make reading it acceptable here.

Ports built from source (Ship of Harkinian, dsda-doom, the Perfect Dark port) keep using the
`offsetof` probe above.

## Read cheaply

- Prefer fields inside blocks already read each tick (the save block is read in one
  `0x1430`-byte read) over new reads.
- Sample consistently (`seqlockSample`) so one frame isn't half old and half new.

## ptrace

ChimeraOS uses `ptrace_scope=1`, so only an ancestor may read a process. That's why games launch
through `gameslate run -- <game>`. Consequences:
- Plugin changes reach a running game only after it is relaunched through the wrapper.
- Never read memory of anti-cheat-protected processes (Black Mesa/VAC, Halo MCC/EAC). Use their
  cooperative interfaces (console, mods) or skip the game.
