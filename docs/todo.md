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
test. It is held on the local mabelguide-n64 branch `stadium-typechart-held` (commit 8644b9e), not
pushed. Before it ships, decide one of:

1. commit game-wide rule tables like this as text, and record that in `data-licensing.md` (a
   whole table goes beyond the 2026-12-06 "rules stated as text" decision);
2. build them on the player's PC from their ROM (an extractor), so nothing is committed;
3. leave them out.

Note: the held branch also turns Stadium's map panel off, which has since shipped on its own
(n64 0.127.0); take only the chart from it.
