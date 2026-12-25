# PlayStation

Read for a PS1 game. Its build ids are in `addresses.md`.

## Pitfalls seen in real plugins: PlayStation

- **People from the stage's own entity layout, not from a guide's screenshot.** A PS1 stage
  overlay lists each room's entities (`LayoutEntity`: x, y, id, slot, params); the id is the
  `EntityUpdates` table index plus one, and sotn-decomp's `e_init.c` comments count from 0 in
  some stages and from 1 in others, so compute the index, don't read the comment. A header
  without a layout pointer (SotN's Castle Center) has its table where the build's splat config
  names it; a boss overlay's room header gives a scene's room. Expect the count the game has,
  inside the zone's rooms, and fail the asset otherwise: a params filter left out found the
  Ferryman twice as often. Name a person once the game's own met flag is set (gameslate-ps1
  SOTN-19, 2026-12-17). Names over a whole map are `poi` pins with the area as `area`, so they
  wait for the area like its pins (as Wind Waker's sea sectors).
  Every reader of that layout (people, relics, pickups) takes the same table lookup: SotN's relic
  pins read only the header's pointer and skipped eleven stages silently, so five relics had no
  pin while the people reader found those stages' tables; a room that lists entities and has no
  table found throws. An item can sit inside another entity (SotN's Alchemy Laboratory glass
  cases: params index a relic table in the overlay), so a gated disc test lists what in play has
  no placement, and names why each (bought, a boss's reward) (gameslate-ps1 SOTN-36).
- **Run the game's own routine off the disc when a formula or a place is unclear** (gameslate-ps1's
  `plugin/psx-cpu.ts`). An entity's own code can stand it elsewhere than its layout record does
  (Symphony of the Night's Castle Keep lift, SOTN-55, 2026-12-25).
- **Draw what a room sets up at each of its ways in on every screen of it,** and look at the joins: an
  object that draws one screen at a time stops short of the next, so take the rows between from the
  screen half way (SOTN-78, SOTN-79, 2026-12-25).
- **A comparison with the game's screen that skips poor matches must also list the rooms that never
  matched.** Otherwise a room drawn wrong everywhere reads as one no recording visited (Legend of
  Mana's drawn scenes, 2026-12-25).
