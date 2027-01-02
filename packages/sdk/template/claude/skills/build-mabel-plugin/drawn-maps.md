# Drawn maps

Read before you paint a map's picture from the game's own tiles, textures or models.

What Legend of Mana's, Chrono Trigger's and other games' painted maps taught by 2026-12-25. The
picture's frame, cells and ids are in `maps.md`; the 256 MB an asset may write is in `assets.md`.

## Before painting

- **Settle texture formats from a snapshot's video memory or draw list,** at once, not by trying
  formats until one looks right.
- **Copy the file that identifies the game along with its map files,** and run the real build on the copy the
  same day: without that file the build doesn't know the game (Sonic Unleashed, 2026-12-27).
- **Read the game's own rule for where one can stand before drawing an Outline,** and hold it to the ways out: 1,467 of Breath of Fire IV's 1,593 lay on
  cells the rule marks so, before any picture was looked at. Then ask which ground recorded players stand on: the rest may be scenery (2026-12-31).
- **Pick a map's files by the state they are for** (the story, the time of day), never the first listed: that one can be another visit's. A picture is what
  the file holds, not what the player sees: apply the opening script whose marks are always set by then (Suikoden).
  A world map changes with the story too, by a table in its program (2026-12-31).

- **A whole room in pure green, yellow or blue is stand-in shapes:** the game shows a painted picture
  there. Lay that picture over the room through the camera it was painted from (Ocarina of Time's
  Link's House, `room-paint.ts` in mabelguide-shipofharkinian).
- **Before leaving out a floor, look for it in the boss's and other objects' files,** not only the room's.

- **Try one place of each kind on the Map before painting them all.** Where the route line is the map, a
  picture that opens without lines hides it: Sonic Unleashed's day stages kept their outline.
- **A room painted from an angle needs its camera on the floor,** not positions turned into picture
  pixels: maps built before the update then put the player in the wrong place, and every distance is
  wrong (Chrono Cross, core #829).

- **Draw the real place, not the game's map screen** (the maintainer, 2026-12-30: "the game not the map from
  the game"). Use the game's map object for where a room goes, its floor and its name, and at most as a
  zoomed-out or second view: Hollow Knight's drawings read as an outline until its rooms were rendered.
  Offer Render only where the game's own graphics draw the place well; else the game has Outline alone, and
  plain shapes are never called Render (Metroid Prime's were).
- **Before saying rooms can't be laid out, try the game's own arrow numbers and doors.** What moves the arrow on the
  game's map screen places a room, and the way the player faces at a door gives its turn: check one against the
  other wherever the disc has both (Silent Hill). Work out each room's walls before merging rooms, or the shared
  edge is lost. Where doors lead where they can't, draw the player's room in the middle and each next one through
  its door, and leave out one that would lie on another (2026-12-30).
- **A hand-drawn map is out of scale on purpose.** Measure, room by room, how much of the floor the player can
  stand on is on the drawing. Open an area under a set share in Outline (`opensAs: 'outline'`, sdk 0.55.0), by
  area, never by room: the look must not change at a door. Never bend a room to fit.
- **A drawing can be blank on purpose:** the game shows some rooms only in parts. Let those through by a rule and stop on
  any other blank.
- **A hidden part painted over its room shows early** unless its silhouette is cut out of the room's
  own area (`cellAreas`) until it is found.

## Painting

- **Choose what to cut away by the heights a player can stand at,** so a roof goes and a bridge stays.
- **Mask ground per pixel,** not per tile or triangle: a tile is often half ground, half drop.
- **Apply a piece's bones before you place it,** or its parts land around the wrong origin.
- **Paint no lines into the picture:** the app draws them. Keep a full tile grid out of an outline's
  strokes too, and take shadows and drop lines from the side two tiles share.
- **The game's own pixels, with the app's light lift and nothing else** (MAP-216): not smoothed,
  not repainted. Every drawing brief says so. Where the pack paints the picture it lifts it itself:
  one curve for the whole map, near-black left alone, for a curve a room shows at the joins and lifted black turns
  empty space into ground.
- **Look at a new picture with fog on, on the Whole map, and with Render, Outline and Tilt each pressed** (one was empty with every test green). Rooms been in were darker than the app's grey for the
  rest, so the map read backwards. Choose each area's ground by how light it is against that grey, not by one
  lift for all.
- **Time the build in the sandbox on the PC, the Whole map above all:** calls and small objects per pixel cost far more
  there than in Node. Hash what is built before and after you speed it up.
- **Size pictures for an iPad,** zoomed in, not for a phone or a contact sheet. Frame each building by its own
  rooms, never by the whole set: one far shed makes the rest a dot.
- **A room's file can hold what only a scene shows,** beside the room. Indoors, keep the pieces that lie against one
  another round a door or an event.
- **One room can have several states.** Choose which is drawn, and take the pins from all but an escape's (Super
  Metroid, 2026-12-30).
- **A floor from collision data:** the highest at a spot counts, not the first; a slit needs a body's width; one with
  nothing drawn on it is there to catch what falls, but for a narrow gap such as water. Count the shapes that
  don't close before filling any: some run on into the next square (Silent Hill, 2026-12-30). Then ask, for every room, that each doorway is joined
  to the others over its ground: half of every floor of Metroid Prime's was missing, the pictures looked fine, and this named 34 rooms (2026-12-30).
- **Two surfaces in one place: ask which one is on top,** not only that they are apart. The smaller isn't always: a
  road's line can be a bigger face than the road under it, and the first fix for flicker hid 440 m2 of lines
  (Silent Hill, 2026-12-30).
- **Have the disc test run `isValidAssetOutput` over every place it builds.** A drawing holds 100 layers: 7 of Soul Reaver's 20 places failed only in the real
  build. Join by storey, not a layer set a level, and lay out by which gates join, not by file name; gates that don't meet are listed as seams
  (2026-12-31).
- **A fix of where marks stand moves marks everywhere.** Print every mark before and after and look at each place that changed. Where the player arrives
  through a door says how high it is, and water's surface is not its ground (Super Mario RPG, 2026-12-31).

## Proof

- **Draw every map on the disc small, on one sheet, the first day, then look at each large before writing a test.** Make the sheet again after the last
  fix: a scene's own copy of a place, and a place's old doors after the story has changed it, pass every test too. The sheet shows flat green, blue or yellow where
  a script switches a tile (under a door or a lamp), left-over rooms and a whole kind drawn wrong (Final Fantasy VII, Breath of Fire IV); it hid a door from another camera on Final Fantasy VIII's classroom wall. So
  have the code list each place that took a fallback, and look at those large. With several discs, try each: the last one can number its files
  differently (2026-12-31).
- **Look at one whole map of every kind for black or white shapes before the first release.** Super Mario Sunshine went out four ways
  wrong, every test green: crates and windmills in a stand-in picture (8 x 8, a cross), for the game dresses them from a second file; signs in
  black, for the stage's file gives their colour; ships and cups bleached, for the highlight's light was taken at full strength; sand
  sculptures standing that start with no height. Have the code list each placed thing whose picture comes out 8 x 8, all white or all black, and look
  at the sheet all the same: a thing with no picture at all passed that list (2027-01-01).
- **Two lists of one kind side by side in a format: prove with numbers which is which before drawing.** The wrong one of Spyro's two colours a
  corner looked "a little strong" in 18 levels, and only the darkest gave it away. Through the picture one list gives the other, not the other way round (2026-12-31).
- **A strange tile on water (a number, an arrow, a letter) is a picture the game copies in as it runs:** look for the list of copies in the map's header. It stood in 103 of
  Breath of Fire IV's maps, and no test could see it (2026-12-31).
- **Compare the drawing with the live position on every map and in every room, not a few:** one building stood 174 m
  off. After a change to how a map is drawn, compare every floor before and after, and photograph the places the
  measure says lost most (Silent Hill, 2026-12-30).
- **Flicker needs three frames a couple of degrees apart:** one still picture passed it (2026-12-30).
- **"The disc has none" is checked where the gap is,** by drawing what the disc holds there beside what was made of
  it: a missing corridor was put down to the disc for a day, and was ours (Silent Hill, 2026-12-30). The other way round, list the files no door leads
  to, and hold the ground to the doors' own arrival spots: a whole file of doors belonged to other screens (Suikoden, 2026-12-31).
- **Judge a dark place in the app, against the page's own colour,** by whether the way through it can be followed. Before
  reading any picture, check it is newer than `yarn build` and the map build.
- **Measure every room before you fix one:** the share of its walkable ground whose top surface is
  missing, untextured, black or plain grey. A contact sheet hides a room that is half missing. Write
  the test with the game's first drawn map, gated on the player's files, and have it list the rooms
  over the limit (`plugin/zelda/tools/scenery-archive.test.ts`, mabelguide-shipofharkinian).
- **Draw your mesh from the game's own camera, beside its screen.** The camera's place and matrix are in memory: one look checks shape, colours, his
  spot, his facing and the pins, which hours of sheets from above didn't. Do it with the first dump (Spyro 2, 2026-12-31).
- **Prove a unit over every spot in the game, not by marks that look right:** one table of each spot's height beside its ground's. Super Mario RPG's
  were read at half size in 18 places, and Spyro 2's faces floated over its ground. A correction that needs exceptions means the reading under it is
  wrong, and a test where every height is 0 holds none (2026-12-31).
- **Walk by your own outline in the real program:** where he gets stuck, the outline is wrong (Secret of Mana's slanted edges and cut bushes, 2026-12-31).
- **Check the height painted, not only that something is.** At every pin, path point and enemy, compare
  the painted ground's height with the floor it stands on: the highest ground that faces up is often a
  roof, and every test passed while roofs and snow covered rooms people walk through
  (TimeSplitters 2, Sonic Unleashed). Paint the floors that can be stepped to from known places; one
  never reached is painted only where it is the only one (`plugin/sonic-unleashed/tools/drawn/stood.ts`,
  mabelguide-xbox360).
- **Put every pin through the layer's own `affine` and look for paint there, on every map.** Compare the
  maps where many miss with their Outline: a miss on both is an old fault or something in the air, a
  miss on the picture alone means it is out of line.
- **Mark the path points on the picture before calling a map right:** covered rooms show at once.
- **A change that widens which files are read tests an unreadable neighbour** beside the real one.
