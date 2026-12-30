---
description: What a game pack must provide, the plugin→UI contract, conditions, and how to add a game
paths:
    - 'packages/sdk/**'
---

# Game packs

A pack is everything about one game, in its plugin repo (`plugin/<id>/`). The UI and daemon render any pack without
knowing which game it is.

## The contract: what every pack shares with the UI

| Area | What the pack declares | Status comes from |
|---|---|---|
| **Missions** | `main` / `side` groups: id, title, steps, optional progress counter; a mission's `where`, `needsText` and `reward` (text or tiers) are drawn as the labelled lines Where, Needs, Reward before its `detail` (MISSIONS-23, sdk 0.5.18; its older `location` is the Where line when `where` is absent, never both; a plugin using them requires `@gameslate/sdk` ^0.5.18, since an older core refuses all its packs). A sentence every mission of a section would repeat is the section's note instead, `missionSections: [{ section, note }]`, said once under its title (sdk 0.4.5; a plugin using it requires `@gameslate/sdk` ^0.4.5). A `ui.timelines` entry (Missions → side, the Bombers' Notebook) may give `where`, `needsText` and `reward` (text or tiers), drawn as the labelled lines Where, Needs, Reward under its `when` and before its `detail`, never run into the detail (MISSIONS-22, sdk 0.5.17; a plugin using them requires `@gameslate/sdk` ^0.5.17: an older core drops them, so the reward shows nowhere). A title that is the game's own text is committed numbered ("Star 1") and the extractor returns the real one as a `labels` output; the daemon puts it over the title in `/api/packs/<id>` and in `describeState`'s context (sdk 0.3.31); a `labels` id may also be a mission step's, which then replaces the step's text (MISSIONS-29, unreleased; an id naming nothing or more than one thing refuses the labels, MISSIONS-30) | `done` condition; optional `failed` reads Failed while `done` is unmet (a done mission stays done; either one unknown reads not tracked, sdk 0.3.37; a plugin using it requires `@gameslate/sdk` ^0.3.37, since an older core rejects all its packs) |
| **Inventory** | items (id, label, icon, category, optional `count` counter shown as ×N on its slot) + layouts (`slotGrid`, `counters`; a `counters` layout with `hideMissing` leaves out counters the state lacks) + `counterRow`, the panel's top row of key and token counts: `count` cells (a counter, two digits, muted at 0) and `held` cells (a condition: Yes / No, sdk 0.3.38; a dash before); a cell the state can't fill is left out (sdk 0.3.36). A `slotGrid` slot is an item id or `{ id, when }`, drawn only where `when` holds (a per-level item); one whose `when` is unknown is drawn not tracked and left out of the count, shown as "1/1 · 1 not tracked" (it may belong to another level, so it can't be in the total); an item takes one slot per grid (several levels: `when: { any: [...] }`), and a grid with no slot left is left out (sdk 0.3.37; a plugin using `{ id, when }` requires `@gameslate/sdk` ^0.3.37, since an older core rejects all its packs). An upgrade chain is one slot, `{ chain: [first, ..., last] }`, counted once: the latest stage held, the first missing when none is, not tracked while a stage that would decide it is unknown (ITEMS-23, ITEMS-24). An item the decoder doesn't read while it reads the rest goes in the state's `inventoryUnread`, not left off: `has` on it is unknown, its slot not tracked (ITEMS-25). Both sdk 0.5.12; a plugin using them requires `@gameslate/sdk` ^0.5.12, since an older core refuses a `chain` slot (all its packs) and drops `inventoryUnread` | `has` / counters in state; `held` conditions |
| **Map** | registry floorplans + pins, or `local-assets/<id>/manifest.json` locations extracted from the player's own files (merged over the registry); pins may carry `collectedBy` and `hiddenWhen`; a pin category's `doneWord` (`Opened` by default, `Collected`, `Activated`, `Unlocked`) names what its pins are once the game ticks them, since `collectedBy` only says the game tracks a pin (MAP-48, #144); `stillAPlace: true` on a category leaves its done pins a place to go (an opened door: routable, in the AI's list, not a find; MAP-62, #271); a pin category's `icon` is one of the sdk's `PIN_GLYPHS`, the glyphs the web draws (sdk 0.3.36). A new glyph is a core release first (sdk and web); a plugin using it then requires that sdk, since an older core rejects all of the plugin's packs. A map layer's `exploredWhen` (a condition per cell id) hides unexplored cells below spoiler level 3, each path naming its cell in the floorplan layer's `cells` (MAP-19); a pin's `cell` (a cell id of its layer's `exploredWhen`): where the layer hides that cell the pin is not drawn, named or counted until it is found (MAP-99, sdk 0.31.0; a plugin using it requires `@gameslate/sdk` ^0.31.0, since an older core strips it and draws the pin); a map layer's `placeNames` (`{ label, world, area? }`) are its places' names, drawn as text over the map and never as pins: not grouped, not tapped, an `area`'s name waiting below level 3 for the player to reach it (MAP-31, sdk 0.12.0; a plugin using them requires `@gameslate/sdk` ^0.12.0, since an older core drops them); a catalogue's `actorNotes: { file }` is a local file of each kind of enemy's facts (HP, stats, weaknesses, drops with rates, a drop's `hadWhen` ticking it once the game records it had: QUEST-12, requires ^0.11.0), an actor's `where` (lines, drawn first) and `tip` (a sentence, drawn last) longer than a `stats` value: QUEST-13, requires ^0.22.0; keyed by `actorLabelToSlug`, drawn on its pin's card and never sent to the chat (MAP-20); with each actor's `name` and `seenWhen` and the catalogue's `actorNotes.reference` it is also a Ref section (QUEST-09, QUEST-10, sdk 0.8.0), whose `namesSafe` names every actor at every level when the game's own manual lists them and keeps no record of meeting one (QUEST-14, sdk 0.22.0). Both sdk 0.7.0; a plugin using them requires `@gameslate/sdk` ^0.7.0 | conditions |
| **Co-op partners** | the state's `partners`: each other player's number (P2 up), place (a location id) and, while streamed, position; never their name, team or room (COOP-01, COOP-02, sdk 0.19.0; drawn on the Map as coloured arrows labelled Player 2 and up, COOP-05) | `partners` in state |
| **Pin rules** | `pinRules`: match pins by `at` / `ids` / `label` / `labelContains`; `collectedBy` (e.g. owl bits) and `hiddenWhen` (NPCs that move by day) | conditions (only a definite `met` counts) |
| **Collectibles** | named sets (Gold Skulltulas, Doom secrets…): name, location, `needs` text; an entry's `where`, `needItems` and `reward` (sdk 0.5.15), drawn as labelled lines Where, Needs, Reward (ITEMS-32, design rule 10), never one sentence holding all three; `reward` may be tiers, `[{ count, text }]` in rising count, drawn one a line count first (ITEMS-35, sdk 0.5.16); an entry's `when` keeps it out of the list until it holds (ITEMS-43), and a set of hundreds with `rows: 'left'` lists only what's left (ITEMS-44, both sdk 0.8.0); an entry's `mapCell` (a drawing's cell id) makes it a place on the map: its row opens the map on it, and Map Options' "<title> left" veils the cells left, a floorplan layer with `cellAreas: true` giving a cell's area where the drawing draws it only inside a bigger shape (MAP-29, MAP-30, ITEMS-45, sdk 0.10.0; a plugin using them requires `@gameslate/sdk` ^0.10.0) | `collectedBy` condition |
| **Counters** | hearts, keys, capacities: label, icon, value, optional max; `role` (`health`, `magic`, `armor`, `keys`) is how shared code finds them, `format: 'percent'` shows value/max, `format: 'duration'` shows whole milliseconds as 1'23"456, in chips too (sdk 0.3.13); a percent counter fills chip text as its card shows it, `25%` (sdk 0.3.35), with `decimals` (0 to 3) for a game that shows them, 200.6% (ITEMS-37, sdk 0.7.0); every progress count opens what's left (design rule 12): a set's `counter` or the counter's own `opens: { checklist }`, and a quantity held is `amount: true`; `progressCountProblems` warns on the rest (ITEMS-41, ITEMS-42, sdk 0.8.0; a plugin using them requires `@gameslate/sdk` ^0.8.0) | `counters` in state |
| **Variants** | `variants`: `{ id, label, shuffled? }` for every `variant` the decoder emits; `shuffled` withholds curated hints | `variant` in state |
| **Reference** | sections → entries (title, notes/rows; an entry that isn't a catalogue item may name its own picture, `icon`, drawn where an `item`'s is, the item's winning when both are given: QUEST-08, sdk 0.5.18); an entry's (and an `itemGuide` entry's) `where`, `needsText`, `needs` (item ids) and `reward` (text or tiers) are drawn as the labelled lines Where, Needs, Reward before its uses and notes (ITEMS-34, QUEST-07, sdk 0.5.16); a plugin using `needsText` or `reward` there, or tiers anywhere, requires `@gameslate/sdk` ^0.5.16 | `revealWhen` condition (absent = always shown) |
| **AI** | chips (`when` + label/prompt; `revealWhen` keeps a chip back below spoiler level 3 until it holds, SPOILERS-26, sdk 0.7.0 with `{location}`, `{difficulty}`, `{counter:id}`; a chip whose value is missing is dropped), `describeState(state, context)` facts → `progressFacts` in the prompt; name a mission with `context.missionTitle(id)` so the AI says what the panel shows | conditions |
| **Spoilers** | The player's level per game (design rule 11, `docs/specs/spoilers.md`) decides what each page, the map and the chat draw of what isn't found; a pack says when a thing is safe to show with `revealWhen` (a condition) on an item, a checklist entry and its set, a counter, a layout (`slotGrid`, `counters`), a mission, a walkthrough chapter and step, a Ref entry (as before), a pin and a pin rule; a pin's `context` (what a chest holds) apart with `contextRevealWhen`; the area a pin is in or leads to with `area` (a location id: the pin is unseen until the area is visited); a pin's `storyLayer`, which a pin rule matches with `match.storyLayer` (sdk 0.6.0; a plugin using any of them requires `@gameslate/sdk` ^0.6.0, since an older core refuses all its packs). Setting nothing behaves sensibly: a title that names an unseen thing is held back with it. Always-shown text names places, not bosses or twists; `spoilerProblems(catalogue)` lists text that gives a gated name away, and the template's pack test asserts it's empty | conditions; found and reached are always shown |

## Conditions

`{ has }`, `{ flag }`, `{ bit: { set, index, mask } }`, `{ byte: { set, index, eq } }` (the whole
byte equals `eq`, sdk 0.3.36), `{ counter, gte, lte }`, `{ mission }`,
`{ at }`, `{ difficulty }` (also clock phases like MM `day_1`), `{ variant }`, `{ all }`, `{ any }`, `{ not }`. There is one evaluator in the sdk. A new kind of check
means a new condition kind with a table test, not a special case in a widget.

## Files in a pack

```text
plugin/
  manifest.json      plugin id, version, the games it serves
  live.ts            the packs and memory sources (bundled to live.js, run in QuickJS)
  assets.ts          optional: local asset extractors (`gameslate extract-assets <id>`)
  registry/games/<gameId>/   committed map data we produced: manifest.json, hints.json, maps/*.svg
  <id>/
    README.md        GameSupportSchema YAML frontmatter + 5 sections (builds, map, panels, gaps, verification)
    pack.ts          GamePack: id, title, build-id match, createSession, catalogue, ai
    decode.ts        raw snapshot → GameState (pure; tested with fixtures, beside it)
    offsets.ts       memory layout, verified per memory-offsets.md (memory-read packs)
    catalogue.ts     items, missions, collectibles, counters, reference
    source.ts        memory reader (GamePlugin), listed in live.ts
    fixtures/        snapshot fixtures for tests
tools/               dev-machine builders (registry data), probes
```

`plugin/live.ts` runs in the daemon's QuickJS sandbox: no Node APIs, no `Buffer`, nothing but
`GameMemory` reads (the bundle is built for a neutral platform, so a Node import fails the build).
The daemon serves the pack's data and runs its code (`describeState`, `ui.statusStrip`,
`ui.timelines`) in the sandbox over the live state; the web app never imports plugin code. The
status strip's `detail` is spelled out; an optional `detailShort` is its shorthand, shown where
the strip is under 440 px wide (sdk 0.3.38; refused without `detail`). The
build skill (`packages/sdk/template/claude/skills/build-gameslate-plugin/`: `SKILL.md` and the
files it lists) is the full how-to.

## Adding a game

Use `/add-game`. Checklist:
1. Pick the **state source**: an open-source native port read via memory (preferred, offsets
   verified with `offsetof`), a console, a mod bridge, or saves. Never read memory of a process
   protected by anti-cheat. First check the game against `docs/which-games.md` (single player, no
   anti-cheat, nothing for playing against people) and write down what you checked.
2. Write the decoder against fixtures *before* touching the real game.
3. Write the catalogue. Every condition must reference ids that exist; the pack contract test
   checks this.
4. Map data: `plugin/registry/games/<gameId>/` for committed simplified data we produced, and/or a
   local extractor for anything derived from the player's files (`data-licensing.md`). Doom is the worked example of a
   local extractor (`src/tools/assets.ts` in the gameslate-idtech1 repo: `listAssets` / `buildAsset`, returning data the
   core validates and writes).
5. Add a demo state to `tools/demo-session.mjs` and per-game checks to `tools/ui-check-demo.mjs`
   so `yarn ui:demo` covers the pack.
6. Write the game's `README.md` with `GameSupportSchema` YAML frontmatter + the 5 required sections
   (`## Builds & Asset Extraction`, `## Map`, `## Vitals, Inventory, Missions & Reference`,
   `## Limitations`, `## Verification`), then refresh the plugin's support matrix
   (`gameslate-plugin support <gamesDir> --built <distDir> --write`).

## A guide's text

A pack's guide text (walkthrough, Reference, item guide, hints) is drafted by the `guide-writer`
agent (`.claude/agents/guide-writer.md`, on Sonnet) from sources gathered from **at least three
independent sites**, then wired and fact-checked by the lead or agent that briefed it. A brief
for guide work names guide-writer and the plugin repo to work from; `gameslate-plugin overlap`
fails with fewer than three sites. Why: on 2026-12-15 The Wind Waker's guide was written by a
general agent from 113 pages of one wiki: its brief didn't name guide-writer, and the agent
type existed only in the plugin repos, out of reach of agents started from the core.

## Each game makes the next one easier

Adding or fixing a game updates the plugin skills (`packages/sdk/template/claude/skills`, copied
into each plugin repo's `.claude/skills`) in the same change: a review finding, a route trick or
a decomp quirk a later game could hit goes into the build skill's side file it belongs to
(`SKILL.md` lists them; itself only when every plugin needs it), and a driving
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
- **The Map is the game's real place, not the map the game shows its player.** **Decided (the maintainer,
  2026-12-30):** "our map as a general rule should be the game not the map from the game". Draw the
  streets and rooms from the level's own geometry, collision or scenery. The game's map screen may
  say where a room lies, its floor and its name, and may be a second view. Where the real place
  can't be drawn, show the maintainer a trial of both before building on the game's map. Why:
  Silent Hill's paper map and Resident Evil 2's map pages shipped without anyone asking: no outline
  or tilt, and Silent Hill's is empty until its sheet is picked up.
  **Render is offered only where the real place can be drawn well from the game's own graphics**
  (the maintainer, 2026-12-30: "if we cannot render from their assets we dont offer render").
  Otherwise the game has Outline alone, and plain shapes are never labelled Render (Metroid
  Prime's were).
- **A projection check:** a position read live lands on the drawn map (a route, a TAS snapshot
  or a live run), with a test where the map data allows.

A game whose play has no space to map (a single-screen puzzle such as Dr. Mario's bottle) skips
the map panel: its pack declares `panels: { map: false }` (sdk 0.3.12), the app leaves the panel
out, and its README says so. The maintainer's call (2026-12-04): a map that doesn't help the player isn't
drawn. "Not done yet" isn't a reason: the game's entry in `docs/maps-backlog.md` stays open until
it has its map.
