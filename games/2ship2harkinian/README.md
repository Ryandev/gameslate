---
gameId: 2ship2harkinian
title: "The Legend of Zelda: Majora's Mask"
builds:
  - id: 6d7eb1038a1eab8e024a0fa78c02b9ac4ccdff86
    label: 2 Ship 2 Harkinian 4.0.2 (Linux x64)
    verification: live_played
  - id: NZSE.0
    label: N64 US ROM in emulator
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
  vitals: [hearts, magic, clockMinutes, strayFairies, smallKeys]
  inventory:
    items: full
    equipment: true
    counters: true
    icons: extracted_hd
  missions:
    main: true
    side: true
    collectibles: true
  reference: [songs_utility, songs_story, cycle_persistence, transformation_forms, bank_and_smithy]
  timelines: true
  ai:
    stateFacts: true
    chips: true
    curatedHints: true
    wayfindNudges: true
---

# The Legend of Zelda: Majora's Mask

## Builds & Asset Extraction

- **Native PC (`6d7eb103…`)**: 2 Ship 2 Harkinian 4.0.2 (`2s2h.elf` on Linux x64), offsets verified via `games/2ship2harkinian/tools/probe-2ship.c`.
- **N64 Emulator (`NZSE.0`)**: US ROM (`source-n64.ts`), offsets verified via `probe-mm-n64.c`.
- **Local Asset Extraction (`gameslate extract-assets 2ship2harkinian`)**: Reads the player's `.o2r` archive(s) and loaded HD texture packs (falling back to base `.o2r` textures) to build textured 2D floorplans, 3D `GS3D` scene meshes + atlases, 4K mask/item icons, and top-down enemy/NPC actor tokens.

## Map

- **Geometry & Camera**: Textured multi-floor 2D floorplans and tiltable 3D scene meshes (`3d_mesh`), supporting pan/zoom, two-finger rotation, and two-finger pitch/tilt.
- **Live Entities**: Link's live position, heading, and room/floor, plus enemies and NPCs rendered with extracted top-down actor iconography (`tokens`) and hostile/friendly status rings.
- **Pins & Wayfinding**: Exits, Owl Statues, Stray Fairies, masks/heart pieces, custom map notes, automatic pin hiding by cycle day and collection bits (`owls`, `pinRules`), and multi-waypoint wayfinding HUD suggestions.

## Vitals, Inventory, Missions & Reference

- **Vitals & Status Strip**: Live 3-day clock, Day/Night phase badge, and hours-until-Moonfall countdown bar (`ui.statusStrip`), alongside hearts, magic, bottles, wallet/quiver/bomb-bag tiers, Stray Fairies, and Small Keys.
- **Inventory**: 24-slot Pause Mask Grid, 4 transformation masks & Boss Remains, items, and capacity counters with extracted HD icons.
- **Missions & Timeline**: Split **Main Quests** (Four Regions + Moon) and **Side Quests** (20 masks & notebook events), **Owl Statues** collectibles checklist, and a live **Bombers' Notebook** schedule timeline (`ui.timelines`) marking events `now`, `soon`, `missed`, `later`, or `done` against the current 3-day clock.
- **Reference & AI**: Utility & Temple Ocarina melodies, Song of Time persistence table, transformation abilities, Bank/Smithy thresholds, curated 3-tier hints, and multi-wayfind nudge buttons.

## Known Gaps

- Only 2S2H 4.0.2 Linux x64 and N64 US (`NZSE.0`) are probed; Japanese/PAL N64 revisions and Windows 2S2H builds are not yet supported.

## Verification

- Verified live on ChimeraOS (`2s2h.elf` 4.0.2, Clock Town & Woodfall Temple) and via `games/2ship2harkinian/verify/mm-n64-lost-woods.json`.
