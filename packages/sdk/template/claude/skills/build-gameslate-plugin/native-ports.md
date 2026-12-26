# Native ports

Read for an open-source port that runs as its own program (Ship of Harkinian, 2 Ship 2 Harkinian, dsda-doom).

**Open-source ports.** Compile a probe against the game's headers: print `sizeof` of a big struct
(it must equal what the shipped build uses) and the `offsetof` of each field. Put each value in
`offsets.ts`, with a comment naming the struct field and where the number came from. Header
comments like `/* 0x0E9C */` are not a source, and never carry N64 decomp offsets onto a 64-bit PC
port (pointer widening shifts every downstream member: Perfect Dark's `chrdata` grows `0x354 → 0x3d0`
and `floorroom` moves `0x2b2 → 0x2fe`).
Then check the probe was compiled the way the code that owns each global was: every struct you
read has one `sizeof` across all the build's translation units (`llvm-dwarfdump --debug-info`
on its debug info), and each global's size in the map is count × `sizeof`. Chocolate Doom's
WebAssembly build had two `player_t` layouts, 268 and 288 bytes, from one include-order
difference (memory-offsets.md, "The decomp route"; 2026-12-13).

## Pitfalls seen in real plugins: Native ports

- **Texture packs:** a port's HD packs (`mods/*.o2r`) replace textures. Read them the way the game
  does: packs first, in name order, each preferring its `alt/` asset, then the base archive.
  Otherwise you overwrite HD output with vanilla.
- **Zelda doors: a `Door_Shutter`'s type holds from `sides[1]` into `sides[0]`** (swapped in the
  front room); a door's lock state needs the scene's switch flags streamed. Ways between floors:
  `maps.md`, "A nav graph is one map floor's".
- **To place Link headless, warp through the respawn record;** writing his position gets clamped
  by wall checks. Get past a place's first-visit scene before counting exit runs
  (Zelda 0.8.19, 2026-12-23).
- **`gs-game press` and `gs-game recipe` don't drive the two Zelda ports** (2026-12-23).
- **Read a port's own list of loaded files, not its command line** (Doom, 2026-12-23).
- **`gs-game headless --under` with its own save and home folders;** compare the player's files
  before and after.
- **An enemy's full health may be the port's own note, not the actor's** (Ship of Harkinian and 2 Ship
  keep `ActorMaximumHealth` in an object extension for their health bars). Ship of Harkinian has none
  for a boss, whose code sets the number, and King Dodongo keeps his own count of what's left. The note
  can also be taken before the enemy sets its own: list where each listed enemy's code sets its health,
  in a table test that fails on one added unread, and look in play at one never touched, which must
  read full. Why: a Skulltula sets 2 once its object has loaded, after 2 Ship noted the default 8, so
  it showed 2 of 8 untouched; a run that took the note for the truth had passed it (2026-12-25).
