# Maps and icons from a ROM

Read before you decode a ROM or disc: its tables, packed data, collision, textures.

### Maps from a ROM (Mario Kart 64 in mabelguide-n64 is the worked example)

1. **Follow the game's own load path** in the decomp: the table that names each level's data
   (`gCourseTable`), how each segment is stored (MIO0, raw), how it's unpacked
   (`displaylist_unpack`). Read the ROM's table at runtime and check what you read (MIO0 magic,
   segment numbers) so a different ROM fails loud.
2. **Port decoders exactly:** for a byte-coded stream, write down each opcode's argument bytes
   and how many commands it emits. Offsets into the unpacked data depend on every count being right.
3. **Draw what the player drives on:** the collision mesh, not the render lists. Use the lists the
   game collides with, apply the same filters (section flags that drop flat or upright triangles,
   vertices flagged "no collision"), keep floors facing up by winding, and colour by surface type.
   Shade by height and draw higher floors later so bridges sit over roads. Clip water and other
   wide surfaces to the ground's frame before rastering: a sea running far past a stage fills
   millions of cells of a grid sized to the stage (mabelguide-dreamcast's `clipToExtent`). Keep
   the ground's shades off blue so blue still means water, keep the player marker's white edge at
   3:1 on every shade (test it), draw one bright line at the ground's outer edge and quiet ones
   between heights, and merge pieces of a height band smaller than a few pixels into the band
   around them (the UI review of Sonic Adventure's maps, 2026-12-20).
   Read land the way the game's collision walks it, not the way it draws it: Sonic Adventure's
   `mesh_add_tree` takes a land entry's root and its children but not the root's siblings, and
   ignores the hide and unit flags. Check the turn order against the library's own rotate
   functions: Ninja's points are rows, so `njRotateXYZ` turns a point about X first, and a reader
   multiplying column points reverses the factors (a review caught it reversed, 2026-12-20).
4. **Location ids are asset ids:** lower case, digits, `.`, `_` and `-`, starting with a letter or
   digit (`AssetIdSchema`; its message says "dots and dashes", but `g5_building` is valid). The
   `locationId` the live reader reports must equal them.
5. **Place the player:** the layer's affine maps world x/z onto the drawing exactly as it was
   drawn. Find the heading convention live: drive straight, then steer one way, and compare the
   movement with the yaw (MK64: yaw θ drives along (−sin θ, cos θ)). Mirror modes negate x: put the
   player back on the unmirrored map. No emulator to drive here? Take it from an attract run's or
   a shared save's RAM dumps: in consecutive snapshots where the player ran, the direction moved
   lies between the yaw before and after (Sonic Adventure: (cos θ, sin θ) in (x, z)). Check the
   frame and its scale the same way: positions from every run should sit on a floor
   of the act's land under
   them, bar jumps. The README names the runs, never the positions or counts traced
   (`data-licensing.md`). Check the heading against movement in all four directions: a swapped or
   mirrored axis agrees in some of them (mabelguide-ps1, 2026-12-23).
6. **Look at it.** Render the SVGs (`rsvg-convert -w 500 map.svg -o map.png`) and compare with
   the game's own minimap.
7. **A game needs a registry entry** (`plugin/registry/games/<id>/manifest.json`: title,
   capabilities with `map_2d`, difficulties, item names; locations empty) before the web app shows
   extracted maps. Doom's (mabelguide-idtech1) is the pattern; mabelguide-n64's
   `tools/registry-specs.ts` writes its games' entries from the plugin's own data, and a test fails
   when the committed files drift from it. Where the pack's places are known up front, list every
   one under `locations` by name. Without the manifest the app says "Couldn't load this game's map
   data" while every test passes, so look at the real app (mabelguide-ps3, 2026-12-23). See
   "Registry data" below.
8. **No mesh traced? Map what the game itself navigates by.** Wave Race 64's course meshes sit in
   unsplit MIO0 blobs, but its buoy and AI node lists are plain 8-byte records (x, z, type,
   angle) in a raw course file, one list per difficulty: they give the course's shape, the start
   line and every buoy. Port the game's own classification of each record (jump tables, the
   flags its draw loop tests) rather than guessing from what the dots look like, and when the
   layout changes with a setting (difficulty), pin per setting with `hiddenWhen`. Lines from
   waypoint to waypoint can cut across land: draw the dense lane nodes, not the sparse "next
   buoy" chain.
9. **Tables in a code segment's `.data`** are read from the ROM at `vram − segment vram + segment
   ROM start`. Those two are linker-script symbols the `.map` reader skips: take them from the
   map's `.<segment> 0x<vram> … load address 0x<rom>` line, say so in the source, and check a
   value you know (a pointer the code loads) so a wrong mapping fails loud.
10. **Positions an unnamed decomp hides:** look for code comparing a struct's floats with world
   things (a water or floor height lookup taking `(unk44, unk4C)`, a look-ahead adding `512 ×
   unk6C`): that names position and facing. Confirm the struct's stride in the compiled code.
11. **Spline courses (F-Zero X):** when a course is control points joined by a curve, port the
   curve exactly (F-Zero X's per-point tension from `func_8009DB28`, the cardinal weights of
   `Course_SplineGetPosition`) and draw the ribbon from it: centre ± the basis' side vector
   (up × forward, the up vector banked about the tangent as `Matrix_SetAxisRotation` does) times
   each side's radius, interpolated by length along the segment. Then **follow the course from
   ROM to race**, not just the load: F-Zero X recentres the points on their x/z extent
   (`func_80074634`) and restarts the loop after the start line piece (`Course_SegmentsInit`), so
   the ROM's coordinates sat 300-450 units off every machine. Check against the game's own spline
   point for a machine (`segmentPositionInfo.segmentPos`) read live, not just its position: that
   tells "my curve is wrong" from "my track is in the wrong place". Sample all racers, not only
   player 1: 30 machines across the grid catch a sideways offset one machine can hide.
12. **Object-placement maps (Star Fox 64):** when a level is a list of placed objects, not a mesh,
   draw the list where the game's *loader* puts each one, per loader: SF64's on-rails
   `Object_Load` sets z = −zPos1 − 3000 + zPos2, while its all-range loaders use +zPos1
   (Fortuna, Corneria) or −zPos1 (Bolse, Sector Z, Venom). Pick the player coordinate in the
   same frame: on rails SF64's `pos.z` runs along the path and `trueZpos` is the Arwing's place
   among the objects (collisions compare them directly). A decomp built for another revision can
   still give asset offsets: parse every list at them in the player's ROM and refuse one that
   isn't a sorted, terminated list. Levels that switch modes (on rails → all-range boss, warp
   zones) get one layer per mode, chosen by a `roomId` the reader sets from the mode variable;
   size an arena to include how far past its edge the player can fly before turning back.
   **Every `roomId` the reader can emit needs a layer; test it.** List each mode the game can
   put each level in (grep every write to the mode variable in the decomp, not only the obvious
   one: SF64's Andross goes all-range in two places), drive the reader through them all and
   assert each `roomId` is in some layer's `rooms`. A missing layer fails silently: the SDK falls
   back to another layer and the arrow lands in the wrong place. Check each loader for extra
   terms too (Andross's alone adds zPos2).
   **Sides from the game's own checks:** allies and enemies can share an object id and AI type
   (Katina's Cornerian fighters differ from its enemies only by `animFrame`). Find the field the
   game's ally logic reads, and scope it to the levels where that logic runs.
13. **Stale pointers at a level change:** a player pointer and mode variables can still hold the
   last level's values for a few frames. Gate position on the game's own "level running" state
   (SF64's `gPlayState == PLAY_UPDATE`), not on plausible-looking values, and drop cutscene states
   that fly the player off the map (level complete, warp entry). TAS snapshots taken at stage
   starts show exactly these frames; ask `drive tas` for mid-level frames too.
14. **Walkable-floor data makes the map, and its rooms pick the floor (GoldenEye).** When a game
   keeps a "where can I stand" list (GoldenEye's stan tiles: polygons, each filed under a room),
   draw that, not the render geometry, and let the room choose the layer: read the room of the
   tile under the player (`prop->stan->room`) and under each guard, put every room on exactly one
   floor (rooms that lie over each other more than a storey apart go on different floors; test
   that no room is on two), and list them in `rooms`. Heights then never have to separate floors.
   Divide by the game's own unit scale (`levelscale`) where it does. Shade height by rank, not by
   range: one far-off drop (Dam's foot of the wall, 270 m down) flattens a linear scale.
   **Floors cut from one stacked mesh, with no list of rooms:** find the floor heights from the
   ground, and give each candidate cut a minimum worth: refuse one that separates too little to
   earn a floor button, or costs more than it separates. Before picking the floor by the game's
   area value, check whether it changes at a seam walked on foot. A drawing test needs three floors:
   with two, "the others" is one (mabelguide-ps3, mabelguide-dreamcast, 2026-12-23).
15. **Compressed files need the game's decompressor in the sandbox.** There is no zlib there:
   GoldenEye's files are 0x1172 + raw DEFLATE, so `plugin/inflate.ts` is a small DEFLATE port
   tested against node's zlib (stored, fixed, dynamic). The tables naming the files can sit in a
   compressed data segment too (GoldenEye's `.cdata`): unpack it once per run and read the
   tables at `vaddr − segment vaddr`, checking what you read (the empty first entry, each
   entry's index) so a wrong mapping fails loud. A run over all 20 stages took 5 s in the sandbox.
16. **A sister game's decomp is leads, not facts (Castlevania: Legacy of Darkness).** No decomp
   covers LoD; Castlevania 64's (same engine) named the ideas: map overlays, a model hierarchy,
   spawn lists of actors. Every layout differed: CV64's spawn entries are 0x10 bytes of s16s, LoD's
   0x20 with f32 positions. Re-find each structure in your own ROM and RAM, and check it against
   the replay's snapshots before drawing from it. A symbol list (a recomp's `.syms.toml`) gives
   the overlay ranges; the ROM tables holding them are found by searching the ROM for those
   ranges' pointers.
   Survey the sister decomp for features too, not only for the structure you're stuck on: its
   map and object id lists and its per-map tables (exits, title cards, drops) each point at a
   panel or pin the pack doesn't have yet. Before a gap is written down as "needs a run", name the
   sources that could fill it (the decomp, the sister decomp, the ROM's own tables, the replay).
   Why: for a day LoD's other stages read "not named yet" and it had no exits, while cv64's
   `entrance_map_name_display.h` and `loading_zone.h` sat on disk (2026-12-08). The sister
   game's table may be keyed differently: cv64's title cards are a map-keyed list, LoD's a row
   picked by the placed card actor's variable, so search for the actor whose (map, variable)
   pairs line up with the known ids, not for the list's shape. A per-map row table is found by
   searching the overlay for s16 triples near a known actor's spawn positions, then the ROM for
   pointer words a little before the first hit (row 0 can start earlier), and confirmed by the
   actor's init loading it at +4 × map. Text in an unknown encoding is found by searching for a
   known word's character-to-character differences at u8 and u16 widths (LoD: u16, ASCII − 0x20).
   A segment-0x0F overlay addresses its data as `0x0F00xxxx` (the file offset) while its RAM base
   moves, so match it in RAM by content, not address.
17. **When the render lists sit in the wrong place, compare with what the game built.** A room
   file whose triangles miss the player's floor in most rooms is placed at run time. Walk the RAM
   for the nodes the game drew that frame (LoD's 0xB8-byte model nodes: display list, file,
   matrix pointer), group them by what put them there (a culling grid's lists drawn at the
   origin; pieces placed by spawn entries), then rebuild each placement from the ROM and assert
   it equals the matrix in RAM. Display lists can carry their own G_MTX loads: walk them with a
   matrix stack rather than assuming identity. Name the opcodes a walker may skip: log every
   opcode over every list the maps build, allow by name only the render state found there
   (texture, combine, other modes, syncs, tiles, loads, colours), and throw on anything else with
   its opcode and offset, so a G_QUAD, G_BRANCH_Z or G_MOVEWORD in another build stops the build
   instead of dropping triangles. Read the microcode's own text in the ROM ("RSP Gfx ucode
   F3DEX fifo 2.06" is F3DEX2, 32 vertex slots) before sizing the slots. The check then counts every play snapshot: on a
   floor, above one, below every one, or over none, with a named reason per frame (a boat, a
   lift), never a percentage: the "below" list catches a piece put at the wrong height.
   To find which actors draw geometry, match nodes to spawn entries by position: a node whose
   local position (LoD: +0x50) equals an entry's, to a hundredth, is that entry's, and its display
   list, scale and turn say how it draws. Do it over every snapshot and group by actor before
   writing a rule: Foggy Lake's "boat" turned out to be five fixed walkway nodes (actor 0x225,
   piece 12 at each entry; 2026-12-08), while other actors' entries varied per map. Segment 6 is
   the node's own asset file, not always the room file (the player's body uses it too), so check
   the node's file word before reading its list from the room file; and a non-player node's
   matrix slot can be all zero, so place it from its position and scale fields instead.
   When an actor's lists aren't in the piece table, find the run of them in its map's overlay
   (LoD's 0x238: 16-byte entries, top list, colour, base list, colour, at 0x802E8B18) and pin the
   code that loads it: scan the overlay for a `lui`/`addiu` pair (or `lw`) whose sum is the
   table's address, and assert that instruction in the ROM test, so the table is the code's, not
   a lucky match. If no table turns up (LoD's 0x1CA: the entry it draws changes per map and per
   group of entries, and no array in the overlay or the entry's spare halfword holds it), leave
   the actor out and say so.
   Two entries can share a position, as LoD's two 0x279 planks do; tell them apart by their turn,
   because the node's angle equals the entry's variable. Treat a frame's earlier label ("boat",
   "lift") as a guess until a node shows what he stands on: LoD's were a fixed walkway and two
   pitched planks. Before saying a map has a floor somewhere else, look at the screen: LoD's final
   arena is a black void, and its 44-node lead was the boss's jointed body.
18. **Icons from a ROM, placed by a port's layouts (Ocarina of Time, Majora's Mask in
   mabelguide-shipofharkinian).** When a PC port's extractor lists each ROM file and texture (SoH's
   and 2Ship's `filelists/*.txt` and texture XMLs: file, offset, format, size), pin the port's
   source as a `downloads` entry and read those layouts on the player's PC: no offset is copied
   into the plugin. The cartridge's file table is found by its first entry (`0, 0x1060, 0, 0`) in
   the first 256 KB (OoT's at 0x7960, MM's at 0x1A500); a file's index is its line in the list.
   Majora's Mask's icon files are yar archives: a table of words, then Yaz0 blocks, where word 0
   is the table's size, each later word is a block's start counted from the table's end, and the
   **last word is where the last block ends**, so n words hold n − 1 blocks (reading it as a block
   decoded zeros and failed). Draw every icon on one contact sheet from a real dump and look at
   it before committing; it caught that bug, and it shows a wrong offset at once. An icon ref
   that names its file (`object_mag/gX`) is checked against where the layout places it. A source
   that builds only icons must be a `partial` input location (§2), or a build from it drops maps.
19. **Icons from a decomp's asset list (Super Mario 64 in mabelguide-n64).** A decomp that
   extracts its textures from the ROM lists where each one sits, per version (n64decomp/sm64's
   `assets.json`: `[width, height, bytes, {us: [block start, offset inside the decompressed
   block]}]`), and its source names them (`bin/segment2.c`'s `texture_hud_char_star`). Few
   enough to pin (Mario Kart 64's `assets/*.json` give the same: block, offset, size, format and
   palette per picture): write the offsets in, citing the decomp commit the plugin's addresses come from
   and the names, and decode them from a real dump before committing. Look first at what is 2D at
   all: Super Mario 64's caps, keys and logo are models, so its HUD's star, coin and head were all
   there was. Test that every icon the pack names (theme `tabIcons`, counters' `icon`) is one the
   extractor builds. A list read in order (Paper Mario's `tools/splat_ext/icon.yaml`: each
   icon's format and size, back to back in one ROM block) gives offsets as sums of the sizes
   before each; check the total lands exactly on the block's end (`splat.yaml`'s next segment)
   before trusting any of them. Decode with mabelguide-n64's `plugin/n64-texture.ts` (RGBA16, CI4,
   CI8). For HUD pictures, start from the HUD's own code (Banjo-Kazooie's `src/core2/fx/*score.c`
   names the asset each counter draws): the asset list's similar names (`SPRITE_LIVE_JIGGY`)
   were the collectibles as characters, with eyes. A greyscale sprite the game tints as it draws
   it has no colour of its own: leave it to the app's icon rather than guess the tint, unless the
   drawing code sets the colour itself (Banjo-Kazooie's note: vertex colours under
   G_CC_MODULATEIA in `common2score.c`), and then apply exactly that. When the
   decomp's asset tool keeps a config that names every asset with its sha1 (Diddy Kong Racing's
   `tools/dkr_assets_tool_extract.json`), find each picture's index on a real dump by that hash
   rather than counting entries in the config. Before writing a `/*! Derived from */` header,
   read the decomp's licence (`gh api repos/<owner>/<repo>/license`) and add the notice in the
   same change: a header that cites a notice the file doesn't have is a broken claim. A picture that comes out striped on every other
   row is stored line-swapped for the RDP: undo it only where the game's own flag says so
   (DKR's RENDER_LINE_SWAP), with 8-byte halves for 32-bit pixels and 4-byte ones otherwise.
   When the art sits behind sprite banks and animations (Harvest Moon 64), follow the exact chain
   the menu's own load function takes (`loadPauseScreenItemSprites`: item → animation index →
   script → animation → first frame → sheet → texture and palette) and read each header field
   at the width and byte order its parser uses: Harvest Moon 64 mixes big-endian flags with
   little-endian sizes, and a prototype that guessed both came out all one sprite. Give each
   sheet a distinct first pixel in the test's synthetic bank, so a wrong frame offset fails
   rather than decodes the same picture everywhere. Shared pictures in the game's data (one
   picture for two items) stay shared: say so in the README.
   In the ROM-gated test, build the icon asset with the maps and pin what only the ROM can say:
   that each id table copied from the decomp occurs once in the ROM, and which items share a
   picture. An image leaves `buildAsset` as raw RGBA (the sandbox swaps in its binary reference
   later), so `AssetOutputSchema` refuses it as it stands: hold every output to the sdk's
   `isValidAssetOutput` (sdk 0.4.5), which checks the pixels' length and the rest of the schema
   (the id, the purpose, a non-empty size). A bytes-only check passed bad ids and 0×0 images.
   Before writing that the game has no picture of something, find every loader of that kind of
   picture (grep the decomp for each table and function that opens one), not just the first one
   you read: Mario Golf's menu strip has Bowser's face in Metal Mario's place, but the round's HUD
   loads a face of his own (2026-12-10). The other way round, before naming a picture every
   player's files have, check it against the game's own data, not a free stand-in: idtech1 named
   the Pistol's `PISTA0` from Freedoom, which draws one, but id's IWADs never had it (the engine's
   sprite list has no `PIST`), so every Doom player's pictures failed to build (2026-12-17). A
   picture only some copies carry is optional, with a note saying which slot keeps its name. Prefer the table in the pack's own order to a reordering
   you copy by hand, and pin each copied table in the ROM-gated test.

## Pitfalls seen in real plugins: Maps and icons from a ROM

- **A table the decomp hasn't split is still in the ROM.** Quest 64's `gBossData` (8 bosses,
  0x18 bytes each) lives in an unsplit data blob. Scanning the ROM for the struct's shape found
  it at 0xD873A0: plausible map ids, zero padding, RAM pointers, and a `bossNumber` that is a
  permutation of 0..7. Pin what you take from it with a ROM-gated test (`Q64_ROM`), so the table
  is checked against the player's dump, not committed as an unchecked copy.
- **Find a ROM's script table by the command that loads it.** Super Mario 64's level-script
  segment isn't named in any header: scan the ROM on 4-byte steps for the load command's bytes
  and require every hit to agree, so another ROM fails loud instead of reading hand-copied
  linker numbers. Read a variable-length stream (SM64 collision, whose special-object records
  vary by a table in the game's code) only as far as you need, and record what that leaves out
  as a gap (its water boxes). When one place spans several levels (the Bowser arenas share
  their course), fold the level into `roomId` (level × 8 + area) and test that each level's
  rooms appear on its own place only. A level script's start position is a free projection
  check: a live read at the level start must equal it (SM64, 2026-12-05).
- **A table no symbol names: find it by its shape, strictly.** Diddy Kong Racing's asset lookup
  table is found by its layout; require exactly one match and that its sections end past the
  table, or a count word followed by zeros passes as a table of empty sections. Follow the
  decomp's spawn call to the object map it really spawns (`track_spawn_objects(…, 0)` reads
  `unkBA`, not `collectables`), and check the header width (`sizeof(uintptr_t)` words put
  entries at byte 16). Water batches are often flagged no-collision: keep them by the water
  render flag or surface type, or the lakes vanish. Before trusting a decomp function's flag
  test, count each category (surface type × flags) over the ROM: that census showed DKR's lakes
  are water-render batches flagged no-collision, and its `UNK_F` "water" a hidden height cap,
  which a fix drawn from the functions alone would have got wrong. Every start the ROM gives makes a
  projection check for every track: measure the height gap first (DKR's is 0–50, Smokey starts
  in the air) (DKR, 2026-12-05).
- **Detect a ROM's byte order from its first word, never its extension.** A `.v64` file can hold
  z64 bytes (BK, 2026-12-05).
- **Rare's indicator-byte streams** (`file_isNextByteExpected`): copy the held-back byte
  exactly; a list's indicator may be missing when its count is 0; a count can be narrower than
  its byte (6 bits in BK's setup files), so refuse larger values. offsetof can't pin a
  bitfield: confirm it by disassembling the accessor (`llvm-objdump -d`) and place it relative
  to a pinned neighbouring field (BK, 2026-12-05).
- **An asset-table entry of size 0 means "missing".** Its offset points at the next entry's
  data, so following it reads another level (two of Conker's levels showed the same spawns).
  Return null, with a regression test whose size-0 entry points at real data (Conker,
  2026-12-05).
- **Collision from display lists: port the game's walker exactly**, quirks included: Conker's
  G_VTX fills slots from `first` up to `count`, not `first + count`; G_TRI1 slots are 7 bits,
  G_TRI2/TRI4 5 bits. Prove each with a golden only the right width passes, and set the bits a
  neighbouring field's wrong mask would pick up, or mask mutations survive. Check the game's
  array sizes against the data (`verts[31]` against 32-vertex loads) and say which reading
  you take.
- **`listAssets` stays cheap** by reading only the asset table, through word-aligned windows
  converted per window to big-endian (z64/v64/n64), never the whole ROM.
- **Two compressed members back to back.** DK64's global segment is code then data, packed one
  after the other: inflate the whole ROM range and check the size equals VRAM to BSS start.
  Inflating only the first member silently drops `.data`.
- **Collision that isn't a display list.** A game can collide with more than the level mesh: read
  the function that builds its collision maps (Conker's `level_buildCollisionTris` builds map 2
  from every placed object's model), not a "list N" label in notes. Port each filter it applies
  (status bits, inactive flags), and take the placement matrix from the collision code even when
  it's hand-written asm; it should multiply out to the render path's C matrix. When a placement
  defers a field to a table in the game's data segment (Conker's `gGroupedObjectDefaults`),
  unpack that segment from the player's ROM, check its size against the linker layout, confirm
  every entry once in a scratch test against the decomp's table, and never commit it. Check the
  new geometry by counting spawn points on a drawn floor with and without it: the count should
  rise. Pin it exactly rather than asserting that a wrong rotation lowers it: in SM64 a negated
  yaw *raised* it (points from other acts landed on the misturned object). That count can also
  be blind to rotation: markers
  often sit at a prop's centre, where turning it moves nothing (a flipped roll left Banjo-Kazooie's
  count unchanged). Pin the rotation with unit rows computed from the game's own matrix steps, and
  pin which maps gain floors, not only the total. Look for code that moves placed props after load
  (BK's `func_803515EC`): those are drawn only where they start. An object's collision pose can
  come from its behaviour as well as its placement: walk the script's data commands (scale,
  position and angle writes, a `GOTO` into the middle of another script), read every native init
  function a collision behaviour calls (match it by linker-map address), and refuse a pose write
  you can't follow, but only for objects that have a model. Two unnamed static tables from one
  `.c` file sit back to back in its `.data`: find the one with sentinels by shape, take the other
  by offset, and confirm against the `.o`'s `.data` size. Read every object map the loader
  spawns and every spawner: most of DKR's solid objects come from its second map
  (`collectables`) or are spawned by animation nodes, which hand them their own position, turn
  and size (take that transform from the spawner, `obj_init_animobject`, not the child's init).
  Paired doors make a ROM check that sees rotation: closed halves must meet, and a flipped sign,
  the wrong angle unit or the wrong size opens a gap (DKR, 2026-12-06).
- **Find a packed segment's data member, then prove the split.** DK64's global segment is two
  gzip members back to back (code, then data); take the one gzip magic inside it as the second
  member and refuse it unless the two trailers' ISIZEs add up to bss − vram. The data then sits at
  vram + the code's size, and the code never needs inflating.
- **Colour floors from the game's own textures, not shades of one hue.** Walk the area's geo
  layout for the display lists it draws in place, run them (vertices, triangles, the texture
  and light state), give each texture its alpha-weighted mean colour, and draw each up-facing
  drawn triangle over the collision floor it lies on (within a few dozen units: decals sit just
  above). Keep the height bands (drawn low to high, darker below), let a hazard (lava, water,
  gas) override a texture, and merge colours into a small palette by covered area: a drawing
  holds at most 100 layers. Skip translucent layers (decals and shadows blend over the ground:
  BoB's shadow discs, intensity 0 with soft alpha, came out as opaque black squares), carry
  uniform scales (`GEO_SCALE`) down to the vertices and refuse a moved list rather than drop it,
  and give a texture with nothing opaque no colour. Scenery a level places as static objects is
  part of the look: run each one's model where it spawns, turned by its angles (SM64's
  `bhvStaticObject`: the castle's tower, most of Rainbow Ride and the Bowser stages showed the
  fallback grey until it was), and leave out billboards (sprites turned to the camera have no
  footprint). Solid objects too, at their collision's pose, with models the shared and global
  scripts load as well as the level's; in an object's model, leave out the cases a switch picks
  by the object's state and its animated parts, and draw only the render range holding distance
  0. Within a height band, draw colours by height, not palette order: SM64's new object colours
  reordered the palette and buried the tower's stone ledges under the roof's red. Find a large drawn triangle's floor by more than its centre: SM64's castle roof is
  two triangles whose centres lie under the tower. When a floor looks wrong, first read its fill:
  the fallback's shades mean no colour was found, anything else a colour found and shaded. Render
  before and after to the scratchpad and look (SM64, 2026-12-06).
- **Rebuild a scene graph's nesting as the engine does.** An opened node's children hang under the
  last node made at that depth (a stack per depth, like SM64's `gCurGraphNodeList`), not under the
  last command read, and an unbalanced close throws.
- **A ROM table's length comes from its declared size,** not the gap to the next symbol; check the
  gap is rows × stride exactly. And give hubs one meaning everywhere: DK64's lobbies are DK Isles
  for the save grid, so the chips must say so too.
- **Read a script format's records the way the game's loader does.** Count only what it counts
  (DK64's `csScriptLoad` stops at its model count; one map has 28 bytes past it), give an unknown
  record type the loader's default (camera points with no case carry nothing but keep their
  index), and check per node what an earlier command switches (a camera path started after
  `CAM_GLOBAL_PATHS_SET` is a global path, not the map's).
- **Tables loaded back to back: walk them exactly as the loader does.** Body Harvest's
  `loadLevelData` skips 4 bytes after one table and aligns to 16 before the packed blocks; apply
  the loader's own sanity checks (a first byte, a magic word) at each step, and confirm the walk
  against the decomp's published counts. A token-stream parser ends where the game's does:
  Body Harvest's condition reader stops only at a command-list marker, so a fixture without one
  hangs, while the real data always has one (2026-12-06).
- **Pointers into a segment loaded at run time** (SM64's behaviour scripts in segment 0x13): read
  where the game's segment table says the segment was loaded and match offsets within it against
  the map's segmented symbols, never fixed virtual addresses. When variants share one script
  (Koopa and Koopa the Quick), read the init branch and test the parameter exactly: the tiny
  Koopa's value is also above the race base.
- **Take a field's order from the code that uses the data**, not from the loader's names: SM64's
  `load_environmental_regions` names unused fields loX, hiX, loZ, hiZ, but `find_water_level`
  reads loX, loZ, hiX, hiZ.
- **A static table no symbol names** can be found in the player's ROM by its shape and sentinels
  (null first and last entries): require exactly one match, keep the sentinels, and keep the first
  entry for an id, as the game's own search does. Nothing from it is committed.
- **Padded record files:** accept a zero tail shorter than one record, refuse anything else.
- **A revision can move level data, not just code.** When a second build's map is built at the
  other revision's offsets, compare its object lists, list by list, against the first build's,
  and name every difference in the test: Star Fox 64 US 1.1 moved three of Venom 1's objects,
  which a "same shift everywhere" check would have drawn in 1.0's places (2026-12-13).
- **Run the black box over every lump of the archive, and count what it refuses.** One archive can
  pack its lumps two ways. Doom 64's WAD packs the levels with its adaptive Huffman and the
  sprites with a flag-byte LZ: over all 1,449 packed lumps the sprite routine unpacked 966 and
  refused 483 (textures, flats, skies and demos, the levels' scheme). The clean decoder must
  match on the first set *and* refuse the second; a decoder that "unpacks" a lump the game never
  reads that way is wrong in a way no picture shows. Give the spec agent crafted streams too (an
  end marker with stray bits, the longest copy, the full window, pad bytes) and have the black
  box judge each. Then a table of those cases checks the bytes each decodes to, from the items
  that spell it (`expandSpriteLz(tokens)`), never only the length: a decoder always returns its
  expected size or throws, so a length check proves only that it didn't throw. And a test
  oracle throws on a copy it can't make; one that makes up a byte would pass a decoder that does
  the same. Why: on 2026-12-11 the review found four of Doom 64's sprite cases held by a length
  check alone.
- **Implement a game's decompressor at the game's widths, and check it on every file.** Doom 64's
  map compression is adaptive Huffman whose counts are C `short`s, rescaled only when the root
  count *equals* 2000. In MAP07 the root steps past 2000, the counts climb to 32767 and wrap, and
  a decoder with 32-bit counts unpacks the first 32 maps right and MAP07 wrong. Compare your
  decoder's output with the game's own routine (built on the dev machine, not committed) byte for
  byte on every compressed file in the ROM, and keep a ROM-gated test that unpacks them all to
  their directory sizes. A small synthetic fixture pins the common path, but small inputs never
  reach a wrap like this one.
- **A table in an overlay is in the ROM unpacked: read it there.** Mario Golf's hole-to-asset
  table is a file static in overlay ovl_02, so the link map names neither it nor the overlay's
  bounds as symbols the address tool reads. Take `.ovl_NN <vram> <size> load address <rom>` from
  the built map. The table's ROM offset is its RAM address (the object's .data base plus the
  static's offset) minus the overlay's VRAM plus its ROM start. Check a shape the source
  guarantees, such as ids that run in a row, so a wrong offset throws instead of drawing another
  hole (2026-12-05).
- **Erased records aren't data.** A file's unused slots can be all 0xFF, which read as kind -1
  with every corner -1. Skip only those. A record with kind -1 and real corners is the game's
  data, so follow it through every function that reads it. Mario Golf never draws one, but its
  hit test still counts it as water (2026-12-05).
- **What people say can hold who gives what:** the first bytes of their text on Spyro 2's disc name the orb, talisman or price, so there is no list to write by hand
  (2026-12-31).
- **A format's own checksums can stand in for a reference decoder.** When no black-box binary can
  be run, check a clean-room decoder against the CRCs the format stores (RNC's two CRCs), on
  every file in the ROM (2026-12-05).
- **Static per-map tables are in the ROM.** A linearly loaded data segment has ROM offset = RAM
  address minus a constant: read the table in the extractor rather than committing a stage list
  (2026-12-05).
- **A known MIO0/LZ variant may only differ in its header.** Body Harvest's MIO0 has an extra
  packed-size word: adapt the header for the existing reader instead of writing a decoder. Check
  the result against the game's own unpacked copy in a snapshot's RAM (2026-12-05).
- **Read a level's setup from the ROM's binary, not the decomp's C text.** Text heuristics drift
  from what the game does: Perfect Dark's `tag(id, n)` names the prop `n` commands on from the tag
  (`setup.c`), not the next `PAD_` within a few lines, which put 563 tags on the wrong pad, and
  text skips `#if VERSION` blocks (an Escape guard that exists only before NTSC 1.0) and literal
  ids. Size each command from the engine's own length table, check the result against the C text
  on every stage once, and explain each difference (2026-12-05).
- **Pictures drawn from models.** Texture and drawing state carries over from one display list to
  the next. Compile the decomp's C as an oracle for texture unpacking. Lighten near-black items so
  they show on the app's navy. Test pictures with textures and colours that change down a face,
  not only across it (mabelguide-perfectdark, 2026-12-23). Points two bones share may be stored second
  bone first, and the wrong order looks almost right: measure the gap at the joints (Chrono Cross,
  2026-12-24).
- **A surface is see-through when its render mode blends, not when it uses the decal's depth mode.**
  Both Zelda games painted water, mist and light solid from the first renderer on, and a boss's floor
  was a white slab. Take its colour and alpha from the list's own combiner, and measure every room for
  near-white or one flat colour: 159 of 240 pictures had the fault and one was noticed. Test the same
  surface in every renderer with a texel that isn't white: white hid each combiner mistake in Tilt
  (2026-12-26). Keep water painted: seen through, a pond is its bed. Tell it by the scene's own water
  boxes and a texture with no clear texels, since a path beside a pond lies at its height too.
- **List every texture a drawing rule catches, on one sheet, before the maps are built.** A look at only
  the maps that changed by a twentieth passed a white path across the first village, under 1% of its
  picture; the sheet showed it at once, beside a carpet and lamp glare (2026-12-26).
- **Split a sloping edge into short lines, one above the other.** The app draws a line whole when any
  of it is near the player, so a hillside's edge crossed the map from its foot (2026-12-26).
- **Try a better way to measure a height on both its uses before keeping it:** "by the floor's area"
  sounded right and doubled the wrong up and down arrows (2026-12-25).
- **Measure a mesh's texture room at an HD pack's size, not the game's:** every map fitted with the
  game's textures, and 17 of 240 lost some with a pack's 128 px ones, one of them half (2026-12-26).
- **Count over the real files how many surfaces a finding touches before fixing it** (2026-12-26).
- **Compare a change to the drawing in Render, Outline and Tilt, every layer, before calling it done.** A
  rule that gave Great Bay Temple its pipes in Render tore walls in four places in Tilt, whose mesh keeps
  more than the picture does. A made-up scene for such a rule has water in it: a pool was lost and the
  tests passed (mabelguide-shipofharkinian, 2026-12-26).
- **A cartridge can draw its own maps:** a small interpreter running the game's loading routines gives tiles, colours, doors and
  chests with no format decoded by hand. Keep it in the asset half: the live half has 3 s to load.
- **A map that changes may renumber its doors,** so pins keyed by number moved. Compare the ways out under each value of each mark it hangs on, and
  read the script behind a way before naming where it leads: some count the ways taken before (Secret of Mana, Super Mario RPG, 2026-12-31).
- **One floor's rooms may be moved by different amounts** from where their numbers put them: he and every pin need the same move.
- **Its menu is where the item pictures are:** the list of tilemap words, the menu's tiles and its colours. Clear the page's black
  from the edges inward, so black inside a picture stays.
- **A strange tile on water is a picture the game copies in as it runs:** 103 maps of Breath of Fire IV had the maker's mark there. No test could
  see it; a sheet of every map did, and the map's own header lists the copies (2026-12-31).
- **Before trusting how far apart a console's lists lie, find the game's own table of their addresses.** One documented as four lists in a
  row had another party's behind each (Breath of Fire IV, 2026-12-31).
- **Look at every map on one small sheet on the first day, and again after the last fix:** scenes' copies of a place and a ruined town's old doors
  pass every test too (Final Fantasy VII, 2026-12-31).
