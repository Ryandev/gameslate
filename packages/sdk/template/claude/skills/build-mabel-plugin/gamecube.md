# GameCube

Read for a GameCube game.

- **GameCube models (J3D) look right only through their TEV.** A room's floor texture is often
  multiplied by a register the game loads at run time (The Wind Waker's C0 and K0 come from the
  stage's light palette, not the file: drawn with the file's own registers whole dungeons came
  out black), so read the material's TEV stages, load the registers the game loads, and bake
  each material's texture through them at full light, leaving each corner the share of that
  light its colour lets through (mabelguide-gamecube's `tev.ts`, `scenery.ts`). Place each room's
  models where the stage puts them (TWW's MULT: sea islands and some dungeon rooms are modelled
  about their own origin), and cut a top-down render to the floor's collision: a ceiling more
  than a step over the ground hides the room.
  Take J3D's own defaults for an unset index (a constant colour is white, a channel takes the
  material colour: J3DMaterialFactory), take alpha from its own channel entry, and refuse a TEV
  setting the baker doesn't evaluate instead of treating it as an add: on the US disc two
  places' materials used comparison stages (Jabun's Cave, Mother and Child Isles), found only by
  a whole-disc run. Run the gated disc test over every listed asset on the PC before landing.
   **A disc's archives (The Wind Waker in mabelguide-gamecube, 2026-12-15).** A GameCube game's
   menu pictures are BTI files in a RARC archive (`res/Msg/itemicon.arc`); the decomp's tables
   name each file (`d_item_data.cpp`'s `item_texture_tbl`, `d_menu_collect.cpp`'s `triTex`), so
   commit the names, find each by its name in the archive (exactly one match, or throw) and decode
   with the shared GX texture code in `plugin/gamecube/`. Read the pause menu's own draw code for
   which picture a slot shows: Quest Status draws the Master Sword with its first picture and
   every song with the baton, and a get-item picture like `get_rupy` is a grey shape the game
   tints, so leave it to the app. In the disc-gated test, group the outputs by their pixels and
   pin the groups that share one: water and forest water are one picture in two files, and a
   wrong read shows as many ids on one picture. Its mean luminance is pinned there, beside the
   ungated contrast test, so a theme change is still checked without the disc.
   **GameCube textures:** CMPR's middle colours are 5:3 blends (`(5a + 3b) >> 3`), not DXT1's
   thirds; with the ends not in order, index 3 is the midpoint made clear; I4 and I8 take their
   intensity as alpha too (facts as Dolphin decodes them; take no code from it, GPL).

## Pitfalls seen in real plugins: GameCube

- **A GameCube decomp's probe is C++ and its symbols are dtk's.** `mabel-plugin addresses`
  reads ld maps and splat files, not dtk's `symbols.txt` (`name = .bss:0x…; // size:0x…`), so
  The Wind Waker got its own runner (mabelguide-gamecube's `tools/probes/tww-probe.mjs`, 2026-12-14):
  `clang --target=powerpc-eabi -x c++ -std=c++98 -nostdinc -nostdinc++` with the decomp's include
  folders and its `VERSION` define, `-Dprivate=public -Dprotected=public` to name private fields,
  and empty stubs for the build-generated `res/…` headers. Read back only the probe's own
  constants: the headers define a few of their own. Check `sizeof` of the struct a global is
  against the global's `size:` in `symbols.txt`.
- **Read the shared saves before running them, as the card holds them.** A `.gci` is the game's
  save struct as it writes it to the card, often a packed copy (`dSv_player_c_PACKED` in Wind
  Waker: everything after a padding gap sits 2 bytes earlier than in memory), so decode it
  offline with the packed layout to pick saves at the progress a run needs, and never take its
  offsets for memory's. Each Wind Waker `.gci` holds three Quest Logs at different points: one
  file, three saves to choose from (2026-12-14). A shared card answers some questions free (its
  save titles name the chapter), and one save can hold two copies of the state: read the later
  (mabelguide-ps1, 2026-12-23).
- **Check the copy on the first day with `mabel drive disc-check <disc.iso>`.** A repacked image can have the right id, revision and
  `main.dol` sha1 and still not start: the drive reads from multiples of 4 bytes, and 730 of one copy's files lay between them. A builder
  that reads bytes sees nothing wrong with it (Luigi's Mansion, 2026-12-31). What the files hold has no checksum: look up the image's sha1 it prints.
- **Mixing textures is most of a GameCube map's time.** A mix is mostly a straight line between two shades: prove it with five sample
  points, then use a table of 256. Draw the highest triangles first and pass over what they cover. A colour register keeps its low eight
  bits, so a number over 255 wraps: held at 255 it made ponds black (Pikmin, 2026-12-31).
- **A surface code may say which ground the player slides off.** Look for it before guessing by steepness, then keep the pieces the game's own
  paths touch. Read what the game does with each value: one of Pikmin 2's two only carries down whoever stands still, and leaving it out took the way to a cave
  off the Map. A disc test asks that every pin has ground under it (2026-12-31).
- **A model that draws white may have a second light channel read as full.** Read how many channels the material lights and what
  each starts from, before blaming its texture (Pikmin's creatures, 2027-01-01).
