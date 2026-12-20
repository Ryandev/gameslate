# To do

Ideas and parked work the maintainer wants to come back to. Each entry says where it came from.

## A better reference system in the UI

**Parked 2026-12-08 (the maintainer).** Explore a richer Reference panel before adding more game
rules to packs:

- **General rules and mechanics:** a place for how a game works (type matchups, damage rules,
  cup rules), not only lists of entries.
- **A guide system:** a guide split into sections, each crossed off from game state as the player
  gets through it (the same conditions that mark missions done today).

**Waiting on it: Pokémon Stadium's type chart.** A Type matchups section (for each of 15 types: double
damage to, half damage to, no effect on; 82 pairs, Gen 1's chart) was written in our own words and
checked against the battle engine's own table (`D_8438ACF0` in fragment62) by a snapshot-gated
test. It is held on the local gameslate-n64 branch `stadium-typechart-held` (commit 8644b9e), not
pushed. Before it ships, decide one of:

1. commit game-wide rule tables like this as text, and record that in `data-licensing.md` (a
   whole table goes beyond the 2026-12-06 "rules stated as text" decision);
2. build them on the player's PC from their ROM (an extractor), so nothing is committed;
3. leave them out.

Note: the held branch also turns Stadium's map panel off, which has since shipped on its own
(n64 0.127.0); take only the chart from it.

## Nice to have: the map fills the screen on load

**Parked 2026-12-08 (the maintainer: "nice to have, later; bigger wins first").** Decided
(2026-12-08): when the map loads it fills the screen rather than fitting the level's width. On a
portrait phone a landscape level leaves empty bands above and below (`docs/ui-polish-notes.md`
item 2, `.harness/demo-doom-map.png` from `yarn ui:demo`). The first view is a cover fit (the
larger of width-fit and height-fit), centred on the player if they're on this map, else on the
level, clamped to its edges, north up. Later pans and zooms are the player's; pinching out still
reaches the whole level.

The core is small (the camera starts at zoom 1 in `useMapCamera.ts`). The rest is making the UI
checks, which open at zoom 1 with every pin in view, and the follow, trail and nudge zooms still
behave. An agent's unfinished, unchecked and unreviewed attempt (10 files, +340/−37: the camera
and view hooks, `map/map-focus.ts`, `MapChrome.tsx`, tests, three `tools/ui-check-*.mjs`) is saved as
`.git/map-fill-wip.patch` (untracked, this clone only), made against 63ba3e8: `git apply` it on a
branch from there, or start over.
