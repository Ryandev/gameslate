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

- **Support the file players download, and try that file.** Doom's plugin read one build of our own for
  weeks while the README named the version everybody else gets (a newcomer's test, 2026-12-29). To prove
  the project's own download: rebuild its CI's build from the tag until the code and data are the same
  byte for byte (the source path and the linker's run path count too), and take the offsets from that
  build's debug info. Keep the script: it refuses another build id or a moved tag.
- **Compare the screen and the memory at one moment:** stop the game you started (SIGSTOP by its PID),
  with the engine's own coordinates shown, then read both.
- **Texture packs:** a port's HD packs (`mods/*.o2r`) replace textures. Read them the way the game
  does, from its source: in the libultraship ports the pack loaded **last** wins, in the order of
  the mod menu's list (`EnabledMods`, split by `|`), then any pack not on it, by path. A picture
  under `alt/` in **any** archive beats a plain one in any, only while the port's alternate-assets
  switch is on; its key and default differ per port. A pack is an untrusted download: check every
  size it claims, draw the game's own picture for a bad one, and time its map against a no-pack
  build in the real sandbox (one took 368 s, now 18; 2026-12-26).
- **A time budget counts every step a hostile file can lengthen** (opening, unpacking, decoding,
  resizing), with a test that slows each in turn; a fix for one hostile stream is tried on its
  siblings too (2026-12-26).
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
- **Run a port's official Linux build on the dev machine before asking for the gaming PC.** Start
  `Xvfb :97 -screen 0 1280x960x24 -fbdir <folder>`, then the unpacked program with that `DISPLAY`,
  `LIBGL_ALWAYS_SOFTWARE=1`, `SDL_AUDIODRIVER=dummy`, and a `HOME` and `SHIP_HOME` of its own. A library it
  lacks can be unpacked beside it (`apt-get download`, `dpkg-deb -x`), with no root. The screen is the XWD
  file in `<folder>`. Reach a place with the port's boot-to-warp setting, and hold the numbers against its
  Save Editor. Stop both by the ids you started. Why: 2 Ship 5.0.1 was seen in step this way in minutes
  (2026-12-26).
- **Look at the port's newest release before a launch,** not only the one you support, and at how many
  download it: 2 Ship 5.0.1 had been out four months, unread (2026-12-26).
- **An enemy's full health may be the port's own note, not the actor's** (Ship of Harkinian and 2 Ship
  keep `ActorMaximumHealth` in an object extension for their health bars). Ship of Harkinian has none
  for a boss, whose code sets the number, and King Dodongo keeps his own count of what's left. The note
  can also be taken before the enemy sets its own: list where each listed enemy's code sets its health,
  in a table test that fails on one added unread, and look in play at one never touched, which must
  read full. Why: a Skulltula sets 2 once its object has loaded, after 2 Ship noted the default 8, so
  it showed 2 of 8 untouched; a run that took the note for the truth had passed it (2026-12-25).
- **Ask for the program's memory list again on every poll.** A port maps its heap after Mabel attaches: with the first list kept,
  Dusklight read as "Menus" for a whole run with every item unknown (Twilight Princess, 2026-12-29). A made-up game in a test maps
  its heap late too, or it hides this.
