---
description: What a game pack must provide, the plugin→UI contract, conditions, and how to add a game
paths:
    - 'games/**'
    - 'packages/sdk/**'
---

# Game packs

A pack is everything about one game, in `games/<id>/`. The UI and daemon render any pack without
knowing which game it is.

## The contract: what every pack shares with the UI

| Area | What the pack declares | Status comes from |
|---|---|---|
| **Missions** | `main` / `side` groups: id, title, location, steps, optional progress counter | `done` condition |
| **Inventory** | items (id, label, icon, category, optional `count` counter shown as ×N on its slot) + layouts (`slotGrid`, `counters`; a `counters` layout with `hideMissing` leaves out counters the state lacks) | `has` / counters in state |
| **Map** | registry floorplans + pins, or `local-assets/<id>/manifest.json` locations extracted from the player's own files (merged over the registry); pins may carry `collectedBy` and `hiddenWhen` | conditions |
| **Pin rules** | `pinRules`: match pins by `at` / `ids` / `label` / `labelContains`; `collectedBy` (e.g. owl bits) and `hiddenWhen` (NPCs that move by day) | conditions (only a definite `met` counts) |
| **Collectibles** | named sets (Gold Skulltulas, Doom secrets…): name, location, `needs` text | `collectedBy` condition |
| **Counters** | hearts, keys, capacities: label, icon, value, optional max; `role` (`health`, `magic`, `armor`, `keys`) is how shared code finds them, `format: 'percent'` shows value/max, `format: 'duration'` shows whole milliseconds as 1'23"456, in chips too (sdk 0.3.13) | `counters` in state |
| **Variants** | `variants`: `{ id, label, shuffled? }` for every `variant` the decoder emits; `shuffled` withholds curated hints | `variant` in state |
| **Reference** | sections → entries (title, notes/rows) | `revealWhen` condition (absent = always shown) |
| **AI** | chips (`when` + label/prompt with `{location}`, `{difficulty}`, `{counter:id}`; a chip whose value is missing is dropped), `describeState(state)` facts → `progressFacts` in the prompt | conditions |

## Conditions

`{ has }`, `{ flag }`, `{ bit: { set, index, mask } }`, `{ counter, gte, lte }`, `{ mission }`,
`{ at }`, `{ difficulty }` (also clock phases like MM `day_1`), `{ variant }`, `{ all }`, `{ any }`, `{ not }`. There is one evaluator in the sdk. A new kind of check
means a new condition kind with a table test, not a special case in a widget.

## Files in a pack

```text
games/<id>/
  README.md          GameSupportSchema YAML frontmatter + 5 sections (builds, map, panels, gaps, verification)
  pack.ts            GamePack: id, title, build-id match, createSession, catalogue, ai
  decode.ts          raw snapshot → GameState (pure; tested with fixtures)
  decode.test.ts
  offsets.ts         memory layout, verified per memory-offsets.md (memory-read packs)
  ids.ts             game enum values → GameState ids (scenes, items, difficulties)
  data/              generated or large data tables (lint's max-lines is off here)
  catalogue/*.ts     items, missions, collectibles, counters, reference
  ai.ts              chips + describeState
  source.ts          memory reader (GamePlugin), listed in a games/plugins/<id>/live.ts
  tools/             registry builder (`build-registry.ts`, run by `yarn registry:build`) and
                     local asset extractor (listed in its plugin's assets.ts → `gameslate extract-assets <id>`)
  fixtures/          snapshot fixtures for tests
```

A pack reaches the app only through its plugin's `games/plugins/<id>/live.ts`, which runs in the
daemon's QuickJS sandbox: no Node APIs, no `Buffer`, nothing but `GameMemory` reads (the bundle is
built for a neutral platform, so a Node import fails the build). The daemon serves the pack's data
and runs its code (`describeState`, `ui.statusStrip`, `ui.timelines`) in the sandbox over the
live state; the web app never imports `games/`. `games/index.ts` remains for tests and tools.

Registry builders emit byte-stable output. The Python-compat helpers in `games/shared/tools/`
(`py.ts`, `py-math.ts`) exist because the builders were ported from Python byte-for-byte; new
builders don't need them.

## Adding a game

Use `/add-game`. Checklist:
1. Pick the **state source**: an open-source native port read via memory (preferred, offsets
   verified with `offsetof`), a console, a mod bridge, or saves. Never read memory of a process
   protected by anti-cheat.
2. Write the decoder against fixtures *before* touching the real game.
3. Write the catalogue. Every condition must reference ids that exist; the pack contract test
   checks this.
4. Map data: a registry builder for committed simplified data, and/or a local extractor for
   anything derived from the player's files (`data-licensing.md`). Doom is the worked example of a
   local extractor (`src/tools/assets.ts` in the gameslate-idtech1 repo: `listAssets` / `buildAsset`, returning data the
   core validates and writes).
5. Add a demo state to `tools/demo-session.mjs` and per-game checks to `tools/ui-check-demo.mjs`
   so `yarn ui:demo` covers the pack.
6. Write `games/<id>/README.md` with `GameSupportSchema` YAML frontmatter + the 5 required sections
   (`## Builds & Asset Extraction`, `## Map`, `## Vitals, Inventory, Missions & Reference`,
   `## Known Gaps`, `## Verification`), then run `yarn vite-node tools/game-support.ts --write` to
   refresh the summary matrix in `games/README.md` (`games/packs.test.ts` cross-checks both against
   the pack, sources and extractors). Plugin repos keep the same per-game `README.md` + parent
   support matrix (`gameslate-plugin support <gamesDir> --built <distDir> --write`).

## Each game makes the next one easier

Adding or fixing a game updates the plugin skills (`packages/sdk/template/claude/skills`, copied
into each plugin repo's `.claude/skills`) in the same change: a review finding, a route trick or
a decomp quirk a later game could hit goes into the build skill's "Pitfalls" list, and a driving
or verifying trick into the verify skill. Why: on 2026-12-01 three games' worth of lessons (a
linker-script-only symbol, post-finish race states, ghosts flagged as players, a CI that ran no
tests, driving RetroArch without focus) sat in agent reports and a scratch folder while the skills
went unchanged.


## Every game gets a map

The maintainer's rule (2026-12-01): a game added to GameSlate ships with map support. That means:

- **Live positions:** the player's position and heading as `position`, and other actors the game
  tracks (rival karts and racers, enemies, NPCs, other players) as `enemies`/`npcs`, read from
  the game's own structs (offsets verified as usual, never guessed).
- **A map built from the player's own files:** an asset extractor turns the game's level or
  course data into map layers in the same coordinates as `position` (Mario Kart 64's
  `mk64-assets.ts` is the worked example). Nothing derived from the game is committed.
- **A projection check:** a position read live lands on the drawn map (a route, a TAS snapshot
  or a live run), with a test where the map data allows.

A game whose play has no space to map (a single-screen puzzle such as Dr. Mario's bottle) skips
the map panel: its pack declares `panels: { map: false }` (sdk 0.3.12), the app leaves the panel
out, and its README says so. The maintainer's call (2026-12-04): a map that doesn't help the player isn't
drawn. "Not done yet" isn't a reason: the game's entry in `docs/maps-backlog.md` stays open until
it has its map.
