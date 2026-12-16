---
gameId: {{id}}-game
title: {{name}}
builds:
  - id: '0000000000000000000000000000000000000000'
    label: example build
    verification: unit_only
map:
  status: open
  assetSource: local_files
  geometry: none
  layers: none
  controls:
    panZoom: false
    rotate2d: false
    tilt3d: false
  player:
    position: false
    heading: false
    roomOrFloor: false
  actors:
    enemies: none
    npcs: none
    rivalsOrPlayers: none
  pins:
    exits: false
    collectiblesOrItems: false
    objectives: false
    pointsOfInterest: false
    autoHideCollected: false
    customNotes: false
    wayfinding: false
panels:
  vitals: [health]
  inventory:
    items: none
    equipment: false
    counters: true
    icons: rom
  missions:
    main: false
    side: false
    collectibles: false
  reference: []
  timelines: false
  ai:
    stateFacts: true
    chips: false
    curatedHints: false
    wayfindNudges: false
---

<!--
  The example game's support README: what a player gets, checked against the built code by
  `yarn support` (part of `yarn run check`), which also writes this game's row in the top
  README's table. The frontmatter is the sdk's GameSupportSchema; the five `##` headings below
  are required, in this order. In a plugin of several games each has its own
  `plugin/<game-id>/README.md`. Take every fact from the code, never from memory. Delete these
  comments once the game is real.
-->

# {{name}}

## Builds & Asset Extraction

<!-- Each build the source reads (supportedBuildIds, and the manifest's `builds`), what the
     player knows it as, and how it was verified. Then what the asset code builds, from which of
     the player's files. Say where the addresses came from: the decomp, a probe, or leads. -->

The example build `0000000000…` only: replace it with the game's real build ids. The asset code
builds the Health counter's heart icon from the player's `icons.bin`.

<!-- Before reading memory, search GitHub for a decompilation of the game (and of a sister game
     on its engine), and record it with its date, as below, whatever it found. A README claiming
     there is none without a dated search fails plugin/decomp-search.test.ts. -->

Decomp search (2026-01-01): none made; this is the template's example game.

## Map

<!-- What the map draws and where it comes from, the player's marker and other actors, and the
     pins. Every game gets a map unless its play has no space to map (then `status: puzzle_panel`
     and the pack's `panels: { map: false }`). -->

No map yet (`status: open`).

## Vitals, Inventory, Missions & Reference

<!-- The counters, item grids, missions and reference the pack declares, and the AI's state
     facts and chips. A game with icons from the player's files says which picture each tab and
     counter shows: criteria about them are held by a test of the sdk's `iconUse(pack)`. -->

Health, as a number, with its heart icon from the player's files. The AI is told the health.

### Feature checks

<!-- Optional: one row per feature a player might look for, and where it is or why not. -->

| Feature | Where | State |
|---|---|---|
| Health | the Vitals strip | read live |

<!-- Optional, before Limitations: `## Caveats`, a line or two per thing that ships with a known
     gap, each linking to Limitations for the detail. What ships on with no screen check behind it
     is marked "(untested)", with a test requiring the line, until a screen check recorded in
     Verification takes it off (memory-offsets.md, 2026-12-16). -->

## Limitations

<!-- Written for the player. Each top-level bullet starts with one of these labels, in this
     order, and a label with nothing under it is left out: **Not tracked:** (shown, but its done
     or collected state isn't read), **Not shown:** (in the game, nowhere in the app), **Can be
     wrong:** (when it misreads, and what the player sees), **Not supported:** (builds, regions,
     modes). The developer detail goes after the player sentence in the same bullet. -->

- **Not shown:** the map, items and missions: the example reads only health.
- **Not supported:** any real build of the game; nothing known beyond the builds listed above.

## Verification

<!-- How each build was checked: unit tests on fixtures, attract demos, a TAS replay, a live
     route (verify/*.json), or play. Name the run and its date. -->

- Unit tests only: `plugin/live.test.ts` reads health from a fake memory in the core's sandbox.
