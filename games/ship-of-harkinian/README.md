---
gameId: ship-of-harkinian
title: "The Legend of Zelda: Ocarina of Time"
builds:
  - id: 0cd3fd52dd8834afa2fee593e555cb3ea893fab2
    label: Ship of Harkinian 9.1.2 (Linux x64)
    verification: live_played
  - id: CZLE.2
    label: N64 US 1.2 ROM in emulator
    verification: live_route
map:
  status: done
  assetSource: local_files
  geometry: 3d_mesh
  layers: multi_floor
  controls:
    panZoom: true
    rotate2d: true
    tilt3d: true
  player:
    position: true
    heading: true
    roomOrFloor: true
  actors:
    enemies: tokens
    npcs: tokens
    rivalsOrPlayers: none
  pins:
    exits: true
    collectiblesOrItems: true
    objectives: true
    autoHideCollected: true
    customNotes: true
    wayfinding: true
panels:
  vitals: [hearts, magic, rupees, smallKeys, skulltulas, bottlesOwned]
  inventory:
    items: full
    equipment: true
    counters: true
    icons: extracted_hd
  missions:
    main: true
    side: true
    collectibles: true
  reference: [songs, warp_songs, age_items, time_travel]
  timelines: false
  ai:
    stateFacts: true
    chips: true
    curatedHints: true
    wayfindNudges: true
---

# The Legend of Zelda: Ocarina of Time

## Builds & Asset Extraction

- **Native PC (`0cd3fd52…`)**: Ship of Harkinian 9.1.2 (`soh.elf` on Linux x64), offsets verified via `games/ship-of-harkinian/tools/probe-soh.c` against SoH's headers.
- **N64 Emulator (`CZLE.2`)**: US 1.2 ROM (`source-n64.ts`), offsets verified via `probe-oot-n64.c`.
- **Local Asset Extraction (`gameslate extract-assets ship-of-harkinian`)**: Reads the player's `.o2r` archive(s) and optional HD texture packs (preferring loaded HD packs and falling back to original `.o2r` textures) to generate textured 2D floorplans, `GS3D` 3D scene meshes + texture atlases, 4K item icons, top-down actor tokens, and `check-notes.json` logic notes. Schematic floorplans in `gameslate-registry` serve as an immediate fallback before extraction runs.

## Map

- **Geometry & Camera**: Textured top-down floorplans and full 3D scene meshes (`3d_mesh`) with multi-floor layer switching (`multi_floor`), pan/zoom, two-finger 2D rotation, and two-finger vertical tilt to inspect 3D room geometry.
- **Live Entities**: Link's position, heading, and room/floor, plus live enemies and NPCs rendered as top-down actor tokens (`actors/<id>.webp`) outlined in red (hostile) or green (friendly/NPC).
- **Pins & Wayfinding**: Exits, chests, Gold Skulltulas, Pieces of Heart, dungeon keys/maps/compasses, custom player map notes, automatic hiding/ticking of collected chests & Skulltulas (`gs` and `chest:*` flag sets), and multi-suggestion wayfinding HUD trails.

## Vitals, Inventory, Missions & Reference

- **Vitals**: Hearts, magic meter, wallet/rupees, small keys, Gold Skulltula count, and bottles owned; Child vs Adult age and Vanilla / Master Quest / Randomizer variants (`randomizer` suppresses curated spoilers).
- **Inventory**: Complete 1:1 C-item, spell, equipment, upgrade, mask, and trade-item catalogue with Spiritual Stones & Sage Medallions slot grids and extracted HD icons.
- **Missions & Collectibles**: Split **Main Quests** (Spiritual Stones, Master Sword, Medallions, Ganon's Castle) and **Side Quests** (Biggoron Sword, Happy Mask Shop, Epona, Gerudo's Fortress & Ice Arrows, Fire Arrows, Silver & Golden Scale, Sun's Song, Song of Storms), plus checklists for Gold Skulltulas, Pieces of Heart, and Chests.
- **Reference & AI**: Ocarina melodies, Warp Songs, Child/Adult item compatibility, Time Travel notes, trade-sequence situational chips, and curated 3-tier hints with wayfind action buttons.

## Known Gaps

- Only Ship of Harkinian 9.1.2 Linux x64 and N64 US 1.2 (`CZLE.2`) have verified offset tables; US 1.0/1.1 ROMs and Windows SoH builds are not yet probed.

## Verification

- Verified live on ChimeraOS (`soh.elf` 9.1.2) and via `games/ship-of-harkinian/verify/oot-n64-links-house.json` on N64 US 1.2.
