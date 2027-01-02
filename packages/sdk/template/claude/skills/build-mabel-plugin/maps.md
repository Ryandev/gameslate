# Maps

Read before you draw a map, place a pin on it or build routes, from any source.

**No space to map?** A single-screen puzzle (Dr. Mario's bottle, Puzzle League's stack) gets no
map: set `panels: { map: false }` on the pack (sdk 0.3.12) and the app leaves the map panel out.
Anything with a place to move through, a track or a board still gets one.

- **Check a gap's proposed cause against the disc before building it.** A ticket's "the game
  skips cells flagged X" is a guess until the files bear it out: SotN's 942-of-945 rooms was put
  down to the hidden-on-map layer flag, and every room with that flag lies off the drawn map, so
  the fix would have dropped nothing. Hold the finding in a disc-gated test (mabelguide-ps1
  `rooms.test.ts`) and say what is still unknown, rather than tune a filter to hit the number.
- **Name a map's places as text, not pins (sdk 0.12.0):** a place's name over a map that spans
  several (a castle's zones, a sea's squares, a world's regions) goes in the map layer's
  `placeNames` (`{ label, world, area }`, the area its location id), never as a `poi` pin. A pin
  is a thing to tap: at the overview zoom the core groups pins into count bubbles, and a name
  inside one is never read (MAP-31; the maintainer on Symphony of the Night's Whole map,
  2026-12-17: "I didnt see the area names"). The core draws each name on its own plate, moves it
  off pins and fades it while nothing is free, and below level 3 waits for the player to reach
  its `area`. Put the point at the middle of the place's own rooms (the cell nearest their mean:
  a mean can fall outside an L-shaped zone), and leave out a place scattered across the map (warp
  rooms): one name at their middle would sit in another place.
- **Give a place and its floors `levels`, not one joined name (sdk 0.16.0):** `levels` on a
  location and on a map layer is the ordered list of where it is, broadest first, its own level
  last: `["Lea Monde", "Wine Cellar", "Gallows"]` for a floor, `["Lea Monde", "Wine Cellar"]`
  for its place. Never fold the levels into one string ("Wine Cellar - Gallows"): the core shows a
  floor's button as its own level, the caption under it as the level above, and a place named
  without its map (the AI chat, the Missions heading) as the whole list joined with " › ". Don't
  name the kinds of level (region, area, room): they mean different things in each game, and the
  core only needs how deep one is. A floor's list starts with its place's, and a level never
  repeats the one above it (`levelProblems(manifest.locations)`; the core refuses the registry
  that fails it, so call it in the extractor's test). A build keeps every level and never drops
  one to shorten a name: shortening is the UI's job (the maintainer, 2026-12-12). A plugin that
  gives none keeps working: the UI strips a repeated place prefix from floor names as a fallback.
- **Name a floor as the game's own map does, from its data.** Read which floor the game puts each
  room on (the scene's map data, or the pause map's table) and hold the names to it with a gated
  test. A floor of ours that covers several of the game's lists them ("B1/1F", "B1-2F"); where two of
  ours share one, the lower says so ("1F lower"). Keep the split, and name by height only what the
  game doesn't number. Then check every text that names a floor. Why: Zelda's floors were named from
  a list by how many there were, so Woodfall Temple's 1F read "2F" and "B1/1F" though a criterion
  said "as the game names them"; the maintainer saw it in play (2026-12-25).
- **A place's floors share one `affine`,** so a stair stands at the same spot on both and one floor can be
  laid over the next as the player changes floor (planned: mabelguide/mabelguide#597). Only places that
  aren't above each other (Zelda's grottos, one scene of separate caves) take one each.
- **Hide what the player hasn't explored (sdk 0.7.0):** a floorplan layer's `cells` names the cell
  each path draws (one id a path), and the map layer's `exploredWhen` gives each cell id its
  explored condition, a bit of the game's own map memory where it keeps one (Symphony of the
  Night's `g_CastleMap`). Below spoiler level 3 an unexplored cell is a flat grey fog or not drawn;
  an unread one is drawn. A cell with no condition is always drawn. Tag every shape of a cell,
  outlines and floors too, or the hidden cell's walls still draw it. Explored is the player's
  visit, not what a bought map shows: Symphony of the Night keeps both in one pair of bits a cell,
  and only the low one counts the rooms explored. A room bigger than a cell is one id explored by
  `any` of its cells; a passage the game's map never counts gets no condition, or it never shows.
  Use the same id for a cell on every layer (the whole map's cell and the cell-area path on a
  zone's map): a list's `mapCell` then finds it wherever the player is.
  A pin in such a cell names it with `cell` (the same id), or its marker still shows at "Only what
  I've found" where the room doesn't: the core never works a pin's cell out from its position.
  Where the game keeps no record of rooms, cut the ground at the doors, fogs and fights it does
  record, and test first for ground hidden wrongly: a fall, a ladder or a treasure taken is a way in
  too, and a flag that can't be read hides nothing (Demon's Souls DES-49, 2026-12-25).
  Test it at levels 1 to 3 with the core's own rule, `cellViewFor(layer, state, level)(cell)`
  (sdk 0.7.3; never a copy of it), on hand-made map bytes, the bought map's bit alone and an
  unread map among the rows (mabelguide-ps1 `map.test.ts`, SOTN-15).
- **A nav graph is one map floor's** (`{ kind: 'nav', id: <layerId>, graph }`, written as
  `navs/<layerId>.json`). Stairs or a door to another floor is a link with `toLayer: <layerId>`:
  `to` is then an area of that floor's graph and `dest` where the player arrives there (the top
  or foot of the stairs; without it, the opening's middle). The core joins a place's floors through
  them and routes over none while `navGraphProblems(graphs)` lists a link to an area or floor that
  isn't there, so test the extractor's graphs with it (sdk 0.4.9). `navReturnProblems(graphs, oneWay)`
  lists a way to another floor whose floor has no link back, a `drop` excepted: assert it empty,
  and name a door that really is one-way as `{ layer, link, why }` (MAP-367). It can't see a link you left out:
  - link every door, stair, ladder, vine, lift and hole, one per direction where it can be crossed
    both ways, with `requires` and `requiresLabel` for what opens or uncovers it ("a small key", a web
    over a hole). A hole can be climbed where the collision marks a wall by it as a ladder or vine, a
    lift can ride in it, and an exit can lead back into the same place;
  - test it against the game's own list of doors, not your rules' output: each door between two floors
    has a link each way or is on a list saying why not. List what the ways inside one floor wait for
    too: a block over a hole there was missed by a test of ways between floors;
  - before calling a floor solid, read its mesh's polygon flags, not only the actor's code: Zelda's
    false floors have collision marked for actors to pass through, so they never needed the Lens.
  Why: this bullet said "give each way its link", and both Zelda games still took every hole as a
  drop with nothing over it, on a README's word that a climb "isn't in the scene data" (2026-12-25).
- **Build the graph by the engine's movement rules, not the sectors at rest.** A guide that
  orders keys or says what an exit needs reads them off the graph, so a missed way reads as "no
  set of keys reaches it". Three the first Doom graph missed (mabelguide-idtech1 0.10.5, DOOM-19):
  - a lift is a height range, from its rest down to the lowest floor beside it (the engine's own
    rule), so a crossing tries the rest floors first, then the lift's floor level with the other
    side; one resting shut against its ceiling is a way through, not a wall;
  - a key is taken from beside its ledge or rail: across a line its box overlaps, while it lies
    within the game's pickup reach of that floor (Doom: the player's height above, 8 below);
  - a switch is used from beside a nook too low to stand in, across a line of the nook that is
    open at rest and within the game's use range of the switch (Doom: 64).
  Then audit every level, not the one you tested: list each level's exit row and count those that
  name no needs (Freedoom had 27 of 68). Diagnose them by searching back from the target (the
  sectors that reach the exit) and printing the lines between what the start reaches and those,
  with both sides' heights. Prove no named exit changed, only unknowns became known, and pin one
  real level per rule in the golden.
- **A textured map is one still picture, lit at one clear light.** Don't build scrolling water
  and lava or per-hour lighting into it: the map is for finding things, so it keeps the light
  that shows the ground and pins best. Every hour drawn is another full build under the asset
  time limit, plus a clock read to verify. Moving textures would make the map redraw every
  frame on a phone, where it otherwise draws only when something changes. Ocarina of Time's and
  Majora's Mask's maps, which have a day clock too, are drawn the same way (design rule 7,
  consistency). Say so in the README's Limitations, and put what the hour changes (a night-only
  spot) in pins or conditions instead. Why: The Wind Waker's map polish ticket
  (mabelguide-gamecube#11, 2026-12-16) was closed on these grounds.

## Pitfalls seen in real plugins: Maps

- **"No way out" is checked in the actors' code** (`nextEntrance` and its like), not only in the exit
  list: Great Bay Temple's turtle and Stone Tower's emblem are actors, and the README said there was
  no exit. One test follows every tap from the first field and lists each place no tap reaches, with why.
  Follow them at the default level too, on a device that has seen only the first place: a door to a place
  not reached is a "?" that opens nothing. A town's shops say they are known from its streets, by `reachedWhen`
  (Clock Town's all were "?" to the first player, 2026-12-28, though every link was in the maps).
- **One id for several of the game's scenes is a wrong map** unless they are one place. A test lists every
  shared id with its reason: four Kokiri houses all showed the same one (Zelda 0.8.43, 2026-12-27).

- **A collision triangle's winding alone doesn't tell a floor from a ceiling.** Strips
  alternate, one can start reversed, and a material can be two-sided: check the floors against
  where the items lie and what the room draws there.
  Without it, indoor maps drew the roof (Sonic Adventure's Egg Carrier and
  Casinopolis). A gap in a level's ground may be ground its objects add: find the call that adds
  to the collision world, then those kinds in the placement files. Take the addresses from the
  symbols of the build you read (mabelguide-dreamcast 0.2.18, 2026-12-23).
- **Check a built map against the game's own list of checks, and read every played setup.**
  Ship of Harkinian's map lacked 108 of the 265 chests and Gold Skulltulas its check notes listed
  (2026-12-08, unnoticed since the pins were first built). Rooms were read only in their main
  (child, day) setup, though OoT's alternate headers 1-3 (child night, adult day, adult night) hold
  most overworld Skulltulas; and a chest whose item the label table didn't name got no pin at all,
  though it is still a check. After a build, count the notes or checklist entries with no pin, and
  list what stays unpinned (actors the game spawns at run time) in the README's Limitations.
- **A level file's kinds aren't the level's.** Mario Party's boards rewrite their spaces' types
  at runtime (`BoardSpaceTypeSet`): pins taken from the file's Star spaces missed four places the
  star can stand (DK's board has two the file calls something else; Yoshi's two are invisible in
  the file). Take candidates from the code that sets the state, and read the live value to show
  the current one (mabelguide-n64, 2026-12-07).
- **A map panel is turned off only by the maintainer** (`panels: { map: false }`, 2026-12-04), even
  where a plan row seems to allow it: Stadium's battles need no map, but its GB Tower runs Game Boy
  games with an overworld. Keep the map `open` and say in the README why nothing is drawn.
- **Declare `'map_2d'` on `source.capabilities`, not only in the registry manifest.** Five N64
  games shipped map extractors and `map_2d` in `mabelguide-registry` while omitting `'map_2d'` from
  `source.capabilities` in `source.ts`. `mabel-plugin support` cross-checks `map.status`
  against `source.capabilities` so the two cannot drift.
- **Map from the collision data, not the display meshes.** Wave Race 64's land sat in compressed
  display lists with untraced matrices, but its collision walls and ground triangles were already
  uncompressed, in world units, inside the course file the buoys came from. Find the function that
  answers "what floor is under this point" or "push this point out of a wall", and read what it
  reads. Rebuild a triangle stored as planes (normal, edge planes, distance) by meeting the planes,
  and check each one against the game's own inside test.
- **Exit pins: read the spawn function first.** Some exits never place the player (BK's 0x65),
  some use hard-coded positions (0x80 and up): neither gets a pin. Keep duplicate exit nodes
  with unique ids (a `Map` keeps the last, not the one the game uses). Many exits drop the
  player in from above: check every exit lands over a drawn floor in plan, and most on the
  ground, not ±N units for all. The player's wall and ceiling queries pass through water, so
  draw only water faces that point up (BK, 2026-12-05).
- **Draw links the game makes, never links you guess.** Mario Party's first map joined board
  chains to the nearest space within 500 units and drew the joins as paths; a fork could show a
  road the board doesn't have, and a link it didn't find looked like a dead end. Read the joins
  from the board code; where you can't, mark the loose end "not read" rather than drawing or
  hiding it (fail-loud, MP1 review, 2026-12-05).
- **Bound a map by every place the game can put a player**, not just what's drawn: invisible
  event spots and the standoff of a waiting player (MP1's ±60, from a table in `.data`).
- **Band a painter's-order drawing by height, not by colour runs.** A layer per run of one
  colour made 324 layers on one Conker level and passed the 99-layer cap on DK64's Jungle
  Japes; a fixed number of height bands, each drawn water, then ground, then hazard, don't
  blow up.
- **A game's "no data" fallback is rarely a fact about the level.** Conker's spawn fallback
  reads the first record of a block every level shares: refuse the level instead, and show by
  census that no supported level hits it. Likewise check where water lives (props and zones,
  not the mesh's materials) before claiming it's drawn, and when walls are resolved in
  hand-written asm, say the wall threshold is a drawing choice.
- **Classify triangles on the stored integers, before scaling.** Dividing first turns an exact
  zero cross product into rounding noise, so edge-on faces slip into the floors (DK64).
- **Check a known-wet map before trusting the floors for water.** DK64 keeps water as rectangles
  in the map file, apart from the collision mesh. Asset tables can redirect one entry to
  another's data (bit 31 in DK64): follow redirects with a hop limit, and test a loop.
- **A place that covers several maps can't get a drawing.** DK64's live reader groups 95
  unnamed maps as a world's "elsewhere"; plan for one place per map when a game has unnamed
  maps.
- **A place name is a stated fact: two written sources, or the id.** Name a map only as far as
  two written sources agree (decomp code or tables, a survey note, a recorded live run), cite both
  beside the name, and otherwise name it by id ("map 0x38") while the live read supplies context.
  Uncited player knowledge isn't a source: 33 of 44 names in DK64's first pass didn't survive
  this. Slug unnamed places by id alone (`map-0c`), so a later name or ruling never changes a
  slug; and a decomp's `.data` tables copied from the ROM: those that only map ids (DK64's map → world,
  Conker's scene → task) may be committed with a ROM-gated test, but gameplay values (start cash,
  prices) are read live, not committed (`data-licensing.md`, decided 2026-12-06).
- **An "exit" node may be where the player arrives, not what sends them on.** Banjo-Kazooie's
  numbered entrance markers are arrival spots; the ways out are separate trigger boxes whose
  destination comes from the warp function table the box's id selects. Read the code that fires
  the warp before labelling anything. Filter nodes by the game's own test: a node-prop bit can mean
  the game never tests the node, and such nodes carry ids past the table (BK's bit0, 0x8000,
  2026-12-06).
- **Follow every source the floor or water query asks.** DK64's floor query merges the map mesh,
  placed models and actor boxes; Conker's water height comes from water props, trigger-zone
  volumes and surface type 8 at once. Port the game's query, not one of its sources, and say in
  Limitations which sources are built at run time (animated bones, actor floors, scripted water)
  and so aren't drawn.
- **A trigger volume isn't a surface.** Port its contains-test exactly (Conker's
  `zone_isOutside`: thresholds, integer truncation, rotation order), draw the floors it holds as
  water rather than its outline, check whether overlaps resolve last-wins or highest-wins, and
  check any pre-filter the caller applies (a bounds box that rotates when the test doesn't).
  Recolour floors under water as water, so a band painter can't hide a pond under ground of the
  same band.
- **Prove a rotation's sign at a non-90° angle, axes combined.** A 90° turn or one axis lets a
  sign error through, as does a shape centred on its pivot (turn an off-centre one), and a ROM
  check over mostly unrotated objects can't see it: derive order and sign from the game's matrix chain (row vectors, `guMtxCatF` is a × b), pin per-axis goldens,
  order goldens and an independent matrix oracle. Use the SDK's documented conventions, not the
  decomp's copy of libultra, which is Nintendo's code.
- **Read the spawn function before blaming a spawn with no floor.** DK64's "nothing under"
  spawns were doorway walk-ins (the kong walks 50 units along its yaw): test the walk's end over
  a floor instead of raising a cap.
- **Mirror modes: draw the course as built.** `roomId` means a room to shared code (layer
  choice, actor filters, AI prompts: "I'm in Room 1"), so never use it for a mode. Where the
  game mirrors its world (Mario Kart 64's Extra cups), the reader negates x and the heading
  back; where it mirrors only the screen (DKR), positions already fit the map as built. Showing
  a mirrored map would need a contract field, not a second layer per race (DKR review,
  2026-12-05). A new `map_2d` goes in the source's capabilities, `registry-specs.ts` and the
  manifest together, or the support step refuses `map.status: partial`.
- **Triangles with no footprint widen a top-down crop.** A wall that stands on one x/z point
  (mini golf had some at the origin) adds nothing to a map seen from above, yet it stretched the
  frame by half the course. Leave out of the framing whatever the drawing leaves out (2026-12-05).
- **Find a mirrored axis on a level with a shape you can read.** A top-down map can be drawn the
  wrong way round and still look plausible. Mario Golf's mini-golf holes are built as their
  numbers, and they read the right way only with +x on the left. Once the axis is mirrored,
  re-derive the heading's sign and offset from the game's own direction maths (`atan2` in its
  shot code), and pin them with a test that walks a point along the heading through the affine
  (2026-12-05).
- **The map's affine is one scale for both axes.** If the game's ground texels aren't square
  (Mario Golf's mini golf spreads a 256 × 512 grid over a square), draw each texel at its true
  aspect rather than stretching the grid. Then the affine stays a plain scale and headings point
  true. A lookup that reads half a texel back (`GetMiniGolfSurface`) moves the drawing too: test
  that a point lands on the texel the game reads under it, on each ground (2026-12-05).
- **Draw a map with the game's own spoiler rules.** Doom 64's automap draws a line flagged
  `ML_HIDEAUTOMAPTRIGGER` as the wall or step it is built as: colouring it by its special put
  the hidden secret exit on the map in purple. Before giving a line or pin a colour from what it
  does, find every flag the game's map uses to hide that, and table each branch's precedence.
- **A title or demo screen may mix assets.** Mario Golf's title hole reuses a real hole's terrain
  but loads its own points file. Check RAM against the asset the game actually loaded, not the
  real hole it looks like (2026-12-05).
- **Check which axis the renderer treats as up.** Some games hand (x, z, height) to the renderer
  as (x, y, z), so z runs up the page seen from above (SSSV). Read the camera set-up before
  choosing the map's axes (2026-12-05).
- **A live position without a drawing is still `map: open`.** `partial` means some map is drawn.
  Don't add `map_2d` just to pass the support check: the app never reads capabilities, the panel
  shows "No floorplan is registered", and the game drops off the list of maps still owed
  (Castlevania LoD, 2026-12-05). Ship the position with `status: open` and `map_2d` left out.
- **A floorplan drawing is not an SVG.** It has no text, no fill opacity, and fills and strokes are
  separate layers (every stroke above every fill). Porting a hand-written SVG drops its title,
  needs a group's opacity blended into the fill colour by hand, and shows outlines a later fill
  used to cover. Check the port against the old output by geometry (each polygon's points), not
  by bytes (TS2, 2026-12-05).
- **A drawing has no backdrop.** The core ignores `background` (MAP-08, sdk 0.4.3): the page shows
  through wherever no layer draws. So every surface the game has, its lowest land or the out of
  bounds around a course included, is a layer of its own. A test's colour reader starts from
  nothing, never from `background`, so an undrawn cell fails; and a test ties the layers to the
  codes the parser accepts. Why: Body Harvest's lowest land and Mario Golf's out of bounds were the
  backdrop and showed as blank page once the core dropped it (2026-12-11, n64 0.151.0).
- **A local location replaces the registry's fields one level deep** (`{ ...registry, ...local }`),
  and `name` is required. Leave `objectives` out of it to keep the registry's numbered ones; send
  them only with the real labels and every difficulty rule (TS2, 2026-12-05).
- **One background can serve several stages, under another stage's code.** Mr. Blonde's Revenge
  uses Defection's `ame` pads under setup code `wax`: name pads by number from the file the stage
  loads, not by the setup's `PAD_WAX_…` names (the old text builder lost its spawn) (2026-12-05).
- **Collision has no rooms: file a floor by the rooms that draw its corners,** not by room boxes
  (Zelda 0.8.19, 2026-12-23), and check on the real archive that a room's own actors stand on its
  floor. When floor filing changes, keep the old floor split, so floor names and ids don't move. A
  floor under a water box isn't water when the box is a puddle a unit deep; count it as submerged only
  below wading depth (Zelda, 2026-12-05).
- **Frame each pin on a layer that shows it.** Grottos are separate layers, each framed on its own
  room; an exit placed by height alone landed on another grotto's frame, thousands of pixels off
  screen. Pick among the layers whose frame holds the pin, then by height (Zelda, 2026-12-05).
- **One exit number can be many places:** group its collision polygons by distance before
  averaging them into pins (Zelda, 2026-12-23).
- **"Missing ground" may be a second model, not a new format.** Bomberman Hero's maps 0E and 12
  drew 36 and 156 triangles, and their undrawn data was taken for a height grid; the map's file
  entry had three more words (+0x14, +0x18, +0x1C), each the offset of a whole model in the file
  (0xFFFFFFFF for none), and the second held the ground the replay stands on. Before decoding
  data you can't place, dump every word of the record that points at it, and test each against
  the replay: a floor exactly under a standing player's height is proof. Check every word on every
  map against the ROM in a gated test: one entry (0B) repeats another map's offset into its own
  texture data, so list such strays by map with the word they hold, and throw when the slot holds
  anything else or another map has one (mabelguide-n64, 2026-12-06).
- **A drawing several locations share is built once, by one asset.** A layer may draw a
  floorplan another asset of the same game builds (MAP-21, a core with sdk 0.7.3): the core
  writes the location once that floorplan is written this run (or kept with an up-to-date asset),
  and fails its asset, naming the floorplan, when the run ends without it. So a whole-castle
  layer under each of 30 zones is one `castle` asset's floorplan, named by every zone's layer as
  `maps/castle.svg`, not rebuilt in each zone (Symphony of the Night did that before 0.7.3). Keep
  the drawing's asset free of layers naming the zones' drawings: two assets each waiting on the
  other's floorplan both fail. A core older than this fails every asset whose layer names
  another's floorplan, so require `@mabelguide/sdk` ^0.7.3 once you rely on it. One asset holding
  the world and all its sectors is fine too (The Wind Waker's Great Sea, 49 sectors built in under
  a second in the sandbox, mabelguide-gamecube, 2026-12-16). Either way, test the rule: the gated
  disc test runs every listed asset and asserts `builtAssetProblems(assets)` is empty (sdk 0.7.3:
  the core's writer's own rule, never a copy of it). `isValidAssetOutput` checks one output at a
  time and can't see a layer's floorplan: ps1 0.4.3 passed it and built 4 of Symphony of the
  Night's 34 assets, on Linux and Windows alike.
- **A layer that hides cells can still have a rendered picture.** A `map` image with the layer's
  id is shown, when the map's switch is on the picture, cut to the shapes of the cells the spoiler
  level draws whole (MAP-27). A shape with no `data-cell` uncovers nothing (it's drawn as on the
  line plan), and lines and open polylines cut nothing out, so give every cell a
  filled or closed shape covering its whole area (Symphony of the Night: each room's rectangle),
  or its part of the picture never shows. Frame the picture as the layer's floorplan (the same
  viewBox square), so pins and the player line up; draw a 2D game's tiles at no more than one
  picture pixel a game pixel, averaged down to a size a phone decodes whole (mabelguide-ps1 caps
  at 3072 px). Read the tiles where the game puts them in video memory (its loader's strip table),
  not where a file seems to hold them: SotN's colour tables sit among the stage's tile strips,
  and a save room's walls come from `F_GAME.BIN` (mabelguide-ps1, 2026-12-17). Lay a room's
  layout at its own rect (SotN's `LayerDef.rect`, which the game takes as the room's), for the
  line plan's walls and the picture alike: a review found the two reading one room differently.
- **One picture for a layer many places show: give their layers one id.** A layer's picture is
  `maps/<layer id>.<ext>`, so a whole-castle layer with an id per zone would need a copy of the
  picture per zone (30 for SotN, 0.7 MB each). Give every place's copy of the shared layer the
  shared id (layer ids need only be unique within a location), and have the asset that draws the
  shared floorplan write the picture too. A picture framed as a whole game's map must cut what
  reaches past that map (SotN's Outer Wall outside, the road up to the entrance), where a single
  place's picture fails such a room (mabelguide-ps1 SOTN-18, 2026-12-17).
- **A floorplan path takes only M, L, H, V and Z.** Flatten curves (Béziers, splines) into
  straight steps yourself, and draw a straight run as one step, not many (mabelguide-xbox360
  `2ea54c0`, 2026-12-22).
- **A place with no position read picks its map by location id alone.** Two places that need
  different maps (an act by day and by night) need different location ids, or both show the
  first one's map (mabelguide-xbox360 0.2.17, `rooftop-run-night`, 2026-12-22). A place of many rooms opens at its
  first one, wherever the player is: until there is a position, send no place, or the one just left (Chrono Trigger, 2026-12-30).
- **The game's own character waypoints make good routes** (mabelguide-perfectdark, 2026-12-23):
  - make each an area with no outline, join ground only to waypoints that see each other, and put
    tiles in one area only if they see each other (the app draws a straight line inside an area);
  - give unreachable ground and every pin its own area, or the app routes to the floor above or
    below;
  - check what height the game reports for the player (there, eye level);
  - check the drawn stretches with the core's own planner, not only that a route exists.
- **A pin from one room's actor list goes on the floor that draws that room, never by height,** and
  look at every new pin on the built map: a test that the pin exists passed while Ocarina's Hanging
  Target stood over empty ground, a floor above its own (2026-12-25).
- **List a pin only on the floor its ground is on,** not on every floor whose height range holds
  it. A routes test picks the floor the way the app does (the first floor listing the pin),
  through the core's own planner: Perfect Dark 0.5.9's test used its own floor pick and passed
  while 183 of 726 pins had no route, or one to the wrong floor (2026-12-23).
- **Test a walk graph by following it:** ask for the route again each metre, for every pin. Static
  checks missed every back-and-forth fault. Count the planner's search steps on the real levels:
  milliseconds depend on the laptop's load. A straight line between a link's ends is wrong on stairs.
- **A stage's collision gives its real ground** (mabelguide-xbox360, 2026-12-23). Count every shape kind over
  every act before leaving one out, look for geometry held beside the main mesh, and make an unknown
  or empty shape an error. Work faces out from the points, not the stored planes (1 in 20 was wrong).
- **Choose a drawing's cell size from the ground on the map:** one huge triangle off it coarsens
  everything or makes the build run away, and thin slanted walkways vanish as cells.
- **Objects add ground too** (Sonic): list set objects with no ground beneath them by kind, look for
  ground the next act's code places, and tell trapdoors from catch floors.
- **The three landmarks a layer must have are `kind: 'calibration'`** when the map marks nothing: they
  are never drawn. Final Fantasy Tactics' battlefields showed a meaningless "Centre" pin (2026-12-24).
- **Filler in a placement table makes false pins:** find how the game pads it (one entry four times
  over in Final Fantasy Tactics), and test that the extractor puts the pins on the maps it builds. Things at 0,0,0, or
  three kinds at one spot, are parked there by scripts (Resident Evil 4, 2026-12-30).
- **A pin's text must still be true once the thing is found** (Final Fantasy Tactics, 2026-12-24).
- **A map file can hold several rooms, and a door can leave the map number as it was.** Follow the doors, and test the place list against every map they set or carry over: Legend of Mana drew 191 scenes with another room's plan, Silent Hill lost Harry in two buildings (2026-12-29).
- **A door's name is checked by its way back:** build every map and list each named place with no door leading
  back. That finds misfiled rooms, misread tables and scene jumps (mabelguide-ps1 `doors.disc.test.ts`, 2026-12-29).
- **A list of rooms left holds only rooms the player can enter.** Fill the open tiles from behind each
  shut way, and compare the map with a finished save: what is still grey or pinned there is a square
  nobody enters, or a rule of yours that is wrong. Check boss arenas and a second character's road
  before leaving a room out (mabelguide-ps1 SOTN-77, 2026-12-25).
- **A whole-map layer's three traps** (2026-12-27): its id must be in `assets-manifest.json`'s `maps`, or only
  the outline is drawn; keep live actors off it with a room number no place has (a made-up height range too, for
  actors in no room, only beside a place's one floor, given no range itself: two ranges that don't meet make
  a stacked floor, opened at 6 times); and give each place `reachedWhen`, a region
  named only by `placeNames` too (its `area` is what the name waits for), or a pin whose
  label holds an unvisited place's name ("Snowhead Temple", "Snowhead") reads "?".
- **A second floor switches on the core's height filter.** Check a one-floor place's actors before and after:
  Death Mountain Trail lost all its enemies. Leave the height range out of a place's only own floor, and give
  the whole map a `priority` after them all, or it opens when the room isn't read (2026-12-27).
  Tap to it and back in the real app, in a place with one floor and in one with several.
- **A game with a world map of its own: ask the save first** (both Zeldas, 2026-12-27):
  - find what the pause menu reads before inferring places from chests or events, and what a warp, a randomizer,
    a reset cycle and a new game do to it;
  - a region is not a place: list the scenes behind each bit, and name a place only where nothing else sets it
    (a shop in the woods marks Majora's "Deku Palace");
  - look in the scene's own header for its area (Ocarina's command 0x19) before writing a table by hand, and
    check the table against it over the player's files;
  - name places with `placeNames`, the ones needed first at the top, not pins, which bunch into a count;
  - take outlines and points from the game's code, never traced by hand, which is game geometry. Clouds overlap,
    so test each place's point against the drawn ground.
- **Run `yarn build:wasm` in a new worktree before the first test.** Commit finished work, then start the full map
  builds early, in the background: the pictures wait on nothing else (2026-12-27).
- **Pin a boss where the fight is,** not at the nearest save room, so "Show on map" and Next lead there.
- **Give a boss's step his own room and his pin** (`locationId` the lair, `pinId` the boss), not the door to him: the Map marks the
  door in the dungeon by itself (MAP-502) and him in the room. Mark the live one `boss` from the start wherever his pin already names
  him there, so Next goes with him (MAP-575). At "Only what I've found" the door is marked only once the lair is reached (2026-12-28).
- **A step names what its text ends at, never whoever stands in the next room.** Where that has no pin (a door, a switch, a
  picture), make one with a `goal` to itself: it is drawn only while Next is that step. Find it in the game's files by the
  rooms on its two sides or by the actor's kind, and keep it on the floor the player comes from. A test lists every step whose pin is
  an enemy: ten of Ocarina's were ("Get up to 2F" said "Next: Blade Trap") and a gated test that would have said so wasn't run (2026-12-28).
- **Sweep the steps, not one screen:** with each step as Next, list what is marked in its place, in every place that leads there and in
  the place its own way out opens. 44 of both Zeldas' steps marked the way back (MAP-573, 2026-12-28).
- **A step on a clock names its door.** An escape through several rooms needs the way on marked in each, and told from the way back: read both from the
  game's entrance table and follow them through the player's own files in a test, first room to last. Where one map holds several legs of it,
  show each leg's doors only on that leg, by the entrance the player last came in by (Ocarina's falling tower: seventeen doors read
  "Exit to the next part", 2026-12-28).
- **A room a step sends the player into must not ring its way back.** The step's place is the one outside, so its exit counts as the way there: give that
  exit `area`, not `opensPlace`, and mark who the player came in for (Majora's Moon trials, 2026-12-28). Every map also needs a way out: list those with none and say why.
- **Every step has a pin, or a written reason it can't,** held by a test for each game. Look for a pin already there before writing the
  reason; somebody who moves by the day needs one a day (2026-12-28). Take its id from the built maps: two
  steps of Resident Evil 4 named ways out that the maps leave out (2027-01-01).
- **A new kind of pin is drawn first on the fullest map, on a phone and an iPad,** names and all: Metroid Prime 2's lights, some 270
  of them, buried every door and item. Show such a kind near the player alone (a `hiddenWhen` on the room they are in and those a
  doorway joins to it), and where its names still crowd, off by default (2027-01-01).
- **A step's pin names a `cell` the outline draws,** or the step's picture on the Next card shows the floor's middle: every pinned step of Metroid Prime did. After "Show how",
  look at that card for one step of each kind, not only at the Map (2026-12-31).
- **A boss's pin needs a line of its own ("A boss."),** or its hint falls back to "Enemy in" and the place, which its card already says (Final Fantasy VIII, 2026-12-31).
- **A copy of a map loaded for a scene is the same place.** Compare the cells and ways out of two alike maps first: a second place of one name, whose doors lead into the first,
  is the sign (Breath of Fire IV, 2026-12-31).
- **A way out to wherever the player came from carries `backTo: 'came-from'`** (MAP-553, sdk 0.52), or a tap only opens its card. A test over
  every built map holds that each exit worded so has it (2026-12-28).
- **`opensFloor` works only on a pin of kind `exit`.** On any other kind it passes every check and a tap does nothing (core #1577; this line goes when
  that lands).
- **For a first look, count from maps already built:** they answer in seconds. A figure that is written down comes from this version's maps (`tests.md`).
- **A door says the name of the map it opens.** Take its label from the maps' own list of names, never a second table: two drifted until "Haunted
  House" opened "Ghost Hut". Use the name on the game's title card, and list each door that says otherwise with why (2026-12-28).
- **A way out names its place in `opensPlace`, never in `links`:** a link leads to a pin of the same floor and a tap on it opened nothing in two
  games (2027-01-01). `mabel-plugin support --built --maps` refuses it. Then compare each way in with the floor it opens, not only the place: the
  app opens the nth way in on the floor of the nth way back, and 26 of Chrono Trigger's 121 opened the house next door.
- **A hub needs a pin for each way out,** on the level the player stands on there, and Next rings the one that
  leads to its step's world (Demon's Souls, 2026-12-27).
- **On a phone, a numbered callout goes beside a thin thing, not on it,** or it hides what it numbers
  (Demon's Souls, 2026-12-27).
- **A Whole map for a game of many places** (sdk 0.49.0, #794; set `minSdk` for it). A pin that
  stands for a place carries `opensPlace: '<location id>'` (checked against the game's `locations`
  when the manifest is read: a wrong id fails the build): its card has "Open map" if the plugin
  has a map for that place, none while the level holds the pin back. Declare the world floor once
  in the manifest's `sharedLayers` (with `places: [...]` to offer it in some places only; left out,
  every place with a map) instead of copying it into each place, and give it its own `viewBox` when
  it is not the shape of the places'. A floor built from the player's own files (its pins and
  size read from them) is returned by asset code as `{ kind: 'sharedLayers', id, layers: [...] }`
  (sdk 0.49.0, MAP-507): the same floors, written to the game's local `manifest.json` and merged over
  the manifest's by id; each floor's `svg` is a floorplan another output builds (`maps/<id>.svg`). Next marks the pin that opens its step's place once that place
  is reached or the level allows it. A pin may add `standsFor: ['<location id>', ...]` for places with no pin of their own (a dungeon
  or house): Next or the player there marks this pin (one pin per place on a floor). Castlevania's per-place Whole map floor with `goal` pins is
  unchanged by all of this.
- **A place with no `opensPlace` or `standsFor` pin is marked for Next only if you say which pin it is.** A step names
  a place, and the app marks pins, so on a phone the player hunted through a dozen doors for "Cathedral". Give the step a `pinId` and the
  world map's way in `goal: { locationId, pinId, always: true }` (`plugin/ways-in.ts` in mabelguide-ps1). Leave
  out a place whose step starts somewhere else: a mark there sends the player the wrong way. A step naming
  two places is two steps (2026-12-29).
- **Look at each kind of pin on the darkest room, at phone size.** Final Fantasy VII's treasure was dark blue
  on dark blue: every test passed and nobody could find a chest until each kind had a colour and a shape of its own (2026-12-29).
- **Two worlds on one set of places: each step says which it means, and the disc proves it.** From that world's door,
  follow the rooms to the one whose script sets the count the step waits for (`chrono-cross/walkthrough.test.ts` in
  mabelguide-ps1); swap the worlds and the test must fail. A step that could be either marks none. A spot the story
  renames has several names on the disc: take the one it opens with.
- **Never show the game's own number for a room.** Call it what its script or doors say (a shop), a door
  to a nameless one "Doorway"; the floor buttons must differ, so count the rest from 1 within the place.
  A door's word is never the room's: a ship's bridge was titled "Way out", after the one door that is.
  Then look for pins on one spot: a door whose room the story picks is several doors in the script. Group by the
  spot, not by spot and name, and list them over every room of the disc (`doors.disc.test.ts` in mabelguide-ps1): a
  rule keyed by name too left 20 spots with two pins that disagreed (`XG-31`).
- **A place's late half needs a condition of its own.** A pin held back by its `area` shows once the place's early half
  was visited: give it the `revealWhen` of the side quest that names it, from one constant (`XG-32`, 2026-12-29).
- **A mark the game draws by subtracting its colour is drawn from the paper under it,** pixel by pixel: pasted flat, a
  red pen mark comes out the wrong red and hides the print (Silent Hill, 2026-12-29).
- **Number pins before leaving any out** (Legend of Mana, 2026-12-29): a player's own tick is kept by the pin's id, and
  moves to another pin when the numbers shift.
- **A flag has more than one writer.** Before a step reads one as "done", list every object on the disc that raises it and
  every one that drops it: an early elevator ride cleared Metroid Prime's hint for the Varia Suit, and Next led past it into
  the heat (2026-12-29).
- **What there is to use in a room, for the chat** (`roomThings` and a floor's `things`, `minSdk` 0.58.0): print what every door,
  switch and block of every room would say and read the whole list, not the room that was asked about. Say what opens a door only when it is
  in that room (Majora's Mask's doors beneath the well open for the Gibdos, not a switch); leave out a door with a lock of its own; mark what
  rises with `moves`; give another layout of the same place (Master Quest) a `when`.
- **Check a route tip against the doors on the disc and two walkthroughs, before the first commit:** of Metroid Prime 2's 45 or so directions
  written from the doors alone, 7 were wrong, and so were seven of Resident Evil's "north of" and "middle door", taken from guides and memory. Walk each through the rooms'
  own doorways, every door against what is held by then: a text can name real rooms and real doors and still be no way there (2026-12-31).
- **Next's mark carries the place's name, as Missions says it, never the prize's:** "Go to the Burn Dome" beside "Next: Morph
  Ball Bomb" is two places to a player, and tells what is there (Metroid Prime, 2026-12-29).
- **Put a thing's pin on its room's floor, not on the raw spot** (Resident Evil 2, 2026-12-29): on a small map the spot to stand on is often on
  the wall's line or on another thing's. Go by distance plus a price for each dot too near a wall; taking only well-clear dots
  sent two pins from a narrow corridor to the far end of an L-shaped room. Hold it with a disc test over every pin, by story.
- **A paper's or a key's number is named by the program's own list:** read it on the running game before writing "File" on the pins.
- **A side (left, west) and a thing's name come from the game's own map and program, never from a guide.** Resident Evil 2's laboratory had its
  passages the wrong way round for the Map, and Next said "Lab Card Key" for what the bag calls "Umbrella Key Card". Two disc tests hold it: each
  side in the text against the map's own places, each label against the disc's list of names (2026-12-30).
- **A spot read off the disc is never in the code, however it was found.** Name a pin by the place it leads to, or commit the event's or door's number,
  and let the build find the square. A disc test looks for every such spot in the game's folder: 27 doors stood there as pin ids (Final Fantasy IV, 2026-12-31).
- **Look at the pins on the map's own colours, in the app.** Most kinds are drawn in one blue, and so were one game's rooms: give each a `tint`,
  and an `icon`, for a category without one draws as a chest (Final Fantasy VIII's save points did). Look at the glyph before you choose its name (Pikmin's bomb rocks were a pistol), and give a category to each thing a player looks for by itself (2026-12-31).
- **A place named by a common word hides every sign with that word** until it is visited: one called "House" turned "To House 3" into "?". Give it a
  `reachedWhen` that always holds and gate its floors one by one. So does a name inside another ("Baron" in "Castle Baron") and one shared by several
  places: give each a `reachedWhen` (next line), and let no mission's title name a place (Final Fantasy IV, 2026-12-31). A way out within the same town carries no `area`, or its name waits too (EarthBound, 2026-12-31).
- **A place counts as visited only by a mark the game sets inside it,** never because the way to the next step seems to lead through: the map of the
  world let the player walk past one. Ask which rooms can run the event that sets the mark. A test compares the whole list of visited places,
  at every step of the story, with a table written by hand (Super Mario RPG, 2027-01-01).
- **Ask first what the app remembers of where the player was: places, nothing finer.** To hold back rooms not visited in a game that keeps no
  record of them, each room has to be a place. Settle that before drawing, or every id and pin is done twice (Final Fantasy VI, 2026-12-30).
- **The reader finds a room by the same code the map's builder does,** then a test sweeps every place: each one's own tiles laid in made-up
  memory gave the same room, 544 of 544 (Final Fantasy VI, 2026-12-30).
- **A way out that runs round the map's edge has no middle:** its pin landed in the centre of the castle. Put it on the edge itself.
- **When a unit changes (dots to metres), look for every bare number in the old one:** a mark's height of 1 was left behind (2026-12-30).
- **Prove a unit over every spot of the game before drawing with it:** one table of each spot's height beside the ground's own. Heights read at half
  their size passed 52 tests (each test's spots stood at 0) and two rounds of "put the mark on the ground". A correction that needs exceptions
  says the reading under it is wrong (Super Mario RPG, 2026-12-31).
- **A boss's mark goes under the pin category `bosses`,** where its skull comes from: Twilight Princess's looked like a chest with every test
  green. A mark made for one step gets a `context` of its own (2026-12-30).
- **`hiddenWhen` says a thing isn't there,** so "Show on map" finds no pin while it holds (MAP-381). To keep a pin off the drawing and still lead
  there, name the undrawn room as its `cell`: Resident Evil 2's first step had lost its button (2026-12-30).
- **A fixed-camera game's rooms can be drawn from what stops the player** (Resident Evil 2 and 3, 2026-12-30):
  - each door says where the player stands behind it. Those hundreds of spots are the oracle: for each reading of a flag or a figure, count
    how many lie inside a shape, and take the one that leaves next to none. When every reading leaves many, read the program's own test of a
    shape: in Resident Evil 3 one bit turns a box 45 degrees;
  - flood the floor from those spots with the player's width, and from the spots where things are looked at or taken, for the parts no door
    leads to. Start at the spot, never from the door's own area: that lies across the sill and leaked out behind the wall in 6 of Resident
    Evil 4's 104 rooms. Where the floor runs on under the scenery, stay on drawn ground. A spot at 0,0 is a placeholder.
    When a flood gets out of the room, find which start did it before leaving the room out;
  - a shape a door puts the player well inside of has gone by then (rubble): leave it out;
  - the game's own map gives only where each room lies. Check it by the doors: both sides of one meet within a few pixels.
