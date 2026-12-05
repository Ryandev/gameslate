---
gameId: timesplitters-2
title: TimeSplitters 2
builds:
  - id: 8a9aa6d976cb69489e87c4330cf86369
    label: TS2 Redux / Homefront The Revolution Win64
    verification: live_played
map:
  status: done
  assetSource: registry
  geometry: vector_surfaces
  layers: multi_floor
  controls:
    panZoom: true
    rotate2d: true
    tilt3d: false
  player:
    position: true
    heading: true
    roomOrFloor: true
  actors:
    enemies: dots
    npcs: dots
    rivalsOrPlayers: none
  pins:
    exits: true
    collectiblesOrItems: true
    objectives: true
    autoHideCollected: false
    customNotes: true
    wayfinding: false
panels:
  vitals: [health, armor]
  inventory:
    items: partial
    equipment: true
    counters: true
    icons: glyphs
  missions:
    main: true
    side: false
    collectibles: false
  reference: []
  timelines: false
  ai:
    stateFacts: false
    chips: true
    curatedHints: true
    wayfindNudges: true
---

# TimeSplitters 2

## Builds & Asset Extraction

- **Supported Build (`8a9aa6d9…`)**: TimeSplitters 2 native Win64 port inside *Homefront: The Revolution* (with TS2 Redux under Proton), matched by PE build ID and read at verified RVAs (`games/timesplitters-2/offsets.ts`).
- **Map Assets**: Multi-floor schematic SVG layers extracted from all 10 Story mission `.xbr` geometry layouts (`siberia`, `chicago`, `notre_dame`, `planet_x`, `neotokyo`, `wild_west`, `atom_smasher`, `aztec_ruins`, `robot_factory`, `space_station`) via `games/timesplitters-2/tools/build-registry.ts`.

## Map

- **Geometry & Camera**: Multi-floor schematic vector floorplans (`1` to `3` vertical layers per Story level) with pan/zoom and two-finger 2D rotation.
- **Live Entities**: Player position (in metres), heading, and room/section ID, plus up to active enemies and Story Mode friendly characters/hostages (`chrPoolPtr`) as live map markers.
- **Pins**: Story objectives, gadgets, exits, and custom player notes.

## Vitals, Inventory, Missions & Reference

- **Vitals**: Health and armour meters, plus Easy / Normal / Hard difficulty.
- **Inventory**: Story gadgets (`ElectroTool`, `Digital Camera`, `Temporal Uplink`) and equipped weapon state.
- **Missions & AI**: Live primary/secondary/bonus Story objective completion and numeric progress counters (e.g. cameras destroyed, hostages rescued, consoles activated), plus gadget AI chips and curated hints.

## Known Gaps

- Arcade League and Challenge maps outside the 10 Story missions do not have floorplans.
- GameCube/PS2/Xbox emulator builds are not supported (native Win64 port only).

## Verification

- Verified live on ChimeraOS under Proton (`Homefront2_Release.exe` / TS2 Redux) and in `yarn ui:demo`.
