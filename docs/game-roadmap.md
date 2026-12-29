# Game Roadmap: Candidate Integrations

Feasibility notes for the next GameSlate titles, assessed 2026-11-27 against what's installed on
`chimeraos`. These follow the same rules as the shipped games:

- Map and asset data comes from the player's own files and is **extracted locally**, never committed.
- State is read from **open-source native ports with compiler-verified offsets** where possible
  (the Ship of Harkinian pattern). Use cooperative interfaces such as consoles or logs before
  memory reads, and never read memory of anti-cheat-protected processes.
- Single-player games only: nothing for PvP or competitive network play (`docs/which-games.md`).

**Next new games (the maintainer, 2026-12-29):** Silent Hill (PlayStation, needs the maintainer's disc),
then Twilight Princess: the PC port Dusklight first ("ok, fine for dusklight"), after a short trial of
reading it on Linux and Windows, then the GameCube disc in an emulator. North American GameCube first; the
Wii version is mirrored and a job of its own.

## What's installed

| Game | Steam AppID | Install | Data we can use |
|---|---|---|---|
| DOOM + DOOM II | 2280 | KEX re-release (Windows, Proton) + DOS originals | `DOOM.WAD`, `DOOM2.WAD`, `PLUTONIA.WAD`, `TNT.WAD` |
| DOOM 64 | 1148590 | KEX (Windows, Proton) | `DOOM64.WAD` |
| Quake | 2310 | original + KEX re-release | `Id1/PAK0.PAK`, `PAK1.PAK` (+ mission packs) |
| Quake II | 2320 | original + KEX re-release | `baseq2/pak0-2.pak` (+ `rogue`, `xatrix`) |
| Quake II RTX | 1089130 | **native Linux, open source** | `baseq2/pak0.pak` (+ retail paks) |
| Black Mesa | 362890 | **native Linux** (`bms_linux`), Source engine, closed source, VAC | `bms/bms_maps_dir.vpk` (BSP) |
| Hammerwatch | 239070 | **native Linux** (Mono/.NET), closed source | packed levels + bundled `editor/` tools |

## Feasibility

### 1. DOOM / DOOM II: **High** (best fit; start here)
- **Maps: excellent.** WAD geometry is already a 2D floorplan: linedefs and sectors give the
  automap exactly, with no 3D rendering needed. `THINGS` gives keys, items, secrets, weapons and
  enemies, with skill-level flags so difficulty-gated pins come for free. Sector heights allow
  optional 3D. Plutonia and TNT come with the purchase.
- **State:** the KEX re-release is a closed Windows build under Proton, so it's fragile to read.
  Instead, run the same WADs through an **open-source native port** (dsda-doom, GZDoom or
  Chocolate Doom) in `~/Games/Doom/`, behind the GameSlate wrapper, with offsets verified via
  `offsetof`. Read the `player_t` position, angle, health and armour, the `cards[]` keys, owned
  weapons, kill/item/secret counts, and the current episode and map.
- **Objectives:** keys, exit, and kill/item/secret percentages. Secrets are sector-tagged, so
  found and not-found can be shown per sector.

### 2. Quake: **High**
- **Maps:** BSP29 inside the user's `PAK` files is rendered locally, similar to the Zelda
  renderer (geometry plus textures). The entities lump gives items, keys, runes, secrets
  (`trigger_secret`) and monsters with skill spawnflags.
- **State:** use an open-source native port (Ironwail, vkQuake or QuakeSpasm). Read the client
  stats (health, armour, ammo, the items bitfield including keys and sigils, secrets and
  monsters found versus total), the view origin and angle, and the map name.

### 3. Quake II: **High** (and has real mission objectives)
- **Maps:** BSP v38 from `baseq2` paks; the entities give items, keys, secrets and monsters.
- **State:** Quake II RTX is already installed as a native, open-source build. RTX needs a
  ray-tracing GPU, so if this one can't run it, use **Yamagi Quake II** (native, open source)
  instead. Read the player state (origin, angles, stats) and the inventory array.
- **Bonus:** Quake II has an in-game **help computer with mission objectives**. Those strings map
  directly onto the Missions panel.

### 4. Black Mesa: **Medium**
- **Maps:** Source BSP inside `bms_maps_dir.vpk`. Needs a VPK and BSP parser and handling for
  map transitions; huge, multi-level maps. Chapters map naturally onto missions.
- **State:** a closed-source, VAC-enabled game, so **no memory reading.** Use Source's
  cooperative remote console instead: launch with `-netconport` and poll `getpos` and the map
  name, which gives position and map. Health and inventory are harder to get this way, so this
  integration would be map-and-location first.
- **Risk:** confirm netcon is acceptable for a VAC-enabled title in single-player, and check how
  well the console holds up at a 5 Hz poll.

### 5. Hammerwatch: **Low to medium** (lowest priority)
- **Maps:** easy and tile-based. The bundled `editor/` tools (`ResourceExtractor`, `LevelPacker`,
  `HammerEditor`) can unpack levels locally.
- **State:** hard. Reading a JIT-compiled .NET heap under Mono is fragile. The realistic options
  are an injected mod (patching the managed assembly to stream state over a socket) or
  save-file-only reads, which only update on save.
- **Value:** lower, because the game is already top-down with its own map view.

### 6. DOOM 64: **Medium** (bonus)
The KEX build is closed, but the open-source DOOM64EX-Plus port runs on `DOOM64.WAD`. Maps use
the same WAD-style approach as Doom.

## Other candidates on this PC (full library sweep, 2026-11-27)

### Strong: open-source engine ports + documented 2D-friendly level formats
| Game | AppID | Approach |
|---|---|---|
| **Duke Nukem 3D: 20th Anniversary World Tour** | 434050 | Build engine. Run the user's data through **EDuke32 / Raze** (native, open source). `.MAP` sectors are 2D floorplans just like Doom, with keys, secrets and items in the sprites. |
| **Blood: Fresh Supply** | 1010750 | Build engine. Run it through **NBlood / Raze** (native, open source). Same `.MAP` pipeline as Duke, so the two share an extractor. |
| **Half-Life, Opposing Force, Blue Shift** | 70 / 50 / 130 | GoldSrc. Use the **Xash3D FWGS** reimplementation (native, open source) for verified offsets. BSP v30 maps are well documented, and chapters map onto missions. |

### Good: official or established mod loaders that can stream state cooperatively
| Game | AppID | Approach |
|---|---|---|
| **Stardew Valley** | 413150 | A **SMAPI** mod streams state over the LAN, and maps come from the game's own map files. Very high companion value: bundles, villager schedules and birthdays, crops, museum. |
| **Celeste** | 504230 | An **Everest** mod streams position, chapter and room, plus strawberries and cassettes collected. That's a natural fit for the collectibles checklist UI. |
| **FEZ** | 224760 | Read from memory, no mod: the Linux version carries its own Mono (4.0.5) and its 161 levels parse (studied 2026-12-29, not built). Its Windows version is unchecked. After Silent Hill and Twilight Princess: about 48 players on Steam that day. |
| **Blasphemous** | 774361 | Its **modding API** (BepInEx-based) exposes collectibles and map rooms. |

### Medium: closed Source engine titles (same plan as Black Mesa: `-netconport` + BSP, no memory reads, VAC)
Half-Life 2, Episode One and Two, Lost Coast (220/380/420/340); Portal (400); Portal: Revolution (601360).
Map and location first. Lower value for the puzzle-chamber games.

### Emulated (non-Steam shortcuts)
| Game | Emulator | Approach |
|---|---|---|
| **GoldenEye 007 XBLA** | Xenia (Proton) | Same Rare engine lineage as Perfect Dark, which is already supported: stage and setup formats are shared and there's an N64 decomp for reference. Read guest memory at Xenia's fixed guest base (big-endian PPC). Medium, but reuses a lot of the PD work. |
| **Zelda: Phantom Hourglass** | melonDS | A DS decomp is in progress and melonDS is open source with a known RAM layout. Maps would need extracting from the ROM's NARC archives. Medium to low. |

### Not worth it (for now)
- **Unity games** are no longer here: one on Mono can be read by class and field name since #297
  (`docs/specs/unity-mono.md`), once its Mono library has a layout. IL2CPP ones still can't.
- **Closed engines with no stable state API:** Unreal, in-house engines and Unity's IL2CPP games. That
  covers DUSK, Project Warlock, Painkiller, Prey, Antichamber, Control, Alan Wake, Cyberpunk 2077, the Tomb
  Raiders, Jedi: Fallen Order, SOMA, INSIDE, LIMBO, GRIS and Little Nightmares II.
- **Anti-cheat or online-first:** Halo MCC (EAC), PAYDAY 2, Left 4 Dead 1/2, Back 4 Blood,
  Vermintide 2, Contagion, No More Room in Hell, 7 Days to Die.
- **Procedural or no map to help with:** Enter the Gungeon, Papers, Please, F-Zero GX, the Model 2
  arcade set, and MS Flight Simulator.

## LiveSplit autosplitters for this library (checked 2026-11-28)

`node tools/livesplit-lookup.mjs "<game>"` finds them; see `.claude/rules/memory-offsets.md` for how
to use them (leads to verify, never code to copy). They usually give level, game state and loading,
not position or inventory.

- **Leads for closed builds we'd otherwise skip or swap for a port:** DOOM + DOOM II (KEX, by
  signature scan, Steam/Epic/GOG/Store), DOOM 64 (KEX), Quake and Quake II Enhanced (KEX), Hammerwatch,
  DUSK, Project Warlock, Painkiller, Prey, Control, Alan Wake, Cyberpunk 2077, the Tomb Raiders, Jedi:
  Fallen Order, SOMA, INSIDE, LIMBO, GRIS, Little Nightmares II, Enter the Gungeon, Papers, Please.
- **Covered, but we'd use an open-source port anyway:** Duke Nukem 3D (EDuke32/Raze), Blood (NBlood),
  Half-Life and its expansions (Xash3D), Quake/Quake II originals.
- **Covered, but mod loaders are the better route:** Stardew Valley, Celeste, FEZ.
- **Covered, but anti-cheat rules out memory reads:** Black Mesa, Half-Life 2 and episodes, Portal
  (VAC; netcon plan stands), Halo MCC (EAC), Left 4 Dead.
- **No autosplitter:** Portal: Revolution, GoldenEye 007 XBLA, Phantom Hourglass, Antichamber,
  F-Zero GX, and our shipped TimeSplitters 2 and Perfect Dark (speedruns use the N64/PS2 originals).

## Todo

- [ ] **Doom / Doom II:** pick a native port (dsda-doom vs GZDoom), install it under `~/Games/Doom/` with the GameSlate wrapper, add Steam shortcut
- [ ] **Doom / Doom II:** WAD map extractor → per-map vector floorplans + `THINGS` pins (keys/secrets/items/enemies, skill-gated), local-only
- [ ] **Doom / Doom II:** plugin with `offsetof`-verified `player_t` / level stats; Missions = keys, exit, kills/items/secrets %
- [ ] **Quake:** pick a native port (Ironwail vs vkQuake), BSP29 top-down renderer + entities pins, plugin (stats, items/keys, secrets)
- [ ] **Quake II:** check whether Quake II RTX runs on this GPU (else Yamagi), BSP38 renderer + entities, plugin incl. help-computer objectives
- [ ] **Black Mesa:** spike `-netconport` polling (`getpos`, map name) and VAC safety; VPK/BSP map extractor; chapter-based missions
- [ ] **Hammerwatch:** spike level extraction with the bundled editor tools; evaluate state options (mod injection vs saves) before committing
- [ ] **DOOM 64:** after Doom: DOOM64EX-Plus native port + shared WAD pipeline
- [ ] **Duke Nukem 3D + Blood:** shared Build `.MAP` extractor (sectors → floorplans, keys/secrets/items); native ports EDuke32 / NBlood (or Raze for both)
- [ ] **Half-Life + expansions:** spike Xash3D FWGS on the Steam data; BSP v30 map extractor
- [ ] **Stardew Valley:** spike a SMAPI mod streaming state to the daemon (cooperative, no memory reads)
- [ ] **Celeste:** spike the Everest mod for position + collectibles → reuse the collectibles checklist
- [ ] **GoldenEye XBLA:** spike Xenia guest-memory reads; reuse Perfect Dark stage/setup pipeline

## Housekeeping
- [x] **Docs drift:** README + architecture now describe the server-side Claude proxy (`llm.json`, `/api/llm/stream`, quota). `extract-mm-local-assets.py` is now `extract-zelda-local-assets.py`; `oot_check_notes.py` is retired (TS port in `games/ship-of-harkinian/tools/`, run by `extract-assets oot`). Still to document: `yarn ui:demo` and the collectibles checklists for players.
