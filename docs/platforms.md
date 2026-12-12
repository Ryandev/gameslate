# Platforms: one folder per console, one interface

**Decided (the maintainer, 2026-12-11): "sounds fine, also that platforms should not edit each
others platform code, maybe a utils folder for common logic too".** PS1 landed first in today's
shape ("land it first"), so the steps below move both consoles.

The maintainer, 2026-12-11: "we need a discussion around splitting logic per platform instead of
just src/n64.ts [so] we have a structure and it's clear how to add/extend without breaking
existing code".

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
| `packages/daemon/src/process-match.ts` | `matchN64Rom`, an `n64Rom` field on every match |
| `direct-attach.ts`, `launch-wrapper.ts` | pass `n64Rom` into `openPluginSession`; the launcher hint `n64-gameslate` |
| `packages/sdk/src/plugin/contract.ts` | `N64RamAnchor` as `BuildSupport.ramAnchor` |
| `packages/drive/src/drive.ts` | the `peek` path |

Adding the PS1 (Gemini's branch `psx-core`) had to edit every row: a `psxDisc` field threaded
beside `n64Rom` through matching, both attach paths and session opening, `launchThroughGameSlate`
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
    launcherHint?: string;              /* "for ChimeraOS's N64 launcher, use ~/.local/bin/n64-gameslate" */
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

- `process-match.ts` loops over the platforms list instead of naming one: a match is
  `{ plugin, console?: ConsoleImage }` (the image carries its platform, so the two can't
  mismatch), one field however many consoles there are. A platform that can't read its file
  doesn't stop the others: a later verified match wins, else its detail is said.
- `openPluginSession` calls `match.console.attach(…)`. The daemon never names a console.
- **Two entry points.** `@gameslate/sources` has the generic modules, `platforms/common/`, the
  interface and `PLATFORMS`; each console's own modules are `@gameslate/sources/consoles/<id>`
  (`consoles/n64`, `consoles/psx`), for `drive` and tests, and `@gameslate/sources/consoles` has
  them all (for the daemon's tests and drive's commands). ESLint refuses every consoles entry in
  `packages/daemon/src` outside tests.
- The notice uses `platform.launcherHint`; `launchThroughGameSlate` loses its flag.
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
- **Adding a console touches only `platforms/<id>/` and one line in the list.** If it needs more,
  the interface is missing something: extend it, with a test, as the pack boundary does.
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
   importing only their own console's sources (`@gameslate/sources/consoles/<id>`), never each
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

## Proposed: verifying a PS1 address

**Proposed (2026-12-11), awaiting the maintainer's decision.** Until it is decided, no PS1 address
ships on this route, and `.claude/rules/memory-offsets.md` stays the N64's. When it is decided, it
moves there, and that file's "N64 games without a usable decomp" heading loses its "(N64)" where
the PS1 shares a rule.

The emulator is the container, the core finds the 2 MB RAM by the boot EXE's code
(`packages/sources/src/platforms/psx/`), and the plugin reads guest addresses (`0x80…` KSEG0,
little-endian, 32-bit pointers).

- **Pin the build** by its id, `<SERIAL>.<exe crc32>` (`SLUS-01040.130240e8`): the disc serial
  from `SYSTEM.CNF` and the CRC-32 of the whole boot PS-X EXE, so revisions sharing a serial
  differ, and an unknown one is refused. Beside it, pin the **sha1 of the disc image's data
  track**, as the N64 pins the ROM's sha1: the EXE's CRC doesn't cover the rest of the disc (its
  data files, a patched image). `drive attract` records it in each run's `run.json`
  (`dataTrackSha1`), and evidence counts only from runs on that image.
- **A decomp that builds the player's EXE byte-identical**, where one exists: compare the build's
  EXE with the disc's (its CRC is the build id's), take globals from its symbol map, and field
  offsets from an `offsetof` probe compiled for MIPS little-endian (`mipsel`) against its headers.
  rood-reverse (Vagrant Story, CC0) is the first to try.
- **Otherwise, every requirement of the N64's route without a decomp applies**
  (`memory-offsets.md`: the decomp search recorded first, three snapshots against the screen with
  one a change, a live run before `live_route`, two instances for a stride or a field offset,
  bounded values, and the cheat-code rules: a lead, never a source, for the pinned revision,
  its URL recorded, the list never copied), with these substitutions:
  - `drive attract` on the disc (RetroArch, pcsx_rearmed's HLE BIOS; `docs/emulator-driving.md`,
    "PS1") stands in for the TAS replay;
  - PS1 GameShark lists stand in for the N64's (`drive codes` reads them);
  - the build id and data-track sha1 above stand in for the ROM header and the ROM's sha1;
  - a PS1 run's frames are named by the clock, so the evidence names the snapshot folders (the
    run folder and frame folder), not frame numbers.
- **What drive can do on the PS1 now (2026-12-12), for the decision.** Besides attract runs,
  `drive tas` replays a PS1 TASVideos movie in BizHawk on a BIOS dumped from the maintainer's
  own console (`PSX_BIOS`; never downloaded), refusing a disc or BIOS that isn't the movie's
  unless told (`docs/emulator-driving.md`, "PS1 TAS replays"). Its snapshots are exact movie
  frames in the attract layout, and it pokes main RAM and presses the pad as the N64 route does.
  So the substitutions above could become: a **TAS replay** stands in for the N64's TAS replay
  where TASVideos has a movie for the build (with frame numbers in the evidence, as on the N64),
  and `drive attract` where it hasn't; **poke-and-watch and boot recipes** apply on a replay as on
  the N64. A replay on another BIOS than the movie's counts only once its own screens show it in
  sync at the frames the evidence names. Until this is decided, attract runs remain the only
  route written here.
