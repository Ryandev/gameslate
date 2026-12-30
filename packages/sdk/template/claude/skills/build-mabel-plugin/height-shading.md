# Height shading

Read before you shade a map's ground by height, relative to the player.

- **Hand over heights and the app shades the ground by the player's own** (Sonic Adventure,
  mabelguide-dreamcast, 2026-12-23; spec MAP-65 to MAP-92):
  - Type the drawing `FloorplanDrawingOutput` and set
    `drawing.heights = { data: encodeHeights({ triangles, walls }), reach }`: triangles in the
    drawing's x and y with the height in the game's units, each wall a line with its bottom and
    top. Use the ground's real triangles, not the grid the drawing was made from.
  - A map that hides rooms (a layer's `exploredWhen`, ground or walls shapes tagged with
    `data-cell`) is shaded only when the heights name the cells too: pass `triangleCells` and
    `wallCells` to `encodeHeights` (one cell id or `undefined` a triangle and a wall, the same ids
    as the drawing's `data-cell`; MAP-109 to MAP-114, #367). Without them the app draws the flat
    SVG, which is right but unshaded. A core older than that release refuses the file and also
    draws the flat SVG.
  - `reach` is about the climb between one stretch and the next; the app draws walls within a
    fifteenth of it from the player's height, so give each wall its own span and don't join
    walls that run down a hill.
  - Mark the flat drawing's fills **and its outlines** `ground: true`, and its wall lines
    `walls: true`: they are what an older app, or a device without WebGL, still shows.
  - Draw one quiet outline before the first marked layer, in a fill's ink (`#13263e`, a room's),
    or Hybrid draws it at every height (MAP-240): any other ink reads as a line, so a temple shows
    every storey's edges at once (Zelda, 2026-12-25). It goes under the ground and keeps the
    darkest ground apart from the page. Take it from the triangles' own edges; a grid's outline is
    a staircase that doesn't match the smooth ground. Test the drawing with the sdk's
    `strokesAtEveryHeight(drawing)`, which lists the layers Hybrid would draw at every height
    (expect none).
  - A line marked `walls: true` promises that the heights file holds it: the app draws the file's
    walls in its place, so one missing there is lost. Test that each is in both (floors under water,
    left out of the shaded ground, are easily left out of its lines too).
  - On an act split into floors, leave the ground above a floor out of that floor's heights and
    draw it as an outline, so it can't hide the player.
  - Leave invisible barriers out of an open level's walls (solid, but not drawn by the game): as a
    line they read as a fence or a path the player can't see.
  - Look at it zoomed in, on a phone, high up and low down. Players rebuild their maps to get it.

The rest is what the first fourteen games taught on 2026-12-23 and 24.

## The player's height

- **Check its sign and origin against the drawn ground first.** PlayStation's y runs down: turn
  the player, the people and the pins over together. Some games give the height at the eyes
  (Perfect Dark, GoldenEye): raise the ground by that much. Recorded state logs, snapshots or the
  game's own spawn points settle it without a run.
- **Fail on any recorded place with no ground under the player,** not on an average, and never
  filter one out: Vagrant Story's one odd sample was a doorway, which the game blocks.
- **Know which floor is the player's.** The app follows their height on that floor only; a picked
  floor is shaded around its own ground, and needs a finite `yRange`. Where a place opens on a wider
  map listing the same room (The Wind Waker's Great Sea), its close-up counts as picked (#345).
- **Check which view the Map opens on.** A game with a mesh opens on Render, where no shading shows.
- **Never take a map's cells off to get the shading;** name them in the heights (above). Without them
  every hidden room's ground showed (Ocarina of Time's Forest Temple, 2026-12-24).

## Which ground to shade

- **Prefer the game's collision** (its flags tell floor, wall and deadly ground apart). From a
  display mesh, find the bit that tells floor from ceiling and test it against the game's pathing
  nodes, or ceilings count as ground.
- **Decide what is "above" by each triangle's height,** not its section's floor. Where a floor is a
  set of rooms, shade what joins on without a climb. Where two floors meet at one height, start the
  upper ground a step below the cut. Test with three floors: a wrong cut passes with two.
- **Cut water out of the ground polygon by polygon;** sampling loses small pools over a big
  triangle. Water level with the ground leaves it dry; a hazard level with a floor wins. Test both.
- **A steep face that leans back is ground seen from above;** only near-upright ones are walls. Test
  walls at waist height over the ground, so kerbs and lintels drop out.

## Lines and pins

- **A side only one triangle has isn't always an edge.** Drop stretches with ground at one height on
  both sides, skip tiles stored twice, and count what is left on the real disc (The Wind Waker went
  from 10,890 lines to 71).
- **The app draws only walls near the player's height,** so a line that hides a secret would vanish
  and show the way in. Draw every wall faintly over the ground too, and give that line the height
  of the room it faces (Doom).
- **Once the ground is shaded, a level's own bright edges can go.**
- **Put every pin and creature on the ground at its spot, then choose its floor.** "Higher" and
  "Lower" read a pin's height, and parsers often store 0 for unknown.

## Reach, speed and proof

- Reach: a castle's is about 30 m (12 made it one grey, 70 hid the stairs).
- Work heights out only when a map is drawn: for every room in every builder thread, Vagrant Story's
  build went from 11 to 60 s. Where textured maps share the builder, make the drawing a function.
- Test the drawing, not only the function that picks the ground, with more than one room. The sdk's
  `isValidAssetOutput` checks a drawing with heights; the plain schemas reject the bytes. Compare
  each floor's triangles with its outline's area: it finds a filling bug at once.
- Time moving on one level and across a level change apart, in a long run: a graphics card's first
  draws are slow. Delete scratch maps before a rebuild for pictures, or the app says another version
  made them.
