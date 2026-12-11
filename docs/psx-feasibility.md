# PlayStation (PSX) support: feasibility

Status: proposal for the maintainer, 2026-12-07. Nothing here is built. It answers "could GameSlate
follow PSX games the way it follows N64 games, and where would it start?"

## Short answer

Yes, and most of the N64 machinery carries over. The work is one new source in
`packages/sources` (find the console's 2 MB of RAM inside the emulator, tell which disc is
running), a disc reader for build ids and assets, and then packs in a new plugin repo
(`gameslate-psx`) built the same way as `gameslate-n64`. Two first games stand out:
**Castlevania: Symphony of the Night** (a mature decomp, and an exploration game whose castle map
is exactly what GameSlate is for) and **Doom (PSX)** (a reverse-engineered source port whose maps
the idtech1 plugin already knows how to draw).

## What the N64 path does, and the PSX equivalent

| Step | N64 today (`packages/sources/src/platforms/n64/`) | PSX |
|---|---|---|
| Which game | the ROM file on the emulator's command line; header code + version is the build id | the disc image on the command line (`.cue`/`.bin`, `.chd`, `.pbp`); the build id is the disc serial (`SLUS-00067`) from `SYSTEM.CNF`'s `BOOT` line, plus the executable's hash when a serial has revisions |
| Find RAM | scan the emulator process for the game's boot code (`bootAnchors`), pick the live copy (`platforms/common/live-copy.ts`) | scan for the main executable's code: its first bytes sit in RAM at the load address named in its PS-X EXE header (read from the disc), so the same anchor search works; 2 MB, at guest 0x80000000 (KSEG0) |
| Byte order | big-endian; some cores swap words (`swapWords`) | little-endian, no swap: `GameMemory` reads need an `LE` variant per pack |
| Attach | the launch wrapper (`gameslate run`) ptraces the emulator, because Yama's ptrace scope 1 lets only an ancestor read it | the same wrapper, unchanged |
| Assets | ROM tables and decompressors per game (`mio0`, `yay0`, inflate) | the disc's ISO 9660 file system, then each game's archives; `.chd` needs a decompressor (libchdr is BSD-3-Clause, so it can be compiled to WebAssembly for the sandbox) |
| Verify | TAS replays in BizHawk (`gameslate drive tas`), attract demos, saves via boot recipes | BizHawk plays PSX movies too (Nymashock / Octoshock cores), so `drive tas` extends rather than restarts; TASVideos has PSX movies for most candidates |

The emulator: ChimeraOS ships RetroArch, so the PSX core (likely Beetle PSX or SwanStation) is
what the PC would run. DuckStation standalone keeps its RAM in one block (`g_ram` in its
`bus.h`), and LiveSplit's PS1 support finds it in DuckStation and other emulators by scanning,
which is the approach above. Which core ChimeraOS uses is to be checked on the PC.

## Candidate games (decomps and reverse-engineered sources)

Each to be checked against the player's disc before any work (`memory-offsets.md`: the decomp
must build the player's executable, or its facts are only leads). Licences are not yet checked.

| Game | Source | Why it fits |
|---|---|---|
| Castlevania: Symphony of the Night | Xeeynamo/sotn-decomp (WIP, PS1/PSP/Saturn) | exploration with a room grid map, relics, items, bosses and a completion percentage: the panels GameSlate already has |
| Doom (PSX) | Erick194/PSXDOOM-RE | the idtech1 plugin's map, secrets and items carry over |
| Final Fantasy VII | Xeeynamo/ff7-decomp (matching) | party, materia, items, locations; a large audience |
| Metal Gear Solid | FoxdieTeam/mgs_reversing | items, rations, codec frequencies, areas |
| Silent Hill (US 1.1) | shdecompilations/silent-hill-decomp | items, map memos, a town map |
| Crash Bandicoot 2 | ughman/c2c | gems, crystals, warp rooms |
| Crash Team Racing | CTR-tools/CTR-ModSDK, ctr-native | racers on the track, as Mario Kart 64 |
| MediEvil | medievildecompilation/medievil-decomp | chalices, levels |
| Frogger (1997) | HighwayFrogs/frogger-psx | small; a quick first cut |
| Driver 2 | OpenDriver2/REDRIVER2 | a city map |

## What it would take, in order

1. **On the PC** (a short session): which PSX core ChimeraOS runs, how it is launched (the N64
   wrapper's equivalent), and whether its command line names the disc image.
2. **`packages/sources/src/platforms/psx/`**: disc serial from `SYSTEM.CNF` (ISO 9660 for `.cue`/`.bin`
   first; `.chd` after), RAM found by the executable's code, the `GamePlugin` contract unchanged.
   Unit tests on a hand-made image, as the N64 tests use hand-made ROMs.
3. **`gameslate drive`**: PSX movies in BizHawk (snapshots: `ram.bin`, `screen.png`), so the TAS
   route and attract demos work as for N64.
4. **A `gameslate-psx` plugin repo** from the sdk template, first pack Symphony of the Night: room
   and position, relics and items, the castle map from the player's disc, a TAS-checked first cut.
5. The sdk needs nothing new for the first pack: the catalogue, conditions and map types are
   console-agnostic. A little-endian read helper is the one addition.

## Open questions for the maintainer

- PSX discs on the PC: are there any yet, and in which format (`.chd` is the likely one)?
- Is one plugin repo for all PSX games right, as for N64?
- Which first game: Symphony of the Night is the suggestion.

## Sources

- [awesome-game-decompilations](https://github.com/CharlotteCross1998/awesome-game-decompilations) (the PlayStation section)
- [sotn-decomp](https://github.com/Xeeynamo/sotn-decomp)
- [DuckStation `bus.h`, a mirror at one commit](https://git.morozoff.pro/aiden/duckstation/src/commit/ab1c85790c36520606078946f4e2097952a39ed6/src/core/bus.h)
- [LiveSplit's PS1 emulator support](https://livesplit.org/asr/asr/emulator/ps1/struct.Emulator.html)
- [Ridge Racer's 100% decomp](https://www.generationamiga.com/2026/08/10/30-years-later-ridge-racer-has-finally-reached-100-decompilation/) (Japanese release only, so not a candidate)
