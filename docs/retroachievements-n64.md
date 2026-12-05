# RetroAchievements as a source of N64 leads

Status: trial done on 2026-11-29 (four games). This note covers what RetroAchievements (RA) can
give GameSlate and what it can't, and proposes how a first-pass N64 plugin is built from it.

## What RA has

Every RA game has **code notes**: what the community learned about the game's memory, one note
per address ("[16-bit] Rupees", "Game State; 0x00=Menu …"). The notes cover what achievements
need: counters, game state, level ids, flags. That's close to what a GameSlate pack needs.
RA also publishes each game's accepted **ROM hashes**, which tell us whether a player's dump is
one the notes were written against.

Fetched for this trial, cached locally and never committed (5 requests in total):

| Request | Result |
|---|---|
| N64 game list with hashes | The maintainer's MM US, MK64 US and SF64 US 1.0 dumps are listed. Their OoT US 1.2 isn't (RA's OoT set is 1.0). |
| Code notes for OoT (10113), MM (10679), MK64 (10078), SF64 (10248) | 159, 312, 145 and 399 notes |

## Addressing: a translation is needed

RA (rcheevos) reads N64 RDRAM as the emulator stores it: physical offsets, in **little-endian
32-bit words**. GameSlate reads guest addresses (`0x80…`) in the console's big-endian order. A
value's bytes stay inside their aligned word, so only the address moves:

| Value | RA address → guest address |
|---|---|
| 8-bit | `0x80000000 \| (ra ^ 3)` |
| 16-bit | `0x80000000 \| (ra ^ 2)` |
| 32-bit | `0x80000000 \| ra` |

The SDK has it as `raToGuest` / `guestToRa` (`packages/sdk/src/n64-address.ts`), pinned by three
MM save fields. RetroArch's `READ_CORE_RAM` network command uses RA's addressing too, which is
how `gameslate-plugin verify` gets an independent reading of a value.

## How good are the notes?

Checked against decompilations built byte-identical to the same ROMs:

- **OoT** (notes for 1.0, our offsets for 1.2): all 16 overlapping save fields agree once
  translated, relative to `gSaveContext`. The absolute base differs (0x11A5D0 vs 0x11AC80):
  struct offsets carry across revisions, absolute addresses don't.
- **MM US:** 16 of 19 save fields land exactly on a note, including `gameMode` in the save's
  tail. The other 3 have no note.
- **MK64 US** (its decomp builds the maintainer's ROM byte-identical): of 8 notes checked against the symbol
  map, 4 land exactly on the variable they describe (laps, a player's rank, character selection,
  cup). The other 4 are subtly wrong:
  - "current track" is the course's index within its cup;
  - "CC selection" is a menu cursor;
  - "mode" isn't the game mode at all;
  - "game state" is the *next* game state.

  The real ones are `gCurrentCourseId`, `gCCSelection`, `gModeSelection` and `gGamestate`.
  Sizes can also be half the variable: a 16-bit note on the low half of an `s32`.
- **SF64 US 1.0:** its decomp builds only 1.1, so only the notes' sizes could be checked (against
  the declarations), and they fit once widened to the declared types.

**Conclusion: notes are good leads and bad sources.** They're right about where things are more
often than about exactly what each thing is. Achievement authors need a value that changes at the
right moment, not the variable's exact meaning. So:

1. A decompilation that builds byte-identical to the ROM is the source. Take addresses from its
   symbol map and offsets from an `offsetof` probe, as for OoT and MM. RA notes then point at
   what's worth reading and corroborate it.
2. Without one, a translated note is a guess until `gameslate-plugin verify` confirms it on a
   moment whose values the screen shows.
3. Sizes and signs come from a decompilation's declarations whenever one exists, even for
   another revision.

## Proposal: a `gameslate-n64` plugin

The trial built it locally: `../gameslate-n64`, not pushed. That plugin covers MK64 from the
decomp and SF64 from leads, with 17 tests and a pinned translation. The general shape:

- **One plugin, one pack per game**, each source pinned to its ROM header's build id (`NKTE.0`).
- **Per game, a field table** (`symbol(guest, size)` or `raNote(ra, size)`) with its provenance
  in a comment, and a pure decoder from raw values to `GameState` with table tests.
- **Generated first passes.** A script could draft a game's table from its notes: pick the
  counters, state and level notes, translate them, and take sizes from the note tags. A person
  then trims it, checks it against a decomp when there is one, and verifies it. Drafting is
  cheap. Verifying is the real work, and it needs a save state per game.
- **Promotion:** a build's `region` label says "unverified" until `verify` passes. Only then
  does it ship in a release.

## Blockers and open questions (for the maintainer)

- **Permission.** RA's terms restrict reuse of achievement logic and don't mention code notes;
  their own guides treat notes as shared knowledge. Before publishing a plugin built from notes,
  ask RA. The trial copies no note text: addresses and meanings are paraphrased facts.
- **API use.** Notes came from the unauthenticated `codenotes2` endpoint, one request per game,
  cached. A generator should do the same (once per game, never per run) and identify itself.
- **Live checks** were blocked tonight by WSL's display stack (no emulator ran). MK64's attract
  demo needs no input and is the obvious first live check. SF64's leads need a save state.
- **Does RetroArch's mupen64plus-next answer `READ_CORE_RAM` without achievements switched on?**
  `verify` relies on it for its memory checks. Untested.
