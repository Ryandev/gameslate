# Map

- **MAP-01** The place name sits under the floor buttons on the Map page, and on no other page.
  _(the maintainer, 2026-12-09)_
- **MAP-02** Tilting the map into 3D keeps the theme's background; it never turns white.
  _(the maintainer, 2026-12-09)_
- **MAP-03** What's selected on the map (a floor, the 3D button, an option) is marked in the
  theme's selection colours, as on every other page, never in its green.
  _(the maintainer, 2026-12-09)_
- **MAP-04** A game's skin only recolours the map; it never changes the map's layout.
  _(the maintainer, 2026-12-09)_
- **MAP-05** A pin the save says is gone for good (a beaten enemy that won't come back) is not
  drawn. _(the maintainer, 2026-12-09)_
- **MAP-06** Floor buttons show only when a place has more than one floor: a single one switched
  nothing and repeated the place's name. _(the UI checklist the maintainer approved, 2026-12-09;
  found by the review of the map)_
- **MAP-09** With no floor buttons, the place name takes their place in the map's top-left corner,
  beside the tools, wrapping to two lines rather than being cut off; with floor buttons it sits
  under them (MAP-01). The Map shows no status strip (Majora's Mask's clock). _(the maintainer,
  2026-12-10)_
- **MAP-08** A drawn map has no backdrop of its own: only its floors, walls and marks are drawn,
  so the page shows through around them, as on the Zelda and Doom maps. A plugin's `background`
  colour is ignored. _(the maintainer, 2026-12-10: black backgrounds on Super Mario 64's and
  F-Zero X's maps "where it should be clear")_
- **MAP-10** The map's Note and Nudge (with an AI set up, CHAT-13) buttons show their icon and their word. Only on a phone
  held upright (under 520 px wide), where the row is short of room, do they drop to their icons
  alone, wherever the place name sits; their names stay for screen readers. _(the maintainer,
  2026-12-12, design call (l): "use both words and icons, drop to icons only where space is
  limited, e.g. phone portrait"; until then a phone showed icons only when the place name sat in
  the map's corner)_
- **MAP-11** A position the game reads as no number (NaN while it loads, or infinite) is no
  position: the map shows no arrow for that moment, and the arrow comes back with the next real
  position. The rest of that reading (counters, items, the place) still reaches the app, whether
  the plugin was built before this or after, and the plugin's log says so once a game session
  (again only if the plugin logged something else in between), so a position that never reads
  isn't silent. An enemy's or a character's bad number still refuses the reading, loudly. _(the maintainer,
  2026-12-12, design call: "OK"; until then the whole reading was dropped and the arrow froze)_
- **MAP-07** A pin takes taps across 44 px however small it's drawn, and where two pins' tap areas
  overlap, a tap opens the pin nearest it (the maintainer, 2026-12-10).
- **MAP-629** A live enemy or person takes the tap from a done pin beneath it: where its marker covers the
  middle of the pin, or on its own drawn marker where the two only overlap. A done pin that is still a place
  (MAP-180) or opens a map (MAP-559), and one that isn't done, takes its taps as before. _(a live enemy on a
  taken treasure opened the treasure's card, "Collected", 2026-12-31)_
- **MAP-12** A route goes up and down floors: where a place's floors are joined by stairs or a
  door between them, the route from the player to a spot on another floor takes them, as many
  floor changes as it needs, instead of stopping at the floor's edge or crossing it in a straight
  line. It keeps off a locked door between floors (one needing a small key) while another way is
  open; when the locked one is the only way, it goes through it and says what it needs ("needs a
  small key"). _(the maintainer, 2026-12-12, #13: room-to-room routing over doors for the Zelda
  ports, MM first, respecting locked doors; until then Woodfall Temple's only small-key door and
  both its staircases were dropped)_
- **MAP-13** Each stretch of a route is drawn on its own floor. The map keeps showing the
  player's floor; where the route leaves it, a tag in the route banner's style at the stairs or
  door says where it goes ("Up to Floor 3", "Down to Floor 1", only that: what a locked way needs
  is in the route line, MAP-469), and on the floor it arrives at, a tag says where it came from ("From Floor 2").
  Tapping a tag shows the floor it names, until the player reaches that floor; then the map follows
  their floor again. A stop that names no floor is on the floor whose walk data holds it, for the
  route, the map and the distance readout alike. A route the walk data can't take between floors
  (data that doesn't join them) goes straight and shows the destination's floor, as before, on the
  screen that asked (MAP-602). The
  tags and the distance readout name each floor as its button does (MAP-15: "Up to Gallows" under
  "Wine Cellar", not "Up to Wine Cellar - Gallows"). _(the maintainer, 2026-12-12, #13; the three
  sentences before the last from the review of nav-floors, the last from the review of the floor
  list)_
- **MAP-14** A place's walk data that leads to a floor or a room that isn't there, is missing, or
  can't be read is not half-used: the map plans no walking routes there and says so, naming the
  floor as its floor button does, without the place's name where the button drops it (MAP-15):
  "Walking routes are off on this map: the walk data for Floor 2
  leads to a floor that isn't there. Rebuild the maps in the cog (⚙)." When the PC doesn't answer
  for it (offline, or an error), the map says the walk data couldn't be loaded, not to rebuild, and
  offers Retry. A build whose walk data leads nowhere fails in the cog, naming the floor.
  _(the maintainer, 2026-12-12, #13; fail loud; worded and split by the review of nav-floors)_
- **MAP-15** A floor button doesn't repeat the place named under it: where a floor's name starts
  with the place's name and a separator (" - ", " – ", " — " or ": ", in any case), or is the
  place's name with the rest in brackets ("Arni Village (Room 27)" reads "Room 27"), the button
  shows only the rest ("Wine Cellar - East Wing" under "Wine Cellar" reads "East Wing"), its full
  name kept as its tooltip. Where that would leave a floor with no name, that floor keeps its full
  name; where it would leave two floors named alike, every floor keeps its full name. The
  plugin's data keeps the whole name: **Decided (the maintainer, 2026-12-12): a plugin's build
  never drops information to shorten a name; shortening for display happens in the UI**
  (`docs/plugin-architecture.md`). With places as ordered levels (#18) this stripping becomes the
  fallback for floors that carry no name of their own. _(the
  maintainer, 2026-12-12, playing Vagrant Story: "the map names all start with 'Wine Cellar -' yet
  we show 'WINE CELLAR' label underneath, so dropping that saves space")_
- **MAP-16** When a place's floor buttons don't fit on one line in the room beside the map's tools,
  the floors become one dropdown listing every floor, showing the current one in the theme's
  selection colours (MAP-03), with a touch area of 44 px; choosing a floor there shows it, and
  choosing the player's own floor follows them again. Where they fit (a tablet with room), the
  buttons stay. It is judged from the screen's real layout, again on a resize, a rotation or a
  change of floors, and the place name stays under it (MAP-01). _(the maintainer, 2026-12-12:
  "the list of floors is so much, it overflows the UI … if we have more than one line of items,
  use a dropdown")_
- **MAP-17** When the game shown has maps built by other asset code than its installed plugin's
  (SETTINGS-45), the Map says so once, above its tools and not for each floor: "This game's maps
  were built with Ship of Harkinian 0.5.11, not the installed 0.7.0: rebuild them in the cog (⚙) to
  update them.", or for maps built before builds recorded it, "This game's maps were built with an
  older version: rebuild them in the cog (⚙) to get the latest maps." When the PC can't say which
  version built them (its record can't be read, or the PC didn't answer), the Map says that
  instead of nothing. When the installed plugin has no asset code for the game, the Map says it
  can't rebuild them, not to rebuild: "This game's maps were built with Ship of Harkinian 0.5.11;
  the installed Ship of Harkinian 0.8.0 can't rebuild them." _(the maintainer, 2026-12-13: "Maps built with Ship of Harkinian 0.5.11;
  rebuild to get routes through doors")_
- **MAP-18** A long press on an empty spot of the map opens the note editor there while the finger
  is still down, and lifting the finger leaves it open, however long it was held; a quick tap opens
  no note. _(ui:demo's long-press check, 2026-12-14: a finger held past about a second closed the
  editor it had opened)_
- **MAP-19** A pack can hide a map's unexplored cells: its drawing tags each shape with a cell
  (`FloorplanLayer.cells`, one id a path, drawn as `data-cell`), and the map layer says when each
  cell is explored (`exploredWhen`, a condition per cell id, such as a bit of the game's own map
  memory). Below level 3 a cell not explored is drawn as its shape in one flat grey fog, no
  room's lines inside it, standing 3:1 or more against the map's background, at "Where to go next" (corrected by the maintainer's "it
  wasnt clear the unseen areas", 2026-12-17: an outline alone drew every room's lines in grey and
  read as rooms), and not drawn at "Only what I've found"; at "Everything" every cell is drawn. A cell
  the layer names no condition for, or whose condition isn't read, is drawn (unknown is never
  "not explored"). While a layer hides cells it's drawn by its vector drawing, or by its rendered
  picture cut to those cells (MAP-27), or by a 3D mesh that names the cell of each part (MAP-93 to
  MAP-97), never by a mesh that doesn't, which can't leave a cell out; and by
  nothing until the vector drawing has loaded. _(mabelguide-ps1's
  Castlevania: Symphony of the Night, which streams `g_CastleMap`, 2026-12-16)_
- **MAP-20** A pack can file what its game's data says of each kind of enemy or actor (`actorNotes`,
  a file its asset code builds on the player's PC, keyed by `actorLabelToSlug` of the label):
  HP, other stats in the game's words, what it's weak to, resists, is immune to and absorbs, and
  its drops with their chance. A live enemy's dot, or an enemy or actor pin, opens a card with
  them on labelled lines (design rule 10), a drop's chance first ("3.1% · Potion"); a line the
  pack gave nothing for is left out. Below level 3 a drop naming something unseen is its chance,
  a "?" and a Reveal. None of it goes to the chat. A file that can't be read is the banner's
  "rebuild in the cog". _(mabelguide-ps1's Castlevania: Symphony of the Night, 2026-12-16)_
- **MAP-21** A map layer may draw a floorplan another asset of the same game builds, so a drawing
  several places share (a whole castle under each of its zones) is built once. A build writes the
  place once that drawing is written in the same build, or kept with an asset that was up to date;
  one left on disk by an earlier build doesn't count. When the build ends without it, the place's
  asset fails, naming the drawing and why (its asset failed, the build was cancelled, the asset
  building it waits too, or no asset built it), and the place's last good build stays.
  _(the lead's follow-up, 2026-12-17: Symphony of the Night rebuilt its whole-castle drawing in
  each of 30 zone assets because a layer had to draw its own asset's floorplan)_
- **MAP-27** A layer that hides cells (MAP-19) and has a rendered picture shows the picture when
  the map's switch is on it: only inside the shapes of the cells the level draws whole, a cell not
  explored as the fog MAP-19 draws at "Where to go next" and not at all at "Only what
  I've found". A shape naming no cell is drawn as the vector drawing draws it and uncovers none of
  the picture. Turned or tilted, or before the vector drawing has loaded, it's the vector drawing
  or nothing, never the raw drawing of every cell. _(the maintainer, 2026-12-17, live
  review of Castlevania: Symphony of the Night: "Can we have the map actually rendered (or an
  option in the map UI, like Windwaker from line to render or whatever it was)")_
- **MAP-28** _(superseded by MAP-211: the switch's names are now Render, Outline and Hybrid.)_ The map's switch between a place's rendered picture and its line plan read
  "Drawn" and "Outline", in every game, and the Map Options row that picked the picture by default
  read "Drawn map": a rendered picture isn't always 3D. _(the maintainer, 2026-12-17, after
  testing Symphony of the Night's drawn rooms: "we need a better name than Line/3D, here its not
  3D, maybe Line/Render ? or Outline/Drawn (to apply across all games)")_
- **MAP-29** A checklist whose rows are places on the map (each entry's `mapCell`, a cell id its
  drawings tag) gets a Map Options switch, "Areas not explored" (with several such lists, each
  names its list: "Areas not explored: Rooms"; renamed from "Rooms left" by the maintainer,
  2026-12-17: "the slightly obscure name 'Rooms left'"), off until turned on. On, every cell of the list's rows not yet found is marked with a pale veil
  and a thin light edge, on the Render picture and the Outline alike, on every layer whose drawing
  has the cell (a drawing names cells it doesn't draw in a `cellAreas` layer, so a layer drawn
  room by room can still mark a room's cells one by one). A row found or out of the list (its
  `when` unmet) isn't marked; a row not read gets a dashed edge, no veil, as every not-tracked
  mark is dashed, so it never reads as found. At "Everything" and at "Where to go next"
  every row left is marked (a mark is a shape, no name); at "Only what I've found" only the rows
  the list names. Turned or tilted, nothing is marked. _(the maintainer, 2026-12-17, testing
  Symphony of the Night's rooms list: "a togglable overlay that slightly dimmed that square ... so
  the user can see what parts of the map are counted (like the hud/mini-map)")_
- **MAP-30** Tapping a row of such a list opens the map with its switch on, on the first layer of
  the player's place whose drawing has the cell (the shown one first), centred on it and the cell
  outlined in gold (over a dark line, to read on gold art) until the next place, coming back
  not bringing it back; tapping a place's heading does the same for that place's
  cells left. A cell no layer of the place draws opens the map where it was, nothing outlined.
  _(the maintainer, 2026-12-17, as MAP-29)_
- **MAP-31** A pack can name the places a map layer draws (`placeNames`: each a name, the point it's
  drawn at and, optionally, the `area` it names, a location id), and the map draws each as text over
  its place, on a solid plate in the titles' font at one size whatever the zoom: above the drawing,
  under the pins and the player, never grouped into a count and never a tap target (a tap reaches
  the map or the pin beneath). A name sits on its point, or steps aside (above, below, left, right,
  a corner, a second line out) off pins, group bubbles and other names, and off the player where any
  spot is (else it lies under the player); it fades out while no spot is free, coming back as a zoom
  makes room; pin labels keep off the names. At "Everything" every name is drawn; below it a name
  with an area is drawn once the player has reached that area (SPOILERS-12's areas visited) and not
  at all before, at "Where to go next" too (the fog of MAP-19 already shows what's left;
  a name is what it is); a name with no area is drawn unless it names something unseen
  (SPOILERS-07). The player's own area's name is placed first. _(the maintainer, 2026-12-17, testing
  Castlevania: Symphony of the Night's Whole map live: "under the Whole map I didnt see the area
  names": its zone names were pins, grouped into count bubbles at the overview zoom)_
- **MAP-32** A map drawing built on the player's PC that is rebuilt while the Map is open is
  redrawn from the new build (its cells, fog and names) without leaving the Map, and the drawing
  before stays shown while the new one loads. _(the maintainer, 2026-12-17, testing Symphony of the
  Night live: the unexplored fog showed only after "going via the inventory to go back to the map";
  the PC rebuilt its maps a minute after the deploy, and the open Map kept the drawing it had
  fetched, whose address never changed)_
- **MAP-33** Map Options has two groups, each under its heading and set off by a rule, read out
  as a group. "Map view", how the map is drawn: "Render", "Outline" and "Hybrid" (with a rendered picture), "Area
  names" (on a floor where the spoiler level draws place names, MAP-31), "Areas not explored"
  (MAP-29), "Walked trail", "Two-finger rotate & 3D tilt", "Health bars" and "Level bar" (MAP-194,
  MAP-195) and "Group nearby pins". "POIs", which
  pins show: the kinds of pin, "Hide completed markers" and the pack's pin categories; the kind
  once called "Points of interest" is "Secrets & collectibles", so no row repeats the heading.
  A switch is offered only where the map has what it turns. "Area names" is on until turned off, saved on
  the device like the others; off, the shown floor's place names aren't drawn. _(the maintainer,
  2026-12-17: "Do we not want these area names as a toggle item?", and "perhaps we change 'SHOW ON
  MAP' header to 'POIs' to differentiate between 'Rooms Not Explored' being a POI on screen &
  'Areas not explored' affecting the presentation")_
- **MAP-34** The map shows one pop-up at a time: opening a pin's card, a "?" pin's included,
  closes Map Options, as a tap on the map or a new note already did. _(found by the offline UI
  check, 2026-12-18: a pin's card opened beside Map Options, which covered its route's "Clear
  route")_
- **MAP-35** While a live game is on its title screen or in its menus (its phase `title` or
  `menu`) and there is no map to show, the Map says so ("On the game's title screen: the map shows
  once you're playing."), never that a map of the place is missing or wasn't built. With no game
  live the Map isn't shown at all (SHELL-23). _(found live on the gaming PC, 2026-12-19:
  Symphony of the Night's title screen said "No map of "Menus" was built from your game files",
  which reads as a failed map build to a tester; amended the same day, found on a Pixel: with no
  game running, the Map still said "On the game's title screen" from the last state, which
  #74 settled by showing no page of the last game)_
- **MAP-36** A place and a floor may carry `levels`: the names of where it is, broadest first, its
  own last (Vagrant Story's Gallows: "Lea Monde", "Wine Cellar", "Gallows"; Majora's Mask:
  "Termina", "Woodfall", "Woodfall Temple", "Floor 2"). No level has a kind (a Zelda floor is a
  floor, a Vagrant Story "floor" a room, a Doom map has none), so the core only knows how deep one
  is. They are optional, so a plugin that gives none is unchanged (sdk 0.16.0, not a contract
  change), and `act` stays apart: it is about time and story, not space. A list that is empty, has
  a blank level (spaces only), more than 8 levels, a level over 64 characters, or isn't a string
  list is refused when the registry is read. _(the maintainer,
  2026-12-12, #18)_
- **MAP-37** Where a floor gives levels its button, or its entry in the floor dropdown, shows its
  own level, and the caption under them shows the level above it (the floor shown's, so it follows
  the floor chosen); where it gives one level only, or the place has one floor (so no buttons), the caption is the
  place's name. Where two floors' own levels read alike, each button also says the level above. The tags and
  messages that name a floor name it as its button does (MAP-13, MAP-14). _(#18)_
- **MAP-38** No screen shows the same level twice: the caption never repeats a floor's button,
  a floor's own level never repeats the level above it, and no floor's own level is the level
  above another floor's (the caption would read like a button). _(#18)_
- **MAP-39** Where a place is named out of context, without its map, the whole list is given,
  joined with " › " and ending at the floor the player is on: the AI chat's description of where
  they are, its chips and questions, and the Missions and Chat headings read "Lea Monde › Wine
  Cellar › Gallows" (a place with the act adds it in brackets, as before). The floor is the one
  the player's position puts them on, chosen as the map does but without its half second of
  hesitation at a floor's edge or the player's own pick of another floor, so for a moment, or
  while they look at another floor, a heading can name the floor the map isn't showing. A pin's
  "Ask AI" names the floor that holds the pin. The map's own caption
  is not out of context: it names the place's own level or the level above the floor (MAP-37).
  _(#18)_
- **MAP-40** A plugin that gives no levels keeps today's behaviour: the floor buttons' prefix
  stripping (MAP-15) stays as the fallback for a floor with none of its own, and a floor that
  gives levels is never guessed at from its name. Out of context a place is its name, as before.
  _(#18)_
- **MAP-41** The plugin skill template tells authors to give `levels`, not joined names ("Wine
  Cellar - Gallows"), and the sdk's `levelProblems` (run on the registry when it is read, and for
  a plugin's own tests) refuses a level that repeats the one above it (neighbours, any case, spaces ignored), a floor
  whose list doesn't start with its place's and go deeper, and a floor whose own level is
  another floor's level above. _(#18)_
- **MAP-42** With a mouse, a press that starts on a marker (a landmark or pin, which is a button laid over the map) drags the map like a press on the bare map, at any zoom (MAP-583). A press, on a marker or the bare map, is a click until it has moved more than 4 px (a shaky hand: the map stays, Follow stays on, the marker is pressed); past that it is a drag, the pan counts from where the press began, the stage shows the grabbing hand, the marker lets go of the keyboard focus, and the click that ends the drag does not press the marker. A drag on the bare map ends in its click as before (it closes an open card). Found on the demo page, where the map is covered in markers and a mouse drag mostly began on one and did nothing (#24). Touch is MAP-584. _(Until 2026-12-29 a drag did nothing at the opening zoom.)_
- **MAP-43** The map has one zoom button with five levels, the same on every map of every game: 1, 2, 3,
  5 and 8 times the whole map. Each tap goes to the next one closer, and after the last back to the whole
  map. _(The maintainer, 2026-12-31, on Super Metroid: "I just want a cycle of zooms, 1 button and after
  tapping on the max zoom, it goes back to the lowest preset zoom levels"; 2027-01-01: "just pick a set
  amount of zoom levels across everything, every game & call it". Five were picked. This replaces the
  2026-12-20 decision that the map has no zoom button, and steps sized by each floor's rooms, which were
  never released.)_
  - The level tapped is the player's choice: every floor and place after it opens at that level, on them
    with Follow on (MAP-633), and so does the Map after a change of tab, until they tap another. _(The
    maintainer, 2027-01-01: "Do we really want the zoom levels changing between maps loading?")_ Another
    game, or Mabel's page loaded again, forgets it. A zoom by hand, a drag and the zoom readout choose
    nothing: the next floor opens at the level chosen before. Pressing Follow ends a choice of 1 times.
  - A floor picked by hand is shown at it too, about the middle of the page. A spot another screen asks for
    comes before it.
  - Another place's map, a shared floor, and a floor of their own that the player has no spot on open whole;
    on the first two a tap chooses nothing.
  - From a zoom made by hand, a tap goes to the next level closer, or to the whole map when none is; a
    level less than a tenth closer is passed over.
  - With Follow on, a tap zooms about the player and Follow stays on, but for the tap to the whole map,
    which ends it (MAP-583). From the whole map a tap goes to the player with Follow on, where they are on
    the floor shown; else, and with Follow off, it zooms about the middle of the page. A tap never turns
    or tilts the map, nor puts it back flat.
  - It is a magnifier (with a minus at the last level) over five dots, lit up to the level the
    Map is at, 44 px square, reached by Tab and pressed by Enter, and read out as "Zoom: step 2 of 5". It
    stands in the corner across from the tools; in a map 520 px wide or less, above them at the right
    edge, and there a place's card or Map options hides it while open. A Map with no map to show has no
    button.

  It also zooms:
  on a touch screen by pinching, or by double-tapping (one finger, for anyone who can't pinch:
  WCAG 2.5.1); with a mouse by the plain wheel over the map (no Shift or Ctrl: the app's Map fills
  its page, so there is nothing else for it to scroll) or by double-clicking; on a trackpad by
  scrolling or pinching over it, a little per movement rather than a whole step per event (a
  mouse's notch is one whole step); and from the keyboard by + and − (or = and _, the same keys
  unshifted or shifted) while the map has the focus: Tab reaches it, a screen reader hears
  "Press + or − to zoom the map", and a focus ring shows round it over the map. A double-tap or
  double-click zooms in about the spot it lands on, and the same again on a zoomed map goes back
  to the whole map; on a pin, a button or a card it is theirs, not a zoom, and so are the keys on
  a card's own buttons. A key with Ctrl, Alt or Meta is the browser's own page zoom, and typing in
  a note never zooms. The wheel at a limit (out on the whole map, in at the closest zoom) is left
  to the page, so the demo page scrolls past the map. Once zoomed, the zoom readout in the tools
  ("2.5×") takes the map back to the whole of it in one press; its name and tooltip say so.
- **MAP-44** The map's bottom tools (Tilt or North, Render, Outline or Hybrid, Follow, and the zoom
  readout once zoomed) sit on one row inside the map on a phone 340 px wide (the demo page's phone
  frame) and 390 px wide, tilted or flat, showing Render, Outline or Hybrid. Found on the demo page, where they wrapped onto a second
  row with + and − (the maintainer, 2026-12-20).
- **MAP-45** While the PC builds the current game's maps and the Map has no map of the place the player is in to show, the Map says "Building this level's map…" where the map will be, with no count and no bar (the count is the notification area's, MAP-53: one count on the page), from the job the cog shows (`/api/plugins`, polled while the game's pack builds maps, every second while the job runs). Before the build has listed its parts it says only "Getting the game's files ready…". A failed build says "The map could not be built:" and why. A build of another game, or one that has finished, is not said in the placeholder (a game with none built has MAP-578's line for another game's build); when a build ends the PC says `assets:updated` and the map loads in place. _(the maintainer, 2026-12-20, #94: "the map page is 'building...'"; until then the Map said none were built and to press "Build maps" while a build ran; amended 2026-12-20, #133: it was "Building the map…" with "N of M parts built" and a bar, for the whole build, and is now only for a place whose part is not stored yet)_
- **MAP-46** The pin's card for a pin that stands for a stage goal says both: the goal's line
  ("Linked to stage goal: ... (2/5 done)") and the pin's own text (its pack context, or its needs,
  or the line its kind gets), the goal's line first, never the goal in place of the pin's text.
  A pin already collected or marked done keeps the collected line alone. _(#99 item 5)_
- **MAP-48** What a pin is called once the game itself marks it done comes from its pack, not the
  core: the pin's category may set `doneWord` (`Opened`, `Collected`, `Activated`, `Unlocked`, `Beaten` or `Found`, the last for a place the
  player finds, as a Doom secret sector),
  and the marker's tooltip ("<label> (Collected)"), the card's status pill and the fallback card
  line ("Mark as done once collected") use it; absent, `Opened`, as before. `collectedBy` only says
  the game tracks a pin (a chest, a statue, an emblem), so it changes no word, and "Mark as done"
  is offered as before. A pin the player marked done by hand still reads "Done". _(#144: Sonic
  Adventure's emblems read "Opened")_
- **MAP-103** A tapped pin's card (#406): when the game has marked the pin done, its sentence
  says the pin's category's done word ("Beaten.", MAP-305),
  `Opened` by default, never "collected" for all; `Beaten` is a done word, for a boss. For an
  enemy or a person the pin's own text (its pack context, or what it needs) is the card's line,
  and the stock line ("NPC in …", MAP-354) stays only for a pin with none. That text is the
  pin as the level draws it (SPOILERS-19): a card a nudge opens (its banner, or a tap on its
  highlight) says no context the level holds back. _(#406, seen in Blasphemous)_
- **MAP-47** While the game's difficulty isn't known, an objective's pin that carries its own
  `hiddenWhen` is shown or hidden by that condition (hidden only when it holds), not left off
  because its objective is gated by a difficulty not yet read (MISSIONS-24); a pin with no
  `hiddenWhen` follows its objective as before. _(#99 item 6: a Doom thing absent on the current
  skill states so itself)_
- **MAP-54** While a build's parts land, the PC says `assets:updated` for a game at most once per 500 ms: the first announcement goes out at once (the player's place draws as soon as its part is stored), those that follow within the window become one, sent when the window ends, so none is lost and the last one always goes. A game's window does not hold back another game's. _(#164, from the review of #163: a Freedoom 1 build of 38 parts made a screen reload its map data up to 38 times)_
- **MAP-51** A build starts with the part for the place the player is in (#133: "render the current map as soon as gameslate has finished building that map"). A part names the places it builds in its descriptor's optional `locations` (sdk 0.23.0); the core hands the job the live state's `locationId` (`firstLocation`) and builds the parts that name it first, the rest in the order the plugin listed them, and the demo builds only the places it is asked for (DEMO-51, DEMO-52). A part that names no places is told by its own id (MAP-651); a place no part builds, and a game that isn't being read, keep the listed order. _(Smallest reading: the ticket's other choice, a plugin-given hint, would need the plugin to know the live place, which it can't; the descriptor field is the one an sdk minor adds. A plugin that doesn't fill `locations` in was left in its listed order until MAP-651.)_
- **MAP-52** A place's map is listed as its part lands, not when the whole build ends: the writer writes the locations index (`manifest.json`) and the asset index (`assets-manifest.json`) after each part it stores, merged into what an earlier run left, and the run's end is still the final, complete write (it drops what no current part built). The PC says `assets:updated` for each part that wrote a place, while the job still runs, so the Map draws the player's place while the rest build, and a place whose part isn't stored yet keeps MAP-45's words for that place only. The browser demo does the same: the Worker tells the page each part's files as it stores it (`extractToStore`'s `onStored`) and the page answers them and says `assets:updated`; a build that then fails takes them back (DEMO-21). _(#133, 4: both places; each part's announcement is not coalesced, so a Freedoom 1 build of 38 parts makes a screen reload its map data up to 38 times)_
- **MAP-663** A page that is open draws the maps a command in a terminal builds (`mabel extract-assets`), with no
  reload. The command is a process of its own, so Mabel looks at the live game's built files every 2 seconds and
  says `assets:updated` when another process changed them: as parts land, when the run ends, and when the maps are
  deleted by hand. Maps built while the game was stopped are told when it is started again. While its own build
  of the game runs it doesn't look: that build says so itself. _(#1619, 2027-01-02: a newcomer's page
  still said "none are built yet" after the command had built 72)_
- **MAP-53** While the PC (or the demo page) builds the maps of any game, the cog shows the bar
  (NOTICE-01) and Settings starts with its row (NOTICE-07), from the same job as MAP-45; nothing
  before the run has listed its parts but the bar sliding (NOTICE-04). They go when the build ends
  (NOTICE-09). The Map's own words never carry the count: there is one count on the app's page (the
  demo's loading list's own row is #132's). _(#133, 3; moved to the cog and Settings by #818,
  2026-12-27)_
- **MAP-49** The route line (the dashed red line to where the Map sends the player) has a dark
  casing under its dash, wider than the dash, following the same path on every frame and every
  floor, so it reads on mid-lightness ground (about 1.3:1 bare against a slate ramp's middle
  shades, and 1.1:1 against SM64's floor `#5b6b82`; a non-text mark needs 3:1). _(#138, found on
  mabelguide-dreamcast's Sonic Adventure maps, 2026-12-20)_
- **MAP-50** "How to read Mabel" says that on a map whose ground is shaded by height lighter
  ground is higher than you, beside a light and a dark swatch, and that it is not the pale veil
  of MAP-29. _(#138, 2026-12-20; amended 2026-12-23, #291: "higher", which was higher than the
  map's lowest ground, is higher than you)_
- **MAP-55** A label is filed under the chest's picture and facts (`chest`, or `boss_chest` for a
  boss key chest) only when it names a chest: what is left of it, once a bracketed part and what
  follows a colon are dropped ("Chest: Tonic"), ends in the word "chest". A name that merely holds
  the word ("Treasure Chest Man", "Chest Shop Girl") is a person's or place's and keeps its own
  key (`actorLabelToSlug`). _(#279, found by mabelguide-shipofharkinian's map-token sweep,
  2026-12-23: the Treasure Chest Man and the Chest Shop Girl were drawn as chests)_

Maps shaded by height (#291, the core half; the maintainer, 2026-12-23, from a picture of both
choices: "a map's ground is shaded by its height relative to you, smoothly. Your height is always
the same mid grey, higher ground is lighter, lower ground darker, and the whole map shifts as you
climb or drop"). A drawing's optional `heights` (sdk 0.x, `docs/plugin-architecture.md`) carries
the ground's triangles and the walls; the plugin's half (which game draws it) is its own repo's.

- **MAP-65** Ground at the player's own height is always the same mid grey (`#5a6175`); higher
  ground is lighter (towards `#8a91a3`) and lower ground darker (towards `#383e4e`, which stands at least 1.5 to 1 off the map's page), by
  `log(1 + |d| / (reach / 30)) / log(31)` of the way, which grows without a step with the height
  difference `d` and stops at the drawing's `reach`.
- **MAP-66** Ground more than `reach` above or below the player stays drawn, at the lightest or
  darkest grey; it never goes missing or wraps.
- **MAP-67** Climbing or dropping changes the ground's shading without rebuilding the map or moving
  the view: the ground's geometry is sent to the graphics card once per drawing, and a new height
  or a new size of the map (a zoom, redrawn at most once a frame) sends nothing but a redraw.
- **MAP-68** Where floors overlap (a tunnel under a bridge), the ground nearest the player's height
  is the one drawn: its depth is `|ground height − the player's height|`.
- **MAP-69** A wall whose span of heights is within the near distance (`reach / 15`) of the
  player's height is drawn as a light line, softer than the player's marker; one further above or below is not drawn.
- **MAP-70** What the shading is relative to: the player's height on their floor; with another
  floor picked, that floor's own ground (the median height of its ground inside its `yRange`,
  never the middle of the range, which is no height when an end is open); with the player's
  height unknown (no position, or a height that isn't a number, MAP-11), or a picked floor with
  no ground in its range, the map is the SVG as it is drawn today.
- **MAP-71** Only the layers a drawing marks `ground` or `walls` are replaced by the shaded
  drawing; every other layer (water, edges, cells) is drawn as before: what the drawing lists
  before its first ground or walls layer stays under the ground (water under land), what it lists
  after is over it.
- **MAP-72** A plan without heights, a device without WebGL2, a heights file that doesn't load
  or doesn't pass the app's own check, and a plan whose ground or walls shapes are tagged with
  map cells (MAP-19) where the heights name no cells (MAP-111), draw the SVG as today,
  including its `ground` and `walls` layers. So does a plan whose graphics context is lost
  while it is open.
- **MAP-73** A heights file that is damaged is refused when the map is built, with the reason, and
  none of that asset's files are written: a wrong magic or version, a count over 100,000 triangles
  or 100,000 walls, bytes that don't match the counts (truncated or long), a number that isn't
  finite or is over 1e9 in size, a wall whose bottom is above its top. A `reach` that isn't a
  positive number up to 1e9 is refused with the drawing.
- **MAP-74** A layer marked `ground` or `walls` needs the drawing's `heights` (and is not both,
  and not a cell-areas layer): a mark with nothing to shade by is refused at build, not drawn
  as plain ground.
- **MAP-75** A plugin's heights bytes cross the sandbox as binary data (`emitBinary`), like a
  mesh's, and count against the asset's output quota; `isValidAssetOutput` holds the same check as
  the writer.
- **MAP-76** The writer stores the heights beside the plan (`maps/<id>.heights.bin`) and the SVG
  says what the app needs (`data-heights-reach` on the drawing, `data-ground` or `data-walls` on
  the layers' groups), so an app that doesn't know them draws the SVG as it always did.
- **MAP-77** The app checks a heights file again before it draws it, since the file is the plugin's:
  its magic, version, counts against the limits, exact length, and every number finite; a file
  that fails is not drawn (MAP-72). A file longer than the largest a heights file can be
  (6,000,016 bytes; a version 2 file's own largest, MAP-109) is not read, by its announced length or by what arrives; and the heights of a
  drawing stay while its next revision loads, so a rebuild doesn't flip the map to the SVG.
- **MAP-90** The shading glides to a new height as the player's marker glides to a new place, a
  share of the way each frame, so ten samples a second don't show as jumps; another drawing starts
  at the height at once. _(#291, 2026-12-23: seen in the app on Sonic Adventure's maps)_
- **MAP-91** The shaded ground is drawn at the screen's own sharpness at every zoom: only the part
  of the map the stage shows, with some room round it, is drawn, and a pan within that room draws
  nothing. A wall is the same width on the screen at every zoom. _(#291, 2026-12-23: at 5x the
  whole map in one 2,048-pixel canvas was a blur, and a wall half a CSS pixel wide)_
- **MAP-102** The shaded ground is redrawn when the screen's pixel density changes (the browser
  moved to another screen, or the page zoomed), at the new density, once a frame and sending no
  geometry; until then it would stay as soft or as heavy as the screen it was drawn for. _(#345,
  found by reading the code)_
- **MAP-109** A heights file may name the cell of each triangle and each wall: version 2 (a 20-byte
  header, then the same triangles and walls, then a slot a triangle and a wall, 0 for no cell, then
  the names), checked by the writer and by the app's reader (MAP-73, MAP-77): a slot past the
  names, a name that is no cell id, a cut-off or long block are refused. A file that names no cell
  stays version 1. A core that knows only version 1 refuses a version 2 file and draws the SVG
  (MAP-72), so a plugin may write version 2 before every core can read it. _(#367)_
- **MAP-110** The ground and walls of a cell the layer does not show (masked, or withheld) are not
  drawn at any spoiler level, and stay out of the depth test, so they can't hide the floor under
  them. A triangle or wall with no cell, or a cell the layer names no condition for, is drawn
  (MAP-19). The shader's pixels are covered by string and mask-byte tests, and the live check of a hidden
  room is a runsheet item. _(#367)_
- **MAP-111** A plan whose ground or walls shapes name cells is shaded when the heights name cells
  too; where they don't, it is drawn as the SVG, as before (MAP-72). _(#367)_
- **MAP-112** At "Where to go next" the fog covers a masked cell's ground and walls
  shapes like any other shape of that cell, over the shaded ground. _(#367)_
- **MAP-113** A picked floor's middle height (MAP-70) comes only from the ground of cells shown. _(#367)_
- **MAP-114** Entering a room (a cell shown that was not) sends the card the mask of the cells shown,
  a byte a corner and a wall, and no geometry (MAP-67); a poll that opens none sends nothing. _(#367)_
- _MAP-78 (not built: the maintainer's answer to a question in #291's PR on what marks a floor as
  indoors) Indoors, where the floor buttons stay as now, a floor above the player is drawn only as a
  thin outline, so it never hides the player._
- **MAP-79** The player's marker reads against every grey of the shaded ground, the mid grey
  included: its edge is at least 3 to 1 against each, and brighter than the wall lines. _(looked
  at on Sonic Adventure's maps on a real graphics card, 2026-12-23)_
- **MAP-80** When the PC first gets a game's state (the game has started, or Mabel has just
  found it running), and its plugin builds that game's maps, map building is on for the plugin,
  none of the game's maps are built, every file grant of the plugin is accepted (FILES-09), the
  game and the folder are not blocked, reading is not paused for it (SETTINGS-113) and no job is
  running, the PC starts the build itself (MAP-88 says from which folder), as the cog's "Build
  maps" would (`startJob`, so every refusal of a started build holds). The job exists before the
  worker has started, so the Map says "Getting the game's files ready…" (MAP-45) from the moment
  the game is seen, and the count (MAP-53) follows once the build has listed its parts. A game
  whose maps are built, or whose build record can't be read, is not rebuilt. Like the cog's
  button, a build fetches the downloads its plugin's manifest declares (the registry's hash-pinned
  files), so a launch fetches them with no press of the player's; the files the plugin reads on
  the PC are the ones the player allowed (MAP-82).
  _(#309; Decided here: only "none built" starts by itself, so an older build is never replaced
  without the player; the cog's "Rebuild maps" stays theirs.)_
- **MAP-81** The last way a build of a game's maps ended (done, cancelled or failed), with the
  plugin's asset code that ran it, is kept with the maps (`.last-build.json`), whoever started
  it: the cog's button or the PC. The PC does not start a game by itself when its last run, of
  the asset code installed now, was cancelled or failed, and not again after Mabel is run
  again; only the player's own press of the build button, or a new asset code of the plugin, builds
  again. A build that could not start (a refusal) is tried again the next time the game is seen,
  its reason written to the log once and not for each sample. A refusal other than the player's
  own settings (map building off, files not yet allowed) is written to the log.
  _(#309: "a failed build isn't retried in a loop")_
- **MAP-82** While any file grant of the plugin is not accepted, the PC builds nothing by itself and
  reads no file (FILES-09); the Map, where its maps would be, shows the plugin's file lines
  (FILES-06) with "Allow and build" and "Cancel", to a page that may change plugins (PAIRING-16).
  "Allow and build" records the grants the page showed (FILES-08) and starts the build from the
  folder the PC names for the game (`GET /api/plugins`, MAP-88's rule: one that holds the game's
  files, a partial one only as MAP-662 says) and forgets a "Not now" to FIRSTRUN-10's question once it started; "Cancel" hides the ask until the Map is opened again.
  A page that may not change plugins (PAIRING-17) is offered no such button: the app tells the Map
  whether its page may, and an unpaired page is shown no ask. The ask is shown
  only for a game whose plugin has map building on, and not while a build runs. While "Build the
  maps for <game>?" (FIRSTRUN-10) is being asked of a game being read, the Map keeps this ask quiet; after
  that question's Not now (FIRSTRUN-12) it is as above. _(#309: "when
  they haven't agreed, the Map asks there and then"; 2026-12-23: the earlier text had the ask shown to every page
  and refused by the PC, which PAIRING-17 forbids.)_
- **MAP-83** Turning map building off, blocking the game or its folder, or pausing reading for it
  stops a build from starting by itself, as it stops one from the cog (SETTINGS-73, 76, 113),
  also when it is done while the PC looks up the game's folders: that is checked again after the
  lookup, and by every start of a build, the cog's too. A build already running is stopped by the
  cog's Cancel as before.
- **MAP-84** Who may cause it, decided here for the maintainer to confirm (#309): the PC's own sight
  of the game, never a request. No route starts a build by itself, so no device, paired or not,
  can make the PC build by asking; the player's agreement to the files (FILES-09) and the plugin's
  map-building switch are what allow it, and a paired device's press of "Build maps" is unchanged.
- **MAP-85** A build that was cut short (the PC switched off, or Mabel updated, while it ran)
  is found unfinished: the PC writes that a run has begun before the first part is built, and the
  record of its end replaces that. A game found so, whose maps are not all built, is built again
  by itself the next time it is seen, as one with none built (MAP-80), unless its last run of the
  installed asset code was cancelled or failed (MAP-81).
- **MAP-86** A build the PC starts by itself, or one the player starts while the game is being
  read, uses one builder thread and rests after each part as long as the part took (in rests of at most five seconds, the rest
  owed carried on to the next parts: MAP-322), so that the
  game's frame rate is the last thing it takes; Node gives no priority to one thread. This is
  decided once, when the build starts: a build pressed before the game
  launches keeps every thread while the game is played. A build begun at launch stops resting when
  the game quits (MAP-480). _(#351, narrowed from "any build while the game is being read" on
  2026-12-24. Changed 2026-12-26, #594: "the slow end is the safe one" left a build resting after
  the game had closed, and the maintainer found it too slow.)_ _(Unmeasured: the effect
  on the game's frame rate is not yet measured on the gaming PC; #309 asks for it before the
  build is on by default.)_
- **MAP-87** While a build runs, or the PC is starting one, a second game seen is kept (one game
  only, the first) and started when the job ends; the rest, and the same game seen again, are
  dropped without a look at its folders or a line in the log, however many samples arrive.
- **MAP-88** The PC builds by itself only from a source that builds all of the game's maps (not one
  its plugin marks `partial`, such as a ROM kept "for icons") and that holds the plugin's files
  now; the first such folder that is not blocked is used. A game with none is built from a folder
  MAP-662 allows, or else not built, and the log says so once.
- **MAP-662** When no folder builds all of a game's maps, one its plugin marks `partial` is used if
  it takes only kinds of files that a folder building them all takes too: Freedoom's `.wad`s in the
  player's own folder, beside Steam's. It builds maps, only fewer. The location must name its files,
  and hold some now. One that takes other files (a ROM kept "for icons", a disc's folder of
  pictures) is never used, for the game would then count as built with no map. A folder that builds
  them all is always used first, and while the folder the game runs from waits for the player's yes,
  that is what is asked about (FIRSTRUN-90). It is the folder of the question (FIRSTRUN-10), of the
  Map's own ask (MAP-82) and of a build the PC starts by itself (MAP-80); what other folders built
  stays. The price: a player who later gets the whole game presses Rebuild for the rest.
  _(the lead, 2027-01-02. Why: on a fresh PC with Freedoom in `~/Games/Doom/wads` the Map said
  "none are built yet" with nothing to press, and only Settings could build.)_
- **MAP-89** When "Allow and build" is refused (the PC's reason: a build already running, a folder
  blocked, the page not paired), the Map keeps and shows the reason after the ask has gone, until
  the player allows again or a build runs; it is then gone for good (it does not return when the
  build ends), and is never shown under another game than the one it was said of.
- **MAP-98** While the Map has none to show, it looks at the PC's plugins every second for its
  first ten seconds, so that a build the PC started at once is said ("Getting the game's files
  ready…") and never "press Build maps" for the length of an idle look.
- **MAP-92** A device whose WebGL2 is too slow to follow the player (no graphics card: the
  processor draws) goes back to the plan's own SVG after 12 draws over 50 ms with none faster. It
  stays so while the page is open, floor after floor. One fast draw clears it for that size, since a good card is slow too while a page starts.
  _(#291, 2026-12-23: about 6 frames a second,
  measured in Chromium's software drawing)_
- **MAP-56** A 3D map mesh may be stored as GS3D version 2: each distinct vertex once and its
  triangles as indices into them. Read back, it gives exactly the triangles, in the same order, of
  the version 1 vertex list it was made from; the sdk's `indexMesh` makes one from the other, and
  vertices that differ in one byte stay two. Where version 2 would not be smaller (few vertices are
  shared), `indexMesh` returns the version 1 bytes. _(#273: Freedoom's 68 maps held 1,531,245 vertices,
  854,985 of them distinct, 55.1 MB against 33.8 MB; 2026-12-23)_
- **MAP-57** A GS3D version 1 mesh, one a map was already built with or one a plugin not yet
  updated still makes, is still accepted by the core and drawn by the 3D map as before. _(#273)_
- **MAP-58** A version 2 mesh's indices take 16 bits up to 65,535 distinct vertices and 32 bits
  from 65,536 (index 65,535 is WebGL 2's primitive restart, which would end a triangle early); the 3D map draws both, writing the vertices out where a browser's WebGL can't take
  32-bit indices. _(#273)_
- **MAP-59** A version 2 mesh that is cut short, has a byte too many, counts that don't fit its
  length, an index width other than 2 or 4, indices that aren't whole triangles, a 16-bit width
  for more vertices than it reaches, or an index past its vertices is refused by the core when the
  build writes it, and by the 3D map when it reads it, naming the fault; never drawn in part.
  _(#273)_
- **MAP-60** `indexMesh` takes a version 1 mesh only and throws on bytes that are no mesh, so a
  plugin adopts the index with one call on its vertex list. _(#273)_
- **MAP-61** The 3D map draws a version 2 mesh with indexed draws: the opaque triangles with depth
  writes, then the translucent ones blended over them, from where the opaque indices end. _(#273)_
- **MAP-93** A 3D map mesh may be stored as GS3D version 3: version 2 with a cell block, the cell
  of each triangle. A triangle names a cell or none; the cell ids are the plugin's own strings (the
  core knows no game's ids, only that they are cell ids as MAP-19's are). Read back, it gives the
  same triangles as the version 2 it was made from, each with its cell; the sdk's
  `meshWithCells(mesh, cells)` makes one from a version 1 or 2 mesh and one cell (or none) per
  triangle, opaque triangles first, and throws when the count of cells is not the count of
  triangles. A version 1 or 2 mesh names no cells. _(#329: Zelda's dungeons hide the rooms not
  entered and lost their 3D view)_
- **MAP-94** A version 3 mesh that is cut short, has a byte too many, names a cell that is no cell
  id, or has a triangle whose cell is past the names is refused by the core when the build writes it and by the 3D map when it reads it, naming
  the fault, as MAP-59; never drawn in part. _(#329)_
- **MAP-95** A core from before version 3 refuses a version 3 mesh as a mesh it cannot read, so it
  never draws a room that should be hidden: **a plugin whose mesh uses `meshWithCells` sets
  `minSdk` to the sdk that ships it (0.31.0)**, as for version 2 (MAP-56), and a core older than
  that refuses the plugin at install rather than its build failing. A mesh with no cells (version
  1 or 2) is read as before. _(#329)_
- **MAP-96** The 3D map of a layer that hides cells (MAP-19) draws a version 3 mesh's triangles by
  what the spoiler level draws of their cell, as the vector drawing does: a triangle in a cell not
  explored is not drawn, below "Everything", fogged (level 2) or not (level 1) alike, and at
  "Everything" every triangle is. A triangle with no cell, in a cell the layer names no condition
  for, or in one whose condition isn't read, is drawn: an unread cell is neither hidden nor
  explored (fail-loud.md), and is shown. When a cell becomes explored its triangles are drawn at
  once. _(#329)_
- **MAP-97** A layer that hides cells is drawn by its 3D mesh, tilted, turned or as the 3D view,
  only when the mesh names cells (version 3); a mesh that names none is never drawn for it, as
  before (MAP-19): the vector drawing is, and until the mesh has loaded and said whether it names
  cells, too. _(#329)_
- **MAP-99** A pin can name the map cell it is in (`cell`, the same ids as MAP-19's `exploredWhen`).
  Where its layer hides that cell at "Only what I've found" (not explored), the pin is not drawn,
  nor counted in a group of pins, whatever its kind, unless the player ticked it by hand, routed to it
  or spotlit it (the spotlight on the pin or its objective, or a route that goes through it; a
  nudge-only trail spotlights no pin, so it brings none back); a pin the game ticked goes with its room like any other the level keeps back, and is drawn, ticked, the moment the room is (a routed or spotlit one is the "?" of SPOILERS-60, as an unfound one is); what a list counts as found does not change _(#1197)_; their own notes are drawn by the notes' own
  settings (Show notes, Hide completed), not by their cell. The pin's name goes nowhere
  either: a spot card's link ("Opens: ..."), the chat's map list and chips, and the buttons and
  follow-ups under a reply leave it out, as they leave out any pin the level keeps back
  (SPOILERS-15, 16, 25). At "Where to go next" and
  "Everything" nothing changes, and a pin naming no cell, or a cell the layer names no condition
  for or whose condition isn't read, is drawn (unknown is never "not explored"). A pin gets its
  cell from the pack only: the core does not work it out from its position, as rooms overlap on
  some floors. Pins looked up by id from pack data (the guide's `pinHere`, the collectible
  rows) are out of scope of the cell rule. _(#368: a Forest Temple floor with three rooms entered showed the enemy markers
  and pin groups of the rooms the map hides)_
- **MAP-100** The line (MAP-101) is drawn once for the page, not for each picture or section, and
  only when the PC says other code built the maps ("older"). It is not drawn when the maps are
  current, when none were ever built (the Map's own message for that stands), when the installed
  plugin has no code to rebuild them with, or while the PC has not said (MAP-17 says those in the
  Map). A build the PC starts when none are built (MAP-80) never replaces an older build, so no
  line says one is under way. _(#383)_
- **MAP-101** When the game shown has maps built by older asset code than its installed plugin's
  (MAP-17), Inventory, Ref and the Map's message for a place without a map each say so in one quiet
  line above their content, in the muted note style, about the pictures as well as the maps: "This
  game's maps and pictures were built with an older version." with a link, "Rebuild in the cog
  (⚙)", that opens the game's own page in Settings (`#settings/games/<id>`, SETTINGS-374), where its Build is. The
  Map's own line (MAP-17) stands where there is a map, so it gets no second one. _(#383, the
  maintainer, 2026-12-24: maps built on 20 December by plugin 0.2.8 left Inventory with "no
  graphics/icons", and nothing there said a rebuild would bring them)_
- **MAP-62** A pin category may set `stillAPlace` (sdk contract, a boolean beside `doneWord`): its
  pins, once the game marks them done, are shown as done with the category's word (an opened
  door "Opened") and stay a place to go: the card keeps "Mark route" (and drops "Mark as done",
  as for any done pin) and its own text (its needs or context) instead of "already collected". A pin the player marked done by hand is "Done" and no longer offers
  the route. A category without it is unchanged: a done pin is gone from the route. Such a pin is no
  find even once ticked, so where the level leaves its map cell out (MAP-99) it stays out with it
  until the cell is entered (a pin the player ticked by hand stays; since #1197 every pin the game ticked goes with its room, not doors alone). _(#271: Doom's
  doors, lifts and shortcuts; the name and this reading are the builder's picks, for the maintainer to overrule)_
- **MAP-190** One rule for a pin both the player and the game have ticked: the player's tick wins
  everywhere. Its card and its title on the map say "Done" (not the category's word, "Opened"),
  and the card offers no "Mark route" and still offers "Mark uncollected", as for a pin ticked by
  hand alone (MAP-62). _(#302, left over from #295)_
- **MAP-63** Such a pin stays in the AI's list of the map's pins once the game marks it done, with
  its state said (its category's word, "Opened"), so "which door needs the Blue Keycard?" still
  finds it, and a reply naming it gets its waypoint button; a pin marked done by hand leaves the list as before. _(#271)_
- **MAP-64** "Hide completed markers" keeps drawing such a pin, in the done pin's quieter look;
  the word and the quieter look carry its state. A pin marked done by hand goes with the toggle
  as before. _(#271; the builder's pick)_
- **MAP-180** A pin the game marked done in a `stillAPlace` category (MAP-62) draws the done
  pin's quieter look without the line through its label: a crossed-out label says "gone", and the
  pin is still a place to go. A pin of any other category, or one the player ticked by hand, keeps
  the line. _(#449)_
- **MAP-364** A pin in the category `bosses`, in any pack, is drawn as a boss: the skull glyph
  (whatever glyph the category names) in the enemies' red ring, larger than an ordinary pin's
  token (a glyph token and a picture token both). A pin the level
  holds back as "?" (SPOILERS-12) is not drawn as one: no skull, no red. _(#600, the maintainer:
  "isn't slogra and gaibon a boss?")_
- **MAP-365** A boss's name shows without a tap at the overview zoom, where an ordinary item's
  waits for a closer one, and when the labels can't all fit, a boss's is placed ahead of the other
  pins' (only a spotlit pin's is before it). A boss ticked done has the ordinary done pin's
  quieter look and label (MAP-180's rules), and loses that place. _(#600)_
- **MAP-373** When the labels can't all fit, a pin still to be found chooses its place before one
  the game has ticked done: the order is a spotlit pin, a boss not yet beaten (MAP-365), a pin not
  done, then the done ones; within a group the order is unchanged. Which pins and labels are
  drawn doesn't change: only who keeps a name where two collide. _(#568)_
- **MAP-366** While a live boss on the Map has the pin's name (every word of its name is among
  the pin's words, whole words only: "Slogra" and "Gaibon" on the pin "Slogra and Gaibon", not
  "Death" on "Deathstroke"), or, with another name, stands within 30 map units of it, the pin
  steps back: its token is faint and its name isn't drawn, at every zoom, for the live boss's
  own name is drawn at every zoom (MAP-374), so the name shows once, on the live boss. If none
  of the fight's live bosses got a place for its name (the labels compete, and a live boss's is
  placed with the boss pins', ahead of the ordinary ones), the pin keeps its own, where there is
  room for it (MAP-468). It all comes back when the boss is gone. _(#600; #568 item 7)_
- **MAP-374** A live enemy the game marks as a boss, whose name isn't given as "?", is drawn at
  the boss pin's size (MAP-364) and keeps its name at the opening zoom, where an ordinary live
  enemy's name waits for the detail zoom. Nothing else about it changes, and an ordinary enemy is
  as before. Its name is placed ahead of the ordinary pins' names, as a boss pin's is (MAP-365). Its health bar is drawn once, in its name, never again under it at the opening zoom. A boss whose name is "?" is drawn as any "?" enemy (MAP-302: nothing in the markup
  may say it is a boss). _(#568 item 7: "Queen Gohma is the same small circle as a Skulltula")_
- **MAP-192** The card of a pin the game has ticked done says it is done and then its `context`
  (what it held), as the level gives it (SPOILERS-19): once a pin is found its context may be
  shown, so a card that only said "opened" left out what the player found. _(#520)_
- **MAP-305** The card of a pin the game has ticked done says only the tick, in the pin's
  category's `doneWord` ("Opened.", "Collected.", "Activated.", "Unlocked."), the heading above
  it naming the pin, and then what the pin held (MAP-192): "Opened. Holds Tonic." A `stillAPlace`
  pin (MAP-62) says "Opened. Mark route to go back to it." The word is the game's name for the
  tick, never a verb of the pin: a potion is not "opened", the game's progress says so. _(#565, item 7: "Attack potion is already opened")_
- **MAP-104** A cancel of a gentle build (MAP-86) ends its rest within a tenth of a second, however
  long the last part took, and the last part is not followed by a rest at all: nothing follows it.
  _(#351)_
- **MAP-105** A cancelled or failed end of a build that could not be written down (a maps folder
  that is read-only) is kept in memory until Mabel next runs, so the PC does not start that
  game again each time it is seen (MAP-81); the log says once that it could not be kept. _(#351)_
- **MAP-106** A build the PC would start by itself because its last run began and never ended
  (MAP-85) is not started while the process that began it is still alive and is not the PC's own
  (modulo a reused pid: the PC checks the number, not the program, so a run that died and left a
  number another program now holds holds the build back until that program ends, and the log
  says so). `extract-assets` run in a terminal is a run in progress, not one cut short, and two
  builds would write one folder. A record without that process (from before it was kept) reads as
  cut short, as before. When the system will not say whether that process is there (any answer
  but "no such process" or "not allowed"), nothing is started, and the log says so once for that
  game and that message, however often the game's state arrives; a try that ends without the
  failure lets the next one be logged. A begun record from before this boot (`os.uptime()`, with
  10 seconds' slack for a suspend) is a run cut short whatever its pid answers: the number may be
  another program's now, and the PC does not ask. _(#351, #418)_
- **MAP-107** A pin group's badge counts only the pins the Map draws: where the level leaves a
  cell out (MAP-99), the pins of that cell are not in the group's count. So take six pins within
  one grouping radius, none of them a priority pin (spotlit, entry, exit, objective, secret or
  one with a key glyph), three in a cell not explored: at "Only what I've found" the group says
  3 (the remaining three are at the minimum group size, 3), and at "Everything" it says 6. A
  pin drawn as a "?" (masked) is still drawn, so it stays in the count.
  _(#382, a gap in #379's tests; #424, the blind pass's wording)_
- **MAP-108** A pin that needs an objective (`requiresObjective`) which is active on the game's
  difficulty is drawn with that objective's own label, the one Missions and the pin's card show.
  Its title is the whole label: for one pin, "2. Locate secret hangar" on a difficulty where the
  objective is second and "3. Locate secret hangar" where it is third. Its tag is the label too,
  but for the number the pin's square carries (MAP-512): "Locate secret hangar" beside a 2 or a 3
  _(the tag changed on 2026-12-27)_. A pin whose objective isn't
  active keeps its own label, so nothing only a harder difficulty has shows. _(#388, the
  maintainer, 2026-12-24)_
- **MAP-115** A pack's live enemy may carry its hit points as the game holds them: what is left
  and, where the pack knows it, the full amount; and a flag saying it is a boss. A pack that
  gives neither reads as before, and a change in what is left reaches the phone though the enemy
  stood still. The Map draws the bar under the enemy's name (MAP-301). _(#458, the maintainer, 2026-12-24: "no enemy health bars")_
- **MAP-191** A live enemy or NPC that stands still still reaches the phone when its map cell, its
  name or which way it faces changes, or when it gains or loses one: a pack that sends a `cell`
  without a `roomId` has the Map show or hide it by the new cell (MAP-150), and a renamed one is
  drawn under its new name. _(#517)_
- **MAP-116** A pack may name, by its own ids, the counters of its level progress: what is
  left to the next level (0 at the cap), and optionally the size of the current level's step and
  the level now. With a step, the Map draws a slim bar filled by (step - left) / step and the
  amount left ("320 to level 14"); without a step, the amount left as text only; with 0 left and the step still
  reported, the next level is ready (a full bar and "Ready for level 14"); with 0 left and no step, the cap (text only). A
  counter it names that the pack doesn't declare is a problem the pack check reports. A pack
  that names none reads as before. The Map draws it (MAP-123). _(#458, the maintainer, 2026-12-24: "no exp bar, cannot see when I will level up
  next")_
- **MAP-117** A build takes its pictures' format (PNG or WebP) from the plugin's code as it is
  now, never from the folder an earlier build left: a game last built with PNG pictures, whose
  plugin now makes WebP, builds every part again as WebP and ends `done`, where it ended `failed`
  on every picture ("a webp image, but this game's images are png"). The index then says WebP and
  lists no PNG. One run still never mixes formats: a part that makes a second format fails with
  that reason. _(#461, the maintainer, 2026-12-24)_
- **MAP-118** A part kept as up to date whose pictures are in the other format than this run
  builds in is built again with the rest, instead of failing the parts that follow or leaving
  the index pointing at files that are not there: a plugin that changed format for some parts
  (the others' stamps still match) ends with every picture in the new format. _(#461)_
- **MAP-119** A build that ended failed is said so where the player looks, and logged. The game's
  page in Settings (its Maps block, SETTINGS-597) names that the last build failed, why in one line (the first part's reason,
  and how many others), and that the maps shown are the earlier ones only where that holds (an
  earlier build left maps and this one built none: not on a first build, nor after a build some of
  whose parts built); Needs you lists it (NOTICE-09). The daemon logs the same facts under
  `mabel:assets`. _(#461)_
- **MAP-150** A live enemy or NPC may name the map cell it is in (`cell`, the same ids as MAP-19's
  `exploredWhen` and MAP-99's pin `cell`; sdk 0.34.0). An actor that names none reads as before. A
  value that isn't a cell id is refused where the state is read. _(#484)_
- **MAP-151** At "Only what I've found", a live enemy or NPC whose cell a layer hides until
  explored (MAP-19) is not drawn on the Map while that cell is not explored, so its marker doesn't
  show where the room is. At the other two levels nothing changes. An actor whose cell no layer
  names (a layer may draw a room with no condition, as MAP-99 draws a pin there), or no cell, or
  whose cell's state isn't read, is drawn (unknown is never "not explored"). An enemy
  the player has hurt (its health left is below its full amount) is one they have met and is drawn
  wherever it is; one whose full amount isn't known is never hurt, so it stays hidden until its
  room is explored. A hidden actor covers no static pin of its room either. _(#484)_
- **MAP-152** An actor MAP-151 keeps off the Map is named nowhere else either: not in what the
  chat is told (its enemy list and the NPCs among its pins), and not as a button a reply offers.
  (Live actors have no spot card or chip of their own.) _(#484)_
- **MAP-153** _(the boss bar is gone, MAP-300; the rest holds)_ The boss bar (MAP-121) follows MAP-151: a boss (`boss`) in a cell MAP-151 keeps off
  the Map gets no named bar, as it gets no marker, and the level bar (MAP-123) stays where it is
  out of a fight. A debug line (`mabel:map`), once per cell, says that an actor's cell is named
  by no layer that hides cells (the actor is drawn), since the pack check can't see a live value.
  _(#484)_
- **MAP-230** A boss (`boss`) may be sent without a position (sdk 0.36.0): many bosses float or
  stand fixed, so the game's own code holds none. `x`, `y` and `z` come together or not at all,
  and only a boss may have none: any other enemy, and every NPC, still needs all three, and a
  state that breaks this is refused where it is read. A game started through Mabel's launch wrapper follows the same rule. A boss that gains or loses its position
  counts as a change. _(#501)_
- _MAP-231 (replaced by MAP-300: no named bar for any boss, no longer built)_ A boss with no position that is in its fight (MAP-121) gets its named bar as any
  boss does, with the name the pack gives (MAP-122); it follows MAP-151 and MAP-153 by its `cell`
  as any boss does, so a boss in a cell the level hides has no bar and is not named. _(#501)_
- **MAP-232** An enemy with no position has no marker, no bar (MAP-301) under one, is on no
  floor, and covers no room (so a static pin of its room is not hidden by it). The chat is
  still told its name as any live enemy's (MAP-152 aside), and no position. _(#501)_
- _MAP-120 (replaced by MAP-301: the bar is drawn at full health too, no longer built)_ A live enemy that has been hurt, one whose full amount the pack gives and whose
  amount left is below it, has a thin bar under its pin, filled by left / full (never past
  either end). An enemy at full health, or with no full amount, or no health at all, has none.
  _(#458, the maintainer, 2026-12-24: "no enemy health bars")_
- _MAP-121 (replaced by MAP-300: no bar along the top, no longer built)_ While a live boss has its health (the pack's `boss`), the Map shows a bar along
  its top with the boss's name, its amount left and the full amount where known, large enough to
  read at arm's length on a phone and a tablet (the name at least 16 px, the bar at least 12 px
  high), a boss on one row (name, bar, amount), the amounts with a thousands separator
  ("8,450 / 12,000"). With no full amount the amount left is text with no fill. A boss with no health, or an
  enemy that is not a boss, has none. _(#458)_
- _MAP-122 (replaced by MAP-300, no longer built)_ The boss bar names the boss as the pack labels it (the pin's label), at every
  spoiler setting; the pack decides when a live boss may be named. _(#458, the maintainer,
  2026-12-24)_
- **MAP-123** Where the pack names its level progress (MAP-116), the Map shows a slim bar (MAP-131),
  after the area name (MAP-130): with a step counter read, filled by (step - left) / step (never past either end)
  and, beside it, "320 to level 14" (the level counter plus one; "320 to the next level" with no
  level counter); without a step, only that text; with nothing left to go (0) and the step counter
  still reported, the next level is ready: a full bar and "Ready for level 14" ("Ready for the next level" with no level
  counter); with 0 left and no step (not named, or not reported), the cap: "Top level" (with the level counter:
  "Level 14, top level") and no bar. A counter the state doesn't
  report, or a pack naming none, shows nothing. The amount left is shown as read, never clamped.
  The Map draws it only once the player has turned "Level bar" on (MAP-195, MAP-360). _(#458)_
- **MAP-124** A pin's `cell` (MAP-99) that is not a key of its own layer's `exploredWhen` is a
  problem the plugin check reports (`mabel-plugin validate`), one line per game naming how many
  pins and the first: a mistyped cell would otherwise be drawn, as a cell the layer names no
  condition for is (unknown is never "not explored"), and the pin the author meant to hide
  would show. A layer with no `exploredWhen` at all is the same problem for each pin that names a
  cell. A pin naming no cell is never one. The loader still accepts it. _(#382, a gap in #379)_
- **MAP-194** Map Options has a "Health bars" switch, under "Map view" (MAP-33), on until turned
  off and saved on the device like the others. Off, the small bar under an enemy's name (MAP-120, MAP-301)
  the boss bars along the top (MAP-121, gone with MAP-300) and the bar in a tapped enemy's card (MAP-303) are not drawn; nothing else changes: the enemies stay
  on the Map (MAP-33's "Enemies" turns them) and the chat's facts are as before. The row is
  offered only while a live enemy carries `health`. _(#522, the maintainer, 2026-12-25: "the
  health bars I assume is a toggle under the map settings?")_
- **MAP-195** Map Options has a "Level bar" switch, beside "Health bars", **off until turned on**
  and saved on the device. Off, the Map's level bar (MAP-123) is not drawn (the Items vitals strip,
  ITEMS-55, is as before). The row is offered only where the pack names `levelProgress`
  (MAP-116). _(#522; the default changed by #601, MAP-360)_
- **MAP-360** A device that never turned the "Level bar" on draws no level bar on the Map, whatever
  the pack and the game report; Items' own (ITEMS-55) is unchanged. _(#601, the maintainer,
  2026-12-25: "why is it show exp on the map page '160 to level 5'? never asked for this?")_
- **MAP-361** A saved "Level bar" counts as on only when the player set it: a tap on the row
  records the choice (`levelBarChosen`) beside the value, and the saved value is read as on only
  with that record. Map Options saves every option together, so a saved `showLevelBar: true`
  without it may be the old default saved by a tap on another row: it reads as off, as does a
  record of a choice that isn't `true`. A tap on another row keeps the record. _(#601)_
- **MAP-130** The Map's bars (the level bar, MAP-123; a boss's, MAP-121, is gone with MAP-300) sit in the top bar's own column, under the area
  name and the floor and tool buttons, never over them: the area name first, then each boss on a
  row of its own with a small gap between two, then the level bar. No bar lies over the area name
  or another bar, and what a bar says is not cut off, on a phone (390 px) and a tablet (1180 x
  820). _(#458, review: the area name lay over "Doppleganger10" and the start of the level bar)_
- **MAP-131** The bars take little of the Map: a boss's row is the height of its 16 px text, and the
  level bar is a slim line no wider than 420 px on a tablet. _(#458, review: one boss and the level
  bar covered about 220 of 1640 px on an iPad)_
- **MAP-210** The place name's plate in the map's corner shows whole lines only: a name too long
  for two lines ends the second in an ellipsis, with nothing of a third line showing under it, at
  phone size in both browser engines. _(#492, seen 2026-12-25: "Dragon Roost Cavern Gohma Boss
  Room" at 390 x 844 showed the top of a third line; `tools/ui-check-place-plate.mjs`)_ The full
  name of a clamped place stays unreachable here: reading it needs a tap-to-expand design call
  (not built).
- **MAP-211** The Map has three modes, named Render, Outline and Hybrid in every game, replacing
  the two of MAP-28 ("Drawn" is gone from the app): Render is the game's own picture alone,
  Outline the plan of its rooms with its height shading, Hybrid the Render with the Outline's
  lines over it (MAP-213). The bottom button shows the mode now and a tap steps to the next of
  the modes the level has, in that order, round again; Map Options names all three. A level with
  one kind only (no picture) shows no switch. _(the maintainer, 2026-12-25, #529: "Render/Outline/Hybrid,
  where hybrid draws the outlines over the maps")_
- **MAP-212** The Map opens on Render. The player's pick is remembered on the device, and a
  pick saved before MAP-211 carries over: "Drawn" (a saved yes, or a saved name `drawn`, or
  nothing) is Render, a saved Outline stays Outline. _(#529)_
- **MAP-213** Hybrid draws the Render with the Outline's lines over it: the plan's walls, doors,
  steps and drops, as the app draws them from the plan it already has (never painted into a
  picture, so a pack needs no change and no rebuild), as lines only: no fills and no height
  shading. A line is the same width on screen at any zoom, light over a thin dark edge so it reads
  on bright and on dark ground. _(#529: "hybrid draws the outlines over the maps")_
- **MAP-214** Hybrid's lines follow the Outline's fog and hidden-room rules (MAP-19): a line of a
  cell the Outline keeps back, as fog or not at all, is not drawn in Hybrid either, at every
  spoiler level. _(#529)_
- **MAP-215** A flat textured mesh (a game whose picture is its mesh, as Doom's) counts as a
  picture: Hybrid draws the lines over it. Tilted or turned, where the lines cannot follow the
  floor, they are left out and the picture stands alone. _(#529)_
- **MAP-216** A flat textured mesh (a game whose picture is its mesh, as Doom's) is drawn lighter
  than the game's own dark lighting: every colour is lifted by one curve that brightens shadows
  most and leaves black and white as they are, and a texel stays a hard, sharp square when zoomed
  in close, where it was blurred. The same in Render and Hybrid, tilted or flat, and never in
  Outline. Only a mesh that is the floor's whole picture, with no rendered picture of its own: a
  pack that paints its own pictures lifts them itself, and its mesh is left as it is. A flat sheet
  (MAP-598) is shown in the game's own colours, no lift: "just render as the game has" (the
  maintainer, 2026-12-30). _(#529: "lift the brightness
  in Render and Hybrid alike and keep the texture sharp close up (it is dark and blurred today)")_
- **MAP-217** Hybrid is never the Outline's fills or height shading: where the Map has no picture
  to put the lines over (a level that hides cells, while its plan or its picture's cells are not
  ready, or whose mesh names no cells), Hybrid draws the plan's lines alone, as it draws them over
  a picture, so what the button says is what is drawn. _(#529, review)_
- **MAP-218** A level with a picture and no outline data (no plan to draw) has Render alone: no
  Outline or Hybrid, no switch on the bottom button and no mode rows in Map Options, and a saved
  Outline or Hybrid shows Render there. The modes are kept while the plan loads (MAP-243). _(#529, the lead)_
- **MAP-219** Over a picture, in Render and Hybrid, the dots, the player's arrow, pins and the
  small health bars have a thin dark halo, in the colour of Hybrid's line edge, so they read on
  bright or busy pictures; the Outline has none. _(#529, trying it on Vagrant Story: a foe's red
  ring and dark dot stand out less on a picture than on the outline)_
- **MAP-240** A line, for Hybrid, is a stroke that is not a floor tile's edge (a `ground` layer,
  which the Outline's height shading replaces, MAP-71) and not in an ink meant for fills (a
  background grid drawn in the fill ink): neither is drawn in Hybrid. A `walls` stroke is a line. A plan with no line beyond
  its one outer frame (one closed four-sided box whose corners are the corners of the bounds of everything the plan draws: a path with more corners or a second subpath is never one, however far it spans) offers Render and Outline only, no Hybrid; a saved Hybrid then shows Render.
  _(#529, the lead, trying Doom, Chrono Trigger, Legend of Mana, Castlevania and Blasphemous)_
- **MAP-241** Hybrid shows the Outline's lines at the strength the Outline shows them: a stroke with
  keeps its own opacity and its width relative to the plan's usual (only the ink is lightened,
  over its dark edge); `ground` strokes are never drawn; `walls` strokes are drawn like any other,
  at their own strength, so a wall a plan draws twice (faint with no role, bright under `walls`)
  shows its bright copy at full strength and its faint copy faint. A plan whose only strokes are
  ground or in a fill ink offers no Hybrid (MAP-240). _(#529, the lead, trying a stacked
  game: an upper floor's faint lines came out as bright as the player's own)_

### Enemy health on the label, not pinned (#553)

- **MAP-300** The Map draws no bar along its top for an enemy or a boss: a boss in its fight has
  no named row (MAP-121, MAP-122, MAP-231 draw none), whatever its health. The player's own level
  bar (MAP-123) stays where it is. _(#553, the maintainer, 2026-12-25: "I dont know if i want the
  health bars pinned")_
- **MAP-301** A live enemy whose health left and full amount are both known (the full amount above
  0) has a small bar right under its name, in the same label, whenever it is on the Map, not only
  after a hit: a full bar for an enemy at full health, filled by left / full (never past either
  end). With no full amount, no health, or an NPC, none. Where the Map hides the name for room
  (MAP-31's label pass, or the overview zoom), the bar is drawn under the pin instead. The bar says
  no name: it is hidden from assistive technology, and an enemy the level holds back (MAP-151) or
  whose name the pack gives as "?" shows the bar under that "?", leaking nothing. _(#553)_
- **MAP-302** The bar is at least 6 px high, 28 px or more wide, with a dark edge, and the bar under
  a pin (where the name is hidden) is drawn over the other pins, the pin groups' numbers and the
  player's arrow, as an element of its own after the pin: the pin itself stays at its old level,
  under the arrow, so a hurt enemy beside the player never hides the arrow. A boss's bar is over
  the rest by the order they are drawn in: no class or value in the markup names a boss, since a
  "?" would show it. The empty part is dark, never bright; the filled part is bright while the enemy
  is hurt and quieter, still visible (3:1 against the empty part), at a full bar; a light line
  outside the dark edge sets the bar off any ground. _(#553; settles #491)_
- **MAP-303** Tapping a live enemy that has health and a full amount, the card shows its bar with
  the numbers ("10 / 18"), kept as the game reports them while the card is open: each new state
  moves it (the host's samples come about every 200 ms). The card follows the enemy by its id and
  its name: once the enemy has left the state, or the id comes back under another name (a game
  reuses its slots), the card keeps its last reading and follows nothing more. A reading of 0
  empties the bar and says "Defeated"; an enemy gone with no reading of 0 says "Defeated or out of
  sight", for the core cannot tell a kill from leaving the room (a game may drop an enemy at 0
  without ever reporting it). The card stays open. It follows the enemies the Map draws (MAP-151):
  one the level holds back has no bar there. A name held back as "?" has its bar and no numbers or
  amounts, in sight or to assistive technology. Off with "Health bars" (MAP-194). _(#553)_
- **MAP-306** Live enemies are drawn in three tiers, later over earlier: those whose bar is full or
  that have none, then those that are hurt (health left under the full amount), then bosses, by the
  order they are drawn in and never by a class (MAP-302). A hurt enemy is never hidden by an
  unhurt one beside it. _(#491)_
- **MAP-304** With "Health bars" off (MAP-194) none of it is drawn: no bar under a name or pin
  (MAP-301), none in the card (MAP-303); the enemies stay. _(#553)_
- **MAP-344** With "Health bars" on, in a game whose live enemies carry health (some enemy of
  this game has had `health` in the state this session: once seen it stays true for the game, so a
  room with no live enemy still says it), the card of an enemy's pin that is not live (no live enemy has its id
  and name) says "Its health shows once you're near it" where the bar goes. _(#599, the
  maintainer, 2026-12-25: "no enemy health bar on tap still")_
- **MAP-376** What MAP-344 learns, it learns from every state the app receives, whether or not the
  Map is shown or a card is open, and keeps for the game for the session: health seen with no card open, then a card
  opened in a room with no enemies, says the line. Learning is never a write during a render.
  _(#620)_
- **MAP-345** The line is not said with "Health bars" off, in a game whose live enemies carry no
  health, for a pin that is no enemy, for an enemy the level holds back (MAP-303), for a pin that is
  done (the game's tick or the player's own) and not live, which will never have a bar, or for a
  live enemy whose health the game doesn't give, or one with the pin's id under another name
  (those cards say nothing, as before). What one game gave is not said of another. _(#599)_
- **MAP-346** When the enemy of an open card that was not live becomes live (the same id and
  name), the bar and amounts take the line's place (MAP-303). An enemy that was live and left
  keeps its last reading and says "Defeated or out of sight", not the line. _(#599)_

### Secret cells (#412)

- **MAP-170** A map layer's `secretWhen` (a condition per cell id; an sdk change) marks a cell secret: until its condition holds it is drawn as nothing at every spoiler level but Everything, on the flat map, the shaded map and the 3D mesh: no fog (not even at level 2), no outline. A condition that is not read is not "open": the cell stays out. At Everything it is drawn. A cell not named in `secretWhen` is unaffected; one named in both `secretWhen` and `exploredWhen` stays out while shut and follows `exploredWhen` once open. _(#412)_
- **MAP-171** A layer with `secretWhen` hides cells (`layerHidesCells`) below Everything. Its picture shows only inside the cells drawn (MAP-27), so a shut secret cell is a hole in it, the secret's own shape, at every level but Everything; a layer has one picture, so it cannot change when the cell opens. _(#412, part of it: a second picture of the opened state is still to do)_
- **MAP-172** A pin whose `cell` is a secret cell that is still shut is not drawn, named or counted, as for any cell the level leaves out (MAP-99). _(#412)_
- **MAP-173** The registry refuses a `secretWhen` key that is not a valid cell id (MAP-19), as it does for `exploredWhen`. _(#412)_
- **MAP-220** A live enemy or NPC in a shut secret cell is left out as MAP-151 leaves out one in an unexplored cell: at "Only what I've found" and "What's left", off the Map, the boss bar and what the chat is told. A layer names a cell when `exploredWhen` or `secretWhen` does. Once the cell is open, or at Everything, it is drawn; a hurt enemy is drawn wherever it is. _(#412)_

### Cells drawn only while a flag holds (#1064)

A game's own marks on a map (a cross on a blocked street, a scribble on a locked door, an arrow on
one opened) are its state, not a spoiler: a mark is drawn when its flag is on, at every level.

- **MAP-579** A map layer's `drawnWhen` (a condition per cell id; an sdk change) is optional, and takes the cell ids `exploredWhen` takes: the registry refuses a key a drawing could not carry (MAP-19). _(#1064)_
- **MAP-580** A cell a layer's `drawnWhen` names is drawn only while its condition is met, at every spoiler level, Everything too: two cells that replace each other (a door scribbled shut, the same door open) are never drawn together. A condition that is not read draws nothing: unknown is not "met". A cell it doesn't name, or whose condition is met, goes on as it would without `drawnWhen` (`exploredWhen` and `secretWhen` still apply to it). _(#1064)_
- **MAP-581** A layer with `drawnWhen` hides cells (`layerHidesCells`) at every level, Everything too, so its picture is the one that draws only inside the cells drawn (MAP-27); the web's base map and the Map's piece for a row (MISSIONS-61) take it so. `layerHoldsCellsBack` says only what spoilers hold back (`exploredWhen`, `secretWhen`, below Everything): a link that names no cell (MAP-350) is held back by that, never by `drawnWhen` alone. _(#1064)_

### A note when an update changes the floors (#544)

- **MAP-250** A note whose floor id is no longer on the map is placed by its saved `world` position, on the floor `selectMapLayer` gives that spot (heading 0, no previous floor): the rule that puts the player on a floor, from the floors' own bounds, so it needs no walk graphs and holds in every game. A note whose floor still exists stays on it, whatever its height. _(#544)_
- **MAP-251** A note whose floor is gone and that no floor's height range holds goes where `selectMapLayer` falls back to, the floor of the lowest `priority`, not nowhere. _(#544)_
- **MAP-252** The Map's pins, going to a note, wayfinding to it (the floor its route names) and the floor the AI's prompt names for it are one function (`noteLayer`), so they agree. _(#544)_
- **MAP-253** Placing a note never rewrites it: the saved list keeps its old `layerId`, so the player can go back to an older plugin. _(#544)_
- **MAP-254** While a note is edited, its preview dot is on the floor the note is placed on (MAP-250), not on no floor; saving it keeps the floor id it has. _(#544)_
- **MAP-242** A line in Hybrid is no heavier than the Outline draws a wall (about 1.5 px on
  screen, whatever width the plan gives it: a 3-wide backing line is no bolder), and it keeps the
  plan's `stroke-opacity` (the Map reads it, in the Outline too: 0.6 in some plans, 0.35 for steps),
  its dark edge faint with it: so another floor's faint lines (drawn at a low stroke-opacity) are as faint in Hybrid as in the Outline. _(#529, the lead: the backing line came out the boldest white line,
  and small holes filled white)_
- **MAP-243** While a level's plan is still loading, the Map keeps the player's mode (Outline or
  Hybrid) and the mode button: the picture does not show in its place and the button does not go.
  Only once the plan is known to be missing (its fetch finished and found none) does the level fall
  back to Render alone (MAP-218). _(#529, the lead: seen at each new room with the plan slowed)_
- **MAP-244** Hybrid shows a `walls` stroke only where the Outline would draw that wall at the
  player's height: where the Outline draws the level's walls from its heights (MAP-69, MAP-71),
  Hybrid draws those walls instead of the plan's `walls` strokes, the near ones (within the near
  distance of the height the shading is relative to, MAP-70) as the same light line over a dark edge
  as its other lines (MAP-213), none beyond, and the set moves with the player's height as the
  Outline's does (MAP-90), with the rooms the spoiler level hides left out (MAP-19, MAP-214). Strokes
  with no role are drawn as before. No ground is drawn. _(#560, the lead: Vagrant Story's plans
  gained lines neither the picture nor the Outline shows, Demon's Souls' Boletarian Palace every wall
  of the level)_
- **MAP-245** Where the Outline draws the SVG (a plan without heights, a device without WebGL2 or
  too slow at it, a heights file that does not load, MAP-72), Hybrid draws the plan's `walls`
  strokes as they are (MAP-241): whatever the Outline shows there. _(#560)_
- **MAP-246** The frame round a plan (MAP-240) is judged against the bounds of its strokes: a fill
  that reaches past it does not make it a wall, so a plan of fills and a frame offers no Hybrid
  however far a dark fill spreads. A box that a stroke lies outside is still a wall. _(#560: 94 Legend
  of Mana scenes offered a Hybrid that added only a box)_
- **MAP-255** The Map's corner buttons (Tilt, the mode, Follow) have a solid backing when active,
  the floor buttons' own (`--active-bg` with `--active-ink`), so their text reads over bright ground
  such as a picture zoomed in. _(#529, the lead: pale text on a see-through button)_
- **MAP-310** A Map opened on a place the player isn't in (ITEMS-76) has that place as a tab,
  selected (`role="tab"`, `aria-selected`), named for the place, in the row of the floor buttons,
  after the tabs of the player's own place: its floors (Local map, Whole map), or with a single
  floor, one tab named for the player's place. The place's own floors are not offered: it opens on
  the floor that holds the pin. The tab's name is the place's name once: the name plate under the
  tabs is not drawn, but its room is kept. The top bar keeps its height when the place's tab is
  added (nothing under it moves): the tabs are a floor button's height, each a 44 px touch target. As with floors (MAP-16), where the tabs, the
  place's among them, don't fit one line the whole set is one dropdown, showing the place and
  listing every name in full: never a wrapped row. There is no Back button. It draws no player
  marker, no walked trail and no route or waypoint. Showing another place replaces the tab,
  never two. "Show on map" opens it whole (the first of the five levels, MAP-43) with the pin lit, so its
  ways out are on the screen; in the player's own place it goes close to the pin. _(#565 item 4, the
  maintainer's answer to the pictures of 8f187744; whole: #1586. In a real browser:
  `tools/ui-check-way-back.mjs`)_
- **MAP-489** The tabs of MAP-310 are measured as they are drawn, each at least 44 px wide, so a
  set a few pixels too wide for the room is the dropdown, never a last tab cut ("Zora Ca") against
  the buttons beside it: at 390 px, with the tabs "1F", "1F", "B1" and the place, whatever the
  place's name, the row is either one line whose tab text is whole and stops short of the buttons,
  or the dropdown. _(#781)_
- **MAP-311** Picking a tab of the player's own place ends the visit: the tab goes, the Map is the
  player's own place on the floor picked, and Follow as it was before "Show on map" (on if it was
  on, off if it was off). Tapping Follow (the control) ends it too, and turns Follow on, as a tap
  does at any other time. So does the player walking into the place shown (it is theirs now; it
  does not come back when they leave it again), and leaving the Map for another panel (Follow as it was):
  coming back opens on the player's own place as usual, Local map. A new game clears it.
  _(#565 item 4)_
- **MAP-312** A way to another floor is marked on the Map without a route. Wherever the shown
  floor's walk data has a link to another floor (a door, stairs, a lift or a drop), a small tag sits
  at its place: an arrow (↑ up, ↓ down, ⤓ for a drop, none when the two floors are level) and "To
  <floor>", the floor named as its button does (MAP-15: "To 1F"). Up or down is read from the floors' height ranges
  (MAP-351), never from the order the pack lists them in. A way the player's state doesn't open (its `requires` isn't met, or isn't known)
  is drawn locked, with a lock after the text and no words about it (MAP-352). A place whose walk data isn't loaded, or whose floors
  have no such link, shows none. Nothing about it is written in a plugin. _(#596, the maintainer,
  2026-12-25: "nothing on the map says go through this door to get to 2F")_
- **MAP-313** A drop is marked on the floor the player falls from only: the floor they land on
  doesn't offer it as a way up. Ways to the same floor, in the same direction, that need the same
  thing and whose tags would overlap on the screen at the zoom now (a tag is `TAG_BOX`, 64 by 26
  px; touching edges don't overlap), one chaining to the next, are ONE tag, at their middle, so a
  row of holes doesn't pile up: zoomed in they part, zoomed out they join. A way the route's own
  tag (MAP-13) already marks, to the same floor under its tag, gets no second tag. _(#596; review:
  a distance in metres joined none of a row of holes 13 to 18 m apart)_
- **MAP-314** The tags follow the spoiler level as the floor buttons do (SPOILERS-36): no tag leads
  to a floor the level withholds from the list (the floors shown and the player's own are never
  withheld). _(#596)_
- **MAP-317** On a place the player visits from another (MAP-310), whose floors have no buttons, a
  MAP-312 tag does not name a floor: it says "To Upper floor" or "To Lower floor" (up or down by the
  floors' heights, MAP-351; a drop, lower; a way between level floors, "To Other floor"). Where the
  tags on the shown floor lead to several floors the same way, they are told apart by height, the
  nearest first: "Upper floor", "2nd upper floor", "3rd upper floor", likewise lower and other;
  a floor with no height given counts as nearest. Read out, a tag says the way once ("Up to the
  upper floor", "Drop to the lower floor", "To the other floor"), and each tag to a different floor
  has its own words. A route's own tags (MAP-13) name no floor there either ("From Upper floor").
  The player's own place may have a floor of the floor's own name, which would read as a button that
  is not there. Tapping the tag shows that floor of the same place, as at any other time. The words
  carry no floor name, so nothing is leaked of a floor the level withholds. The player's own place
  names its floors as MAP-312 says. _(#788)_
- **MAP-350** A link that names no map cell (older plugins; MAP-340) could hang its tag in the empty
  space of a room not drawn, which gives the room away. So at "Only what I've found", where the shown
  floor holds rooms back (MAP-19 `exploredWhen` or `secretWhen`), no MAP-312 tag of a link naming no
  cell is drawn; at the other levels, and where no room is held back, the tags are as MAP-312 says. A
  route's own tags (MAP-13) stay. This floor-wide rule is the fallback only: a link that names its
  cell follows that cell (MAP-370). _(#596, review)_
- **MAP-370** A MAP-312 tag whose link names a cell (MAP-340) follows that cell alone, as a pin does
  (MAP-99, `cellWithheld`): not drawn while the level holds the cell back (it isn't explored at "Only
  what I've found"), drawn once it is, and drawn at the other levels. The link's cell wins over the
  floor-wide rule (MAP-350), so a named cell the level shows has its tag even where the floor holds
  other rooms back, and a cell its floor names no condition for is drawn. A link naming no cell
  keeps MAP-350. Merging (MAP-313) joins only the ways that are drawn. The tag's words and arrow are
  as before (MAP-351, MAP-352). _(#604, #608)_
- **MAP-377** A floor the player has not been on says so. Where the shown floor holds cells back
  (MAP-19) and the level holds every one of them back (at "Only what I've found": nothing on it
  found, so the grid is empty: a cell the floor's `exploredWhen` doesn't name is always drawn, so
  a floor whose drawing has one is not empty, and nor is one whose drawing isn't read), and the
  player is not on it, the Map says "You haven't been on this
  floor yet." as a line in its own place (MAP-387). A floor with one cell found, the floor the player is on, a
  floor that holds no cells back, and every floor at "Everything" have no such line. With no state
  read, or no position (the floor the player is "on" is then a guess, and may be one the floor
  list hides, SPOILERS-42), it is not said (unknown is not "not been"). _(#568 item 10)_
- **MAP-387** The MAP-377 line is the last row of the Map's top bar, under the floor buttons, the
  place's name plate and the bars (not over the empty grid, where a tall bar of many floors reached
  it, #568): centred across the Map, on one row and never wider than the bar, its own box meeting
  no other label's (the plate, the floor buttons, the tools, the level and status bars), at phone
  width with a long place name ("Great Bay Temple", "Ganon's Castle") and at tablet width, however
  short the Map's room under the bar is. Its words and look are as before. _(#568, #687)_
- **MAP-378** The line is the whole of MAP-377's change: it names nothing on the floor, and the
  player's arrow on a floor they are not on is not touched by it (left to the maintainer's call,
  #568 item 10). _(#568 item 10)_
- **MAP-582** A place **every floor of which is held back** says "Nothing of this place is drawn yet. It shows here as you find it in the game." as one strip under the place's name, in the top bar's own row as MAP-387's line is
  (so no pin, name or door lies under it), and nothing
  more: it names no place and no hint where the map is found, which would be a spoiler. Tilt,
  Render and Follow are not drawn there (they have nothing to act on), and the line of MAP-377 is not
  said under it. A floor is held back when it names cells (`exploredWhen`, `secretWhen` and
  `drawnWhen` together: Silent Hill's sheets are one `secretWhen` cell each, with no `exploredWhen`)
  and **every named cell is held back by a condition that is read and unmet** (a cell that is
  withheld only because its condition is not read is not counted: unknown is not "kept back"), and
  the shown floor's drawing is read and holds no cell the floor leaves unnamed (another floor's
  drawing is not read: its named cells alone say it). MAP-377's own line keeps its rule (`exploredWhen`
  alone). **A map still loading, a state not read, a condition that can't be read (unknown), a
  floor naming no cells and Everything are not held back:** the Map is as it was, with no words. Where the player stands is
  no matter. A place whose maps were not built keeps its own words (MAP-45, MAP-578). _(the lead,
  #1070, 2026-12-29; words changed 2026-12-31, #1119: the first words read as a fault to a player who
  had no paper map yet, and Rebuild looked like the cure; the new ones hold for every way into the state
  (a room not visited, a map not picked up, a secret not found, a part not drawn yet), one wording for
  every pack, no pack field (the lead); item 2 of #1070, "the game has no map of this place", is not built)_
- **MAP-371** Which cells are held back changes no route: the route line, its banner and its own
  floor tags (MAP-13) are the same whether or not a link's cell is explored. _(#604, #608)_
- **MAP-315** Tapping such a tag shows the floor it names and follows the player's floor again once
  they reach it. Where the two floors fade into each other (in one frame, or married up, MAP-333,
  MAP-334) the view is kept as it is, with the same place and zoom (so the stair stays under the
  same spot) and moves only once the fade is over and only when the way's far end is off the
  screen (or within 24 px of its edge): then it is centred on it, at the zoom it had. While
  following the player nothing moves. Otherwise (floors that don't fade, tilted or turned) the
  camera is centred on where the way comes out as near the middle as the drag's limits allow (the
  camera goes no further past the map's edge than a drag does, MAP-583, so that point is always in
  view, though at an edge not exactly centred), at least as zoomed in as a tap on the route banner. MAP-13's tags do the same, centred
  on where the route arrives, or for "From <floor>" on the way's own place. _(#596; MAP-13 showed the floor but didn't centre)_
- **MAP-316** Map Options' "Map view" group has a switch, "Ways to other floors", on until turned
  off and saved on the device like the others, offered only where the place has more than one
  floor. Off, no MAP-312 tag is drawn; a route's own tags (MAP-13) stay. _(#596)_
- **MAP-351** The arrow of a tag, a route's own (MAP-13) as well as MAP-312's, is read from the floors'
  `yRange`, never from the order the pack lists them in (a pack may list a dungeon highest floor
  first or lowest first; nothing in the contract fixes it). A floor whose range lies wholly above
  the other's (both ends higher) is up, ↑ to it and ↓ from it. Where one range lies inside the
  other (or they are equal, or a floor gives none) the stair's own direction stands, read from the
  heights at that stair; a level one has no arrow. A drop keeps ⤓. _(#596, re-review: the buttons'
  order was assumed lowest first and every arrow was reversed on Zelda's maps, which list highest
  first; the rule is the one the real maps bear out: Fire's 4F lies inside 2F/3F/5F, as do Forest
  and Woodfall's 1F)_
- **MAP-383** A way whose two sides are level has no arrow (#629): the two heights the nav data
  gives for a link, which are its two areas' own floor heights (`areas[i].floor`, one number for a
  whole area: the data carries no height of the link itself), are compared before the floors'
  height ranges (MAP-351), and a difference of no more than 25 world units is level, whatever the two floors' ranges say: the
  number is the Zelda games' own, measured on all 192 ways between floors in their built maps (a
  door's sill is 10 to 20 units; the smallest real stair is 29), so a door with a small step reads as
  the level door it is to a player. Another game whose floors stand closer than that needs the
  number from its pack: at a metre scale 25 would level every stair. A greater difference keeps the arrow MAP-351 gives. A drop
  stays a drop. What it can't tell: an area that is a ramp or a stair has one floor number, so a
  door at its low end and one at its high end read the same; the arrow there is the data's, as
  coarse as the data. _(Forest, B1-2F: five doors to 2F level on both sides, three tagged "down")_
- **MAP-384** A way whose two area heights aren't both given takes MAP-351 as it did, from the
  floors' ranges and the stair's own direction; nothing is made up in their place; with a floor absent from
  the map's layers the ranges can't be read, and the way keeps the direction it came with (equal
  area heights still read level: they need no floor). _(#629)_
- **MAP-352** A tag reads only "To <floor>" with its arrow (↑ ↓ ⤓), whatever a way needs (the maintainer,
  2026-12-25: "just 'To 2F'", no reason on the tag). Where the player's state doesn't open the way
  the tag is drawn locked, a lock icon after the text, and its words are the same: nothing of what it
  needs is in its text, its accessible name or a title (the route's own tag, MAP-13, is the same,
  MAP-469, and the route line says what is needed). So a tag is as short as the floor's name and never
  runs off a phone. A tap shows the floor (MAP-315), locked or not. _(#596, review)_
- **MAP-353** A tag has its place in the label layout (the same pass as the pins' names, MAP-31):
  its dot sits at the way, and its label hangs off the dot on the first free side (right, left,
  below, above) that covers no pin, place name or the player. Tags choose before the pins' names, so
  those make room for them. With no side free the tag still shows, on its right: a way is never left
  unmarked. A tag is drawn over the pins, and only its label takes a tap (the dot lets it through),
  so a tap on a tag is the tag's and never the pin under it. Route tags (MAP-13) are laid out the
  same way. _(#596, review: on Woodfall's middle floor 2 of 3 tags lay under a pin, and a tap on
  the middle of one opened the pin's card)_
- **MAP-369** No sign lies over another so that a tap reaches the wrong floor (#629). A sign's tap
  area is its label's box and up to 8 px round it (a finger's reach), and no two signs' tap areas
  overlap on the screen, nor does one cover another sign's dot, at any zoom or screen size: a tap on
  a sign, at its middle, is that sign's, so it shows the floor it names (MAP-315). The signs choose
  in order, each taking the first form and spot that is free. First its words (MAP-352, "To 4F"):
  its label to the right of its dot, then left, below, above. Then the same arrow and floor name
  without the "To" ("↑ 4F": the same words shortened, the arrow MAP-351 gives, never other words),
  on those sides. Where neither fits, the arrow alone in a small round mark on the way (a way with
  no arrow shows "⇄"), never a bare dot. The labels clear the pins, place names and the player
  (MAP-353), and a label never sits away from its dot. A sign's tap area grows a pixel at a time, in
  turn, as far as the other signs' dots and tap areas leave room (a mark's: MAP-541); the
  sign's accessible name always names the floor. Two ways to the same floor that need the same
  thing stay one (MAP-313). Zoomed in, the words come back as there is room. _(#629, #603's review:
  on Fire Temple's phone map 2 of 10 tags opened the wrong floor; #638's review: 14 of 32 signs
  were a bare dot with a tap square of 8 to 24 px)_
- **MAP-375** A floor sign's round mark (MAP-369) is drawn over the pins and under the player's arrow
  and the groups' counts, at any zoom: nothing the Map draws for a floor sign covers the player or
  a count. Where a mark and the player's arrow overlap, a tap goes to the mark (the arrow takes
  none); where a mark and a count overlap, the count takes the tap, as it does anywhere else.
  _(#651, #638's review: on a phone a mark hid part of Link's arrow and half of a "4")_
- **MAP-541** A round mark's tap area is a square of 24 px wherever one fits over its dot, clear of
  the other signs' tap areas and dots and of every pin's middle: in the middle if it can be, else
  off it, away from the neighbour. So a tap on a pin's middle is the pin's, unless the pin lies
  right under the mark's own 8 px dot. Of the squares that fit it takes the one least under a
  group's count (which takes the tap there, MAP-375), then the one over least of a pin. Where none
  of 24 px fits it is the largest that does, grown in turn with the others, down to its own dot.
  Where two ways lie at one spot and one has its words, their shared dot doesn't stop the mark.
  Where two marks' dots overlap (under 8 px apart) each keeps only its dot, MAP-369's one
  exception: the one drawn last takes the tap where they meet, until zooming in parts them. A
  worded sign (22 px high) gets 2 px round it before the marks grow, where its neighbours leave
  them. The squares are found anew on every render, so a mark with nothing near it tries one
  place. _(#651: 12 of 21 marks on Fire Temple's phone map were under 24 px, two of them 8 px)_
- **MAP-542** No floor sign is out of reach under the floor buttons. Only the buttons take a tap in
  the top bar's left column, so a sign the map shows beside them is tapped where it is. At any zoom
  the map can be pulled down until its top edge is at least 12 px clear of the whole top bar,
  whatever rows that holds, and up until its foot is as clear of the whole bottom bar. How far
  past that it goes, and that zooming never makes it jump, is MAP-583, which on 2026-12-29 replaced
  this row's rule that the room under the bar shrank to nothing at the opening zoom.
  _(#651: on Forest Temple, one zoom step in on an iPad, 7
  signs took no tap: the column's empty part lay over them)_
- **MAP-583** Every game's Map opens whole (but for a floor of rooms too small to read, MAP-633), clear of
  the buttons and free to drag. Whole, the map is as large as fits between the top bar's buttons and place name and the bottom
  buttons, 12 px from each and from the screen's sides, in the middle of that room. Each bar takes
  at most a quarter of the Map's height from it, so on a small screen the map keeps its size and
  what is under a taller bar is dragged clear. Where the buttons stand in the corners of a short
  screen (a phone on its side), the map takes the height between them instead when that makes it
  larger: up to 12 px from the top and foot, in the middle, and at least 12 px sideways of every
  button and the place name. On a phone held upright the zoom button (MAP-43) may lie over the corner of
  a tall map, which is dragged clear. Never smaller than between the bars. Rows that come and go in a bar (a route's banner, the level bar,
  "not explored"), Reset view and North never change the map's size: those two come at
  the left end of their row, so they push no other button toward the map. A drag, by mouse or finger, moves the map at every
  zoom, until an edge is 15% of the Map's width or height past that room (or clear of a taller bar,
  MAP-542); the pointer is the open hand. Zooming about a spot keeps the spot in place, and zooming
  all the way out, by any gesture, ends Follow and brings the map back to the middle evenly, without
  a jump; so do Reset view, offered whenever the map is off its middle, and a new place. At the
  opening zoom a change of floor leaves the map whole where it is. A bar that changes height, or the screen turned, keeps what was in the middle there.
  _(The maintainer, 2026-12-29: "the map when loaded you cannot move it around, it doesnt hint at
  it being at size ... my suggestion is have some deadzone around the edges. Even on E1M1 the outer
  edges are being clipped by our controls here"; approved from a picture the same day. It replaces
  the parked "fills the screen on load" of 2026-12-08. The height between the corners was added in
  review: on a phone on its side Doom had opened 36% smaller.)_
- **MAP-584** One finger that starts on a marker and moves more than 8 px drags the map as on the
  bare map, and the marker is not pressed; one that moves less is the marker's own tap or long
  press (MAP-518). On the bare map such a finger is a tap or a long press, and the map stays.
  _(Found building MAP-583: the map is covered in markers, as MAP-42 found for the mouse.)_
- **MAP-543** The far end of the way just taken lights (MAP-451) as a round mark too: its edge and a
  ring round it are the theme's accent and its fill the tint. _(#651: a mark's dot is not drawn, so
  on a phone most far ends never lit)_
- **MAP-320** While a gentle build (MAP-86) runs, it says so where the build is shown. Settings'
  first row (NOTICE-07) reads "41 of 68, slowly while you play" (parts done of parts in all), with
  ", resting" after it while the build rests between parts. The Map's words for a place with no map
  yet (MAP-45) become "Building this level's map slowly while you play…", still with no count (one
  count on the page). The job on the plugin's page (NOTICE-08) reads "Building slowly while you
  play: 296 of 388", then " · " and the part being built, or "resting" while it rests. A build
  that is not gentle reads as it did. _(#594; the row and the page by #818)_
- **MAP-321** While a build rests between parts its status names no part: `building` is empty,
  `current` (the part that finished last) is dropped, and `resting` is set; the next part to start
  clears `resting`. The cog never shows a finished part's name through a rest. _(#594)_
- **MAP-322** A gentle build's rest after a part is at most five seconds. The rest a part owes
  (as long as it took, MAP-86) that is not yet paid carries over to the rests after the parts that
  follow, so one part of minutes is not followed by minutes of nothing, and over a run the rests
  still add up to the time the parts took. None follows the last part (MAP-104). _(#594)_
- **MAP-323** A part's stamp is saved when the part is stored, not at the run's end, through a
  file that is replaced whole. A build whose process is killed after some parts leaves them as up
  to date for the next run, which builds only the rest. _(#594)_
- **MAP-330** While a build runs, the player walking into a place whose map is not up to date
  moves the parts that build it to the front of what is still waiting. Not up to date means no
  map yet, or a map an older plugin version, an older core or other files left (its stamp no
  longer matches): the parts a run lists to build. A part already being built finishes where it
  is. A build that began in one place goes on in the order it had, with the entered place's parts
  first, not through the places it was first asked for. _(#311: a 2 Ship 2 Harkinian build began
  outside Woodfall Temple, the player walked into the temple, and it went on through Clock Town
  in the listed order)_
- **MAP-331** Moving back and forth between places while a build runs builds no part twice and
  starves none: each move puts the entered place's waiting parts first, in their listed order,
  and the others keep theirs, so every part waiting is built once, and the run ends with the same
  parts built as without the moves. _(#311)_
- **MAP-332** The place reaches a running build as a message to it, not a restart: when the live
  state's place changes (not the first sample of a game, which `firstLocation` covers, MAP-51) the
  daemon tells the running build of that game; a build of another game, or none running, is told
  nothing. A place the player entered while the game's files were still being fetched is the one
  the build starts with. The Map's words for the place (MAP-45) are unchanged: it says "Building
  this level's map…" for a place with no map yet, and keeps showing an older map until the new one
  is stored. The neighbouring levels are not built next: the plugin has no way to name them yet
  (#311 asks to leave it out unless cheap). _(#311)_
- **MAP-354** The stock card line of any pin with no line from the pack (MAP-103) says what it is
  and where, and nothing about the card's own buttons: "Enemy in Forest Temple.", "NPC in Forest
  Temple.", "Exit in Forest Temple.", and for any other pin "In Forest Temple." (the place as the
  manifest names it, else "this area": "In this area."). It names no Ask AI, Mark as done or Mark
  route: Ask AI needs a key most players haven't set up, and the buttons are on the card. The
  pin's name is the card's heading, so the line doesn't repeat it. A done word ("Opened.") stands
  alone, with no "Mark route to go back to it" after it. _(#615, 1: two fresh reviewers put "tap
  Ask AI for how to defeat …" at the top of what a first-time player trips over)_
- **MAP-362** A pin that needs something says "Needs: the Hookshot." and nothing after it: the
  card has the Ask AI and Mark route buttons, and the line doesn't name them (also after a goal
  pin's line, MAP-46). An exit (a way through) never says Mark as done, there being no such button
  on its card. A pin the pack marks as a boss has no flag on the pin yet (`boss` is on live
  actors only, MAP-230), so "Boss in …" waits for a contract change. _(#615, lead 2026-12-25)_
- **MAP-355** A pin's card has no "Dismiss" button: its X ("Close hint card") closes it, and
  Escape and a tap outside do as before. Its buttons are Guided step, Mark route, Mark as done,
  Ask AI and the like, never a second way to close. No recorded decision kept it (the "Dismiss"
  of the build and pairing toasts, MAP-53, is another control). _(#615, 2: it wrapped onto a
  line of its own, a third of a phone's screen)_
- **MAP-367** `navReturnProblems(graphs, oneWay?)` lists, one line each naming the floor, a link
  with `toLayer` (to another floor) whose target floor has no link back to its floor, unless the
  link's `kind` is `drop` or the plugin names it in `oneWay` (`{ layer, link, why }`). A `oneWay`
  entry with an empty `why`, or naming no link that lacks a way back, is a line too, so the list
  can't go stale. The graphs are made on the player's PC, so a plugin's extractor test asks it,
  not `validate`. _(the maintainer, 2026-12-25, #610: a way to another floor with no way back)_


- **MAP-340** A walk link may name the map cell its near side is in (`cell`, the same ids as a pin's
  MAP-99 and MAP-19's `exploredWhen`; sdk 0.39.0). It is optional: walk data without it parses as
  before, and a `cell` that isn't a cell id is refused. _(#604)_
- **MAP-341** `navLinkCellProblems(gameId, graphs, layers)` lists, as one line for the game naming how many
  links and the first, each link whose `cell` isn't a key of its own floor's `exploredWhen`, as MAP-124
  does for a pin; a link naming no cell is never one. The graphs are made on the player's PC, so a
  plugin's extractor test asks it, not `mabel-plugin validate`. _(#604)_
- **MAP-372** The pin whose card is open is ringed, and only that pin: four pins named "Small Key
  Chest" can't be told apart by their card, so the one tapped stands out until the card is closed
  or another pin is tapped. The ring is a mark of its own (`is-open-pin`, not the spotlight's red
  halo that Show on map uses): a solid white ring with a gap to the pin and a thin dark edge outside
  it, so it reads on dark ground, near lava and on pale ground; not red (an enemy's colour) and not
  blue (Next's mark may glow blue). A live enemy or person whose card is open is ringed the same
  way, the ring following it as it moves, and gone when the card closes (#647). It is a mark only:
  the open pin's place in the spoiler levels and the labels' layout stays as it was. _(#568 item 6)_
- **MAP-385** A boss's pin that has stepped back for a live boss (MAP-366) takes no tap, the live
  boss being what stands there: a tap goes to the nearest pin or live boss whose tap area (MAP-07)
  holds it, and, on the pin's own name or edge with none in reach, to the nearest of its live
  bosses when that is nearer the tap than the pin, whose card is the live boss's (facts, picture and
  health, as any live enemy's), not the pin's place card. A boss across the map, or one of another
  room with the same name, leaves the pin its tap. A keyboard press on the pin opens its live boss
  likewise. With the boss gone the pin takes taps as before.
  _(#568 item 9: Queen Gohma, Goht and Odolwa opened "tap Mark as done once beaten")_
- **MAP-386** The pin of a boss (category `bosses`) carries the actor notes of the bosses its name
  holds, before the fight as in it: the card of "Queen Gohma" has her tip and picture as the live
  boss's card has, and "Slogra and Gaibon", one pin of two notes, shows both. A note belongs to
  the pin when its key, made as the game's notes are (`actorLabelToSlug`: no apostrophes or
  accents), is a run of whole words of the pin's name made the same way, so "Ganon's Shadow" and
  "Pokémon" match; where one matched key's words are within another's (`gohma`, `queen_gohma`), only
  the longer shows, so one boss has one card. Only a
  pin whose name the level lets show has a card (a "?" pin opens none: SPOILERS-12, so no note
  names a boss the level holds back), and a pin of another category gets no note, as before.
  _(#568 item 9: "how do I beat it" is asked before going in)_
- **MAP-381** A guide's "here" (`pinHere`, the Reference and Walkthrough rows' pin and the checklist's
  Ask) names no pin its pack hides now with `hiddenWhen` (an NPC on another day, a secret until
  found): the pin the Map leaves off is not offered, shown, described or handed to the chat prompt
  from a guide, at any spoiler level, since `hiddenWhen` says the thing is not there and is no
  spoiler rule. _(#387)_
- **MAP-382** A pin whose `hiddenWhen` does not hold (or that has none) is still found by a guide's
  "here" as before, so the rule above hides nothing else. _(#387)_
- **MAP-140** A part that adds anything to the asset index (icons, maps, meshes, walk data), not only a place's map, is announced as `assets:updated` while the job still runs (MAP-52, MAP-54), so pictures show when their part is stored, not when the whole build ends (about 9 minutes on a first build of a large game). The job's `built` event says how many entries the part listed (`entries`) beside the places (`locations`); a part that lists neither is not announced. _(#364, 1)_
- **MAP-388** The pin of the step NEXT shows (Missions' Next card: the walkthrough's `findNextStep`)
  is marked on the Map by a second ring round the pin's own, in the accent colour, with the pin's
  picture untouched (`is-next-pin`, drawn by `NEXT_PIN_CLASS` in `MapPins.tsx` and its rule in the
  stylesheet: the one place the mark is drawn). A boss keeps its red ring inside it. The mark adds
  no tag, arrow or other element, and its glow stays within a few pixels of the ring so it doesn't
  spread over the marks beside it. _(#635, decided by the maintainer 2026-12-26: "double stroke
  keeps your info without overloading the page")_
- **MAP-389** The marked pin's name label reads "Next: <the name the pin has>", in the accent
  colour (`nextLabel`). The label pass places it before every other pin label, and before the
  place names, which move round it or give way; no place name lies over it. It is shown whenever a
  side of the pin has room, in as many words as there is room for (MAP-396, MAP-426). _(#635)_
- **MAP-390** The marked pin is never drawn inside a number (a group's count bubble), at any zoom or
  grouping setting: it stays out of every group, and a bubble that would cover it is drawn clear
  of it, as one is of a secret or a key (`layoutLandmarks`). _(#635)_
- **MAP-391** The mark is the same on every floor of the place the step is in: the pin is marked
  on the Whole map as on the Local map, on whichever floors draw it. A step whose `locationId` (or
  its chapter's) names another place than the one the Map shows marks nothing there; shown on its
  own place's map (ITEMS-76), it is marked. Nothing draws a way to it (#315). _(#635)_
- **MAP-392** The mark says no more than NEXT does. Nothing is marked while NEXT shows nothing (no
  walkthrough, a shuffled or unknown run, every step done, no game state), nor when the level holds
  the step back (its title is masked or withheld: the step's own words keep the place back). A pin
  the level draws as "?" is marked with the label "Next" alone; a pin the level leaves out is not
  drawn, so not marked. _(#635, SPOILERS-10, SPOILERS-12)_
- **MAP-393** A step with no `pinId`, or one that names no pin of the place's map, marks nothing.
  _(#635)_
- **MAP-394** Map Options has a switch, "Mark where Next is" (under the Map view rows), on for a
  device that never saved it, saved per device as the other switches are; off, nothing is marked
  and the pin is placed as any other. The mark can't be taken for the ring of a tapped pin
  (MAP-372: solid white, dark edge) or a boss's red ring: it is the accent colour's, drawn as a
  second ring outside either, and `tools/ui-check-next-mark.mjs` draws all three on one map at 390
  and 1180 px and checks that. _(#635)_
- **MAP-395** The ring is the pin's box as far as any label is concerned. The marked pin's label
  hangs off the ring's edge (7 px past the pin, `NEXT_RING_PAD_PX`), not the pin's: above or below,
  it never cuts through the ring; and every other label and place name keeps clear of the ring
  as of a pin. _(#635; the lead's trial: the ring cut through its own label above and below)_
- **MAP-396** When no side of the ring is free of every other pin, every number (a group's count
  bubble) and the player's arrow, and inside the map, for even the shortest words (MAP-426), the ring stays
  and the label goes (`data-label-side="hidden"`, hidden by the stylesheet whatever else shows
  it): it never covers a number, the player or another pin. Other labels and place names, placed
  after it, move for it. Which words it tries first is MAP-426. _(#635; changes MAP-389's "never
  hidden")_
- **MAP-397** In a boss fight the pin keeps or gives up its name as MAP-366 says, but the Next pin
  is skipped by that pass: its label is placed once, by the pass of MAP-389, and a label
  that had no room stays hidden. Since MAP-575 the pin is Next's in a fight only where the level draws it "?". _(#635)_
- **MAP-398** The ring is never smaller than a full pin's: at least 42 px across (a 28 px token and
  7 px each side, `NEXT_RING_MIN_PX`), so the ring round a small "?" dot is as easy to find as
  one round a token. It stays centred on the pin, and the label pass measures the same box
  (`nextRingBox`). _(#635; the lead's trial: a 30 px ring on a "?" dot was easy to miss)_
- **MAP-399** Where the goal's own pin is a person's or an enemy's and is left out because a live
  one is drawn in its room instead (MAP-05), the mark goes to the live person or enemy of the
  pin's name that stands nearest to where the pin is: the same ring, "Next: <name>", and the
  pin stays out, so exactly one is marked. With none of that name on the floor, the fixed pin is
  drawn and marked. The held-back rule is the pin's: where the level draws the pin "?" or
  leaves it out, no live actor is marked. A pin left out for any other reason (its category
  off, "Hide completed", the level) gets no stand-in. _(#635; the lead's trial: "Show Mido
  you're ready" never got its ring in Kokiri Forest)_
- **MAP-597** A pin that stands for Next's goal but isn't the step's own (`goal`, MAP-442) passes its mark on in the same way when
  it is left out because its room is live: to the live person or enemy of the pin's name in the pin's own room, "Next: <name>", with
  the pin out. Each pin gives its mark to one and each person takes one, the nearest pair first, so a second of the same name is
  never marked, nor is one whose own pin the save has taken away: of four prisoners, only those still to free. With nobody of its
  name in its room the pin is drawn and marked, as it is when the live list goes. Held back, switched off or left out for another
  reason, it marks nobody. Someone the step's words name and no pin does is not marked: only a pin says who is meant and what the
  level holds back. _(the lead, 2026-12-30, from the two N64 Zeldas: carpenters in their cells, Kotake in the woods, the Moon's children)_
- **MAP-426** The goal never loses its own name to its mark: where its name shows with the switch
  off, it shows with it on. A neighbour's name may give way to the goal's (that is what a mark is
  for). The label of a goal whose name the level shows takes the first of these that has a free
  side (MAP-396): "Next: <name>", the name alone (the ring says it is the goal), the name on two
  lines (broken between words, as near the middle as they allow, about half as wide; a name of one
  word has none), then "Next"; only when not even "Next" fits does the label go. The words are the
  label pass's choice (`data-next-form`: `full`, `name`, `lines`, `word`; the parts are `next-word`,
  `next-colon`, `next-name`, and in it `next-a`, `next-br`, `next-b`), measured whole each pass so a
  freed side brings the whole back. A goal the level draws "?" has one form, "Next" alone
  (MAP-392). `tools/ui-check-next-mark.mjs` draws a long two-word name beside the same map with
  the switch off, once with room for the name alone but not "Next: ", once with room for the two
  lines only, and checks the label took that form and says the goal's own name. _(#635; the
  lead's trial: with the mark on, "The Keep's throne room" fitted nowhere on one line, so a ring
  and no word)_

### A pin that stands for a goal (the sdk half of the Whole map's Next mark, #635)

- **MAP-420** A registry pin may carry `goal: { locationId, pinId }`, both non-empty text: the
  place and the pin id a walkthrough step's goal names. The field is optional, and a pin without it
  is read as before. _(sdk 0.42.0)_
- **MAP-421** A pin with a `goal` is drawn only while Next is that goal (`goalPinVisible`); while
  Next names another goal or nothing, it is not there, so the Whole map gains one mark and not
  forty. A pin without a `goal` is not affected by this rule: its own rules decide.
- **MAP-422** A goal pin matches only when both its `locationId` and its `pinId` equal what Next
  names: the same pin id in another place, or another pin in the same place, does not show it, and
  a Next that names no pin does not either.
- **MAP-423** A goal pin whose `goal` names no goal pin that the game's walkthrough knows (a
  `pinId` missing from that place's goal pins, a typo) is a problem the pack's checks list in
  plain words (`goalPinProblems`), since it would never be drawn.
- _Release convention, not a criterion:_ a plugin that uses `goal` declares `minSdk` 0.43.0 or
  later: a core older than 0.42.0 drops the field when it reads the registry, and 0.42.0 draws
  every goal pin at once; 0.43.0 is the first to draw them only while Next names them. Nothing ties a
  field to a version (`minSdkProblem` only compares what a plugin declares), so no test holds it;
  MAP-420's test holds that the field is kept.
- **MAP-425** The caller of `goalPinVisible` and `goalPinMarked` passes `null` whenever Next shows nothing: no
  walkthrough, a shuffled or unknown run, every step done, or the level or spoiler level holding the
  step back. A goal pin therefore never shows where a held-back goal is.
- **MAP-427** A goal may say `always: true` (optional boolean; anything else is refused). Such a pin
  is drawn by the normal rules whatever Next is (`goalPinVisible` is true), and is only marked
  while Next is that goal: `goalPinMarked(pin, next)` is true when the pin has a `goal`, Next names
  a goal, and both its `locationId` and `pinId` equal it (`always` does not matter). No Next
  (`null` or none) marks nothing, as MAP-425, and the mark is the spoiler-sensitive part: an `always`
  pin is always drawn, so a mark that leaks is visible. _(sdk 0.42.0)_
- **MAP-428** `goalPinVisible`, `goalPinMarked`, `goalPinProblems` and their types (`GoalRef`,
  `NextGoal`, `KnownGoalPins`) are exported from the sdk's entry, as the sibling `map/` modules are.

### The Whole map draws the goal pins (the web half of #635, #695)

The sdk half (MAP-420 to MAP-428) says what a goal pin is; this is where the web draws it. A pin with
a `goal` is a mark for one walkthrough goal on a Whole map (Castlevania's), and the core filters
nothing out of the registry's pins: the web leaves it out where Next is not that goal.

- **MAP-439** `knownGoalPins(walkthrough)` is the list a pack's goal pins are checked against
  (`goalPinProblems`): for each place, the pin ids that steps of its walkthrough name, a step's own
  `locationId` winning over its chapter's. A step with no pin, or with no place of its own or its
  chapter's, adds none.
- **MAP-440** `nextGoal` says what Next names for the pin rules: `{ locationId, pinId }` of the step
  Missions' NEXT card shows, the place being the step's own or its chapter's, and `null` whenever
  NEXT shows nothing (no walkthrough, a shuffled or unknown run, every step done, a step with no
  pin or place, or the level or spoiler level holding the step back, MAP-425) and whenever the
  Map option "Next mark" is off. So with "Next mark" off every goal pin that is not `always` is
  left out altogether (MAP-441), the pin and not just its ring. It is the same step the Next ring marks (MAP-388), asked the same
  way and without the test of the place shown: a goal pin names its goal's place itself.
- **MAP-441** A pin with a `goal` is drawn only when `goalPinVisible(pin, nextGoal)` says so, on
  whatever floor and place's map it is on; a pin without one, and an `always` one, are as their own
  rules say. Where it is not drawn it is left out wherever the level's view of a pin is read: the
  Map, its card and links, the chat's list of pins and the one tapped, the chips, the nudge and
  the reply buttons, so a goal that is held back is never named in chat either, and never counted among the spots
  the chat says are kept back. A spotlight (a pin shown from another screen) does not bring it
  back, nor does the camera centre on it.
- **MAP-442** A drawn goal pin is the pin Next marks exactly when `goalPinMarked(pin, nextGoal)`:
  it has the second ring, is never in a group, and says "Next: <name>" by the label rules of
  MAP-389 to MAP-399 and MAP-426; an `always` pin drawn while Next is elsewhere is drawn plain.
  The pin Next names on the place shown (MAP-388) is marked too, as before. A goal pin the level shows as a "?" (MAP-392) is marked too, still saying nothing but the "?"; the follow-up buttons' check of names kept back (SPOILERS-25) leaves out a goal pin Next does not name.
- **MAP-443** In a real browser, with the built stylesheet: on the Whole map a goal pin is drawn with
  its ring and its "Next: <name>" label while Next is its goal, is not drawn at all when Next names
  another goal or nothing, an `always` pin is drawn in both cases and ringed only when Next is it,
  and the pins that have no goal are the same in each. _(`tools/ui-check-goal-pins.mjs`)_

### A Whole map for games of many places (#794; the sdk half first)

A game of many places can have one Whole map of its world, where a place the player has reached is
a pin that opens that place's own map. Four optional additions to the registry, each used only by a
plugin that sets `minSdk` for it; a plugin that uses none is read and drawn as before, and
Castlevania's Whole map, which uses none, does not change by a pixel.

The sdk half:

- **MAP-490** A pin may carry `opensPlace`, a non-empty text: the id of one of the game's places
  (`locations`). The field is optional, and a pin without it is read as before; an empty one is
  refused. _(sdk, #794)_
- **MAP-491** A game manifest whose pin, on a place's own floor or on a shared floor (MAP-495), has an
  `opensPlace` that is no place of the game fails when it is read, in plain words naming the pin and
  the place (`placeLinkProblems`), so a typo fails at build and at load and never draws a button
  that goes nowhere.
- **MAP-492** `placeToOpen(pin, hasMap, named)` is the place id a pin's card offers "Open map" for,
  or `null`: the pin names a place, the plugin has a map for that place (`hasMap`), and the level
  names the pin (`named`). A pin the level holds back ("?") and a place with no map give `null`.
- **MAP-493** `placePinMarked(pin, next, reached)` is true when the pin opens the place Next's step
  is in (`next.locationId`) and `reached(place)` holds: the place has been reached or the level
  allows it. A pin that opens no place, a Next that names no place, and a `next` of `null` (MAP-425:
  Next shows nothing) never mark, so a held-back goal's place is never marked.
- **MAP-494** A floor may carry `viewBox`, two positive numbers (width, height): the shape of its
  own canvas. `layerViewBox(map, layer)` is the floor's, else the place's own `viewBox`. A zero,
  negative or one-number `viewBox` is refused; a floor without one is as before.
- **MAP-495** A game manifest may carry `sharedLayers`: floors declared once for the game, each as a
  floor of a place's map is, with an optional `places`, a non-empty list of place ids it is offered
  in. Without `places` a shared floor is offered in every place that has a map. A `places` naming
  no place of the game, an empty `places`, two shared floors of one id, and a shared floor whose id
  is a floor of a place it is offered in, are refused when the manifest is read, in plain words.
- **MAP-496** `placeLayers(manifest, placeId)` is a place's floors as the Map offers them: its own,
  then the shared ones offered in it, in the order declared. A place with no map has none; a
  manifest without `sharedLayers` gives each place's own floors exactly.
- **MAP-497** Compatibility: a manifest, floor and pin that use none of this parse to what they did,
  with none of the new keys added, and a Castlevania-shaped manifest (a Whole map floor declared
  in each place, with goal pins, MAP-420) is read the same, floor for floor.
- **MAP-498** `placeToOpen`, `placePinMarked`, `placeLayers`, `layerViewBox` and `placeLinkProblems`
  are exported from the sdk's entry, as the sibling `map/` modules are.

- **MAP-503** A pin may carry `standsFor`, a non-empty list of non-empty location ids: more places
  it speaks for (Next is often in a place with no pin of its own on the world picture, a dungeon or
  a house). Optional; a pin without it, an empty list or an empty id is read as before or refused
  respectively. _(sdk, #794)_
- **MAP-504** `pinStandsOn(pin, placeId)` is true when the pin's `opensPlace` or one of its
  `standsFor` is that place, and false for a pin that names none. The Map's "you are here" mark on
  such a pin uses it with the player's place.
- **MAP-505** `placePinMarked` is true when Next's place is the pin's `opensPlace` or in its
  `standsFor`, and `reached` holds of Next's place and, where the pin opens one, of the pin's own
  place too (`opensPlace`): a mark for a place not yet reached tells the player something, so both
  must be. A `null` Next, a Next that names no place, and a place not reached never mark.
- **MAP-506** A manifest fails when read, in plain words, if a `standsFor` names no place of the
  game, or if one place is named by two pins of one floor (`opensPlace` and `standsFor` together; a
  pin naming a place twice itself counts once), on a place's own floor or a shared one
  (`placeLinkProblems`). `pinStandsOn` is exported from the sdk's entry.
- **MAP-507** A plugin's asset code may output `sharedLayers` (the floors of MAP-495, built from
  the player's own files): the core writes them into the game's `manifest.json`, fails the asset
  when a floor draws a floorplan no asset builds (MAP-21), keeps those of an up-to-date asset on a
  rerun, and drops those no asset lists at the end of a complete run.
- **MAP-508** The player's own `sharedLayers` are merged into the game's by id, a local floor over
  a registry one of the same id, with its `svg` under the local-assets folder as a local place's
  floors have.

The web half.

- **MAP-499** A pin's card with `placeToOpen` not `null` has one button, "Open map", that shows
  that place as a visited place does (MAP-310), with no route; a pin with none has no such button,
  and a held-back pin stays "?" with no button. Below "Everything" a place not yet
  reached has none either: it is offered at "Everything", or where the place is visited, reached
  in the save, or the player's own, or on a way by exits (MAP-658); Next's mark (MAP-502) is not held to this. On the player's own
  place, from the world map too, it shows their own floor with Follow on, and visits no place. A
  place visited is shown whole, with Follow off.
- **MAP-500** A floor with a `viewBox` is drawn on a canvas of that shape, and the places' own
  floors keep theirs; a floor without one is drawn as before.
- **MAP-501** A shared floor is offered, as a floor button, in each place `placeLayers` says, and
  the places' own floors keep their order. The app adds them (`withSharedFloors`) only for what
  draws the Map, its floor buttons and the reply filter that hides names; every other reader of a
  place's floors (the prompt, the nav, the cells, the chips, the step pictures) reads the place's
  own, so a pin of a shared floor is in no route, waypoint or nudge. A game that declares none is
  returned as it was.
- **MAP-502** On a floor of pins that open places, Next's mark stands on the pin of the place
  holding Next's step, or of a place the pin stands for (MAP-503), with the ring and words of a goal
  pin's (MAP-442), where that place is reached (the player's own, or visited or reached by the save,
  SPOILERS-46) or the level draws Next's step ("Where to go next", "Everything"); at "Only what I've
  found" only a reached place. No mark where Next shows nothing (MAP-425). The pin that opens or
  stands for the player's own place reads "<name>, you are here" and has the class `is-here-pin`
  (MAP-504). A game with no such pins draws as before. In a real browser, with the built stylesheet, Next's ring
  and "you are here" are on those pins, a wide floor's pins lie inside the Map, also in the real Map panel at the default level, from an
  own floor to a wide one and back, and "Open map" is a 44 px target. _(`tools/ui-check-whole-map.mjs`)_
- **MAP-509** A shared floor (`sharedLayers`) is no floor of a place's own: it does not count as
  one for the heights that tell the place's floors apart (live enemies and NPCs far above or below
  a one-floor place still show), takes no live enemy, NPC, partner or player arrow (the player is
  the pin that stands for their place, MAP-504), and is never the floor the Map opens on or moves
  to by itself, only one the player picks. Follow on it takes the Map back to the place's own
  floor, a card of its pins has no route, and a note started there is put at the middle of the
  view. Picked while Follow is on, it is shown whole with Follow off, and Follow comes back with the
  player's own floor. From a visited place (MAP-310) it is a tab like the player's own floors.
- **MAP-510** A pin that opens a place is never folded into a count bubble at overview zoom: it is
  drawn, and labels give way.
- **MAP-511** A pin that opens a place (`opensPlace`) is held back by the level as if its `area`
  were that place, with nothing set by the plugin, until the place is visited, reached in the save
  (SPOILERS-46) or the player's own: left out at "Only what I've found", "?" at "Where to go next",
  drawn at "Everything". While Next marks the pin (its own goal, or through `pinStandsOn`) it is
  named at "Where to go next" (MAP-502), though its label is the name of a place not yet reached,
  and stays left out at "Only what I've found"; when Next moves on it goes back to "?" unless
  reached. A "?" pin keeps the places it opens and stands for (MAP-510, MAP-504). An `area` set to
  that same place behaves the same, Next included; an `area` naming another place keeps its rule. A
  pin of kind `exit` keeps the naming rule it has, and `standsFor` alone reveals nothing and hides
  nothing. The Open map button has its own gate (MAP-499).
- **MAP-518** Tapping an exit pin goes straight to the map of the place it leads to, with no card,
  as a floor sign goes to its floor: the exit names its place in `opensPlace`, or with none in its
  `area`, the level draws it by name, the place may be opened (`placeOpenable`, MAP-499) and has a
  map. An exit that does not pass keeps its card, as does one that names the place the Map is
  showing. A long press or a right click on such an exit opens its card, with its route and note,
  and the tap after a long press does nothing. A pin that is not an exit, a pin placed by hand and
  a route's tag are unchanged; an exit with `opensPlace` keeps the naming rule it has (MAP-511).
- **MAP-519** On the place opened by an exit, every exit there that leads back to the place just
  left lights for 1.5 s, as the far end of a floor's way does (MAP-450): none is nearer than
  another, for each place of a game has its own origin, so one is right and none is a lie. Only a
  pin the level draws counts, and it lights once, from when it is first drawn.
- **MAP-572** A way out that leads to a place the player has reached (MAP-499) is not held back for a
  name inside that place's own: "Exit to Impa's House" is drawn by name, and opens the house, though
  Impa is not met. So is one to a place on a way by exits (MAP-658). A label that names something else unseen
  stays a "?", as does a way out to any other place not reached. _(the maintainer, 2026-12-28, playing Majora's Mask: the town's map had no links to its buildings)_
- **MAP-573** Next is never marked on the way back. Where Next's own pin is a way out, the map of the place it leads
  to marks no exit back to the place Next's step is in: with "Go south to the swamp" pinned to the town's south gate,
  the field beyond it marks no way back into town. Everywhere else, and on the Whole map, MAP-502 is as it was.
  _(a play test of both Zeldas, 2026-12-28: in the boss's room Next was on the door behind the player)_
- **MAP-574** A place opened by tapping an exit is shown on the floor that holds its way back to the place left, not on the
  first floor listed; with no way back named, the first as before. Where several ways join the two places they pair by
  height, the lowest way in with the lowest way back and so on up, for a higher door is the higher one in both.
  _(the same play test: Dodongo's Cavern opened on 2F from the trail)_
- **MAP-575** While the boss Next names is live on the Map, its pin has stepped back (MAP-366) and the live boss has the mark and
  "Next: <name>", as a live person does (MAP-399), so the ring moves with the fight. A pin the level draws "?" keeps the mark.
  _(the same play test: the ring stood in the middle of the room while the boss walked about; changes MAP-397)_
- **MAP-576** While the game plays a scene of the story or loads (the phases `cutscene` and `loading`) and there is no map
  to show, the Map says "The game is loading or playing a scene: the map shows once you're playing.", as MAP-35 does for the title screen,
  never that a map wasn't built. A place that has a map keeps it through its scenes. _(the same play test: Majora's Mask's
  opening said "No map of "Cutscene" was built from your game files")_
- **MAP-577** A live enemy or NPC whose room the game gives is always on some floor of the place. In a room only one floor
  lists it is on that floor, however high or low it is; in a room several list, on those of them whose height range holds
  it, and when none does, on the nearest of them. A room no floor lists goes the same way among all the floors. One with no
  room still goes by height alone and may be on none. A one-floor place ignores height, as before. _(the same play
  test: Wart, on the ceiling of his tall room, was on no floor while his own pin had stepped back)_
- **MAP-520** The way back to following the player from a place opened by an exit is the one the
  first place opened from Missions has (MAP-311): opening another place from it keeps that.
  In a real browser, tapping an exit shows the other place's map and its way back is lit
  (`tools/ui-check-whole-map.mjs`).
- **MAP-553** (#832) A place shared by several doors (a shop, a fairy fountain, a grotto) has an exit
  the game itself only knows by where the player came in. A plugin marks it `backTo: 'came-from'`
  and names no place. On a place opened by tapping an exit (MAP-518), a tap on such an exit opens
  the place just left, with no card, under the rules of MAP-518 (drawn by name, openable, has a
  map). Each entry has its own: entered from A, it leads to A; later entered from C, to C.
- **MAP-554** On arrival such an exit lights for 1.5 s as an exit that names the place does (MAP-519).
- **MAP-555** On a place reached any other way (following the player, the Whole map, the place
  list), such an exit opens its card as before: the Map does not guess where the player came from.
- **MAP-556** An exit that names no place for another reason (a hole to a grotto, "turns you back")
  is untouched, and the core never reads an exit's label: only the `backTo` field says it.
- **MAP-557** Each of MAP-553 to MAP-556 has a test that fails without the change
  (`packages/web/src/map/MapExitBack.test.tsx`, `exitTap.test.ts`).

### Tapping between floors crossfades them in place (#597)

Two floors of one place _overlap_ when the world each drawing covers (its viewBox taken back through
its `affine`) shares a quarter of the smaller one. A floor's drawing is _in one frame_ with another's
when their affines are the same, and _married up_ when they differ only by a scale and a shift (no
turn, no mirror) and the two are _stacked_: both give a `yRange` and the two heights share no stretch
(they may touch), as floors of a building do. Separate rooms drawn each in its own frame (a grotto's
holes, which are all at the ground or give no height) are never married up, whatever the overlap.
Nothing is read from a game or a plugin.

- **MAP-333** Changing between two floors in one frame leaves the camera where it is: the same
  place and zoom, so a staircase stays under the same spot of the screen.
- **MAP-334** Changing between two overlapping floors married up keeps the place at the centre of
  the stage and the size of a stretch of the world: the camera moves to the new drawing's spot for it
  and zooms by the ratio of the drawings' scales, and the old drawing is laid on the new one's frame
  for the fade. While following the player the follow decides the view, and nothing moves; nor does
  the whole map at the opening zoom (MAP-583).
- **MAP-335** The old floor fades out over the new one for 200 ms, drawn in Render, Outline and
  Hybrid; #596's tags and every pin are not in either layer, so they show at full strength
  throughout. A floor tapped again mid-fade holds the one just left, and none is held once the fade
  is over.
- **MAP-336** Floors that don't overlap, aren't stacked (MAP-334), are turned or mirrored against
  each other, or whose affine can't be inverted change at once and the camera is left, as before.
  So does a change to a floor of another place (the Map of another place, a viewed area): the old
  place is never faded over the new one, and the floors of two places are not compared at all.
- **MAP-337** Once the fade is over, a kept place that is well outside what the new floor draws (its
  landmarks' extent, padded by a tenth of the drawing) moves to the middle of that extent, but not at
  the opening zoom, where all of it is on the screen (MAP-583), nor while the player is on the screen (a
  floor opened on them, MAP-633), nor on a floor with no landmarks; before the fade is over the view
  doesn't move to it.
- **MAP-338** With the device set to reduce motion there is no fade and no old drawing held, but the
  place and zoom are kept as in MAP-333 and MAP-334 (the off-floor check of MAP-337 runs at once).
- **MAP-339** Tilted or turned, a change of floor is as it was, with no fade and no kept place: the
  tilted view is left for later (#597). The old floor's 3D mesh never sets the pivot the new floor
  turns around.
- **MAP-437** The old floor is held at full strength until the new floor's picture is drawn (every
  picture in its layer loaded or failed, and the plan an Outline or Hybrid floor waits for fetched),
  or 1.5 s have gone, whichever is first; only then does it fade (so a floor first visited on a slow
  connection is never faded to a blank). A floor tapped again while the first is awaited holds the
  last floor that was drawn (MAP-467).
- **MAP-438** The new floor is drawn whole, at full strength, under the old one from the first
  frame; only the old one fades. So the ground, on either floor, never dims in the middle of the
  fade, and the new floor's ground beyond the old one's edge shows at once.
- **MAP-450** After a tap on a floor's tag, the tag at the other end of that way on the new floor is
  the one that lights: the way there that leads back to the floor just left, nearest to where the
  tapped way comes out (one at the same spot first). It is found from the walk data's links and the
  floors they join, never from a game's ids, and a merged tag counts every way it stands for. Only
  the tag that leads to the floor just left lights, so two ways at one spot to different floors
  never light together. A tap on a tag on the map lights, a route's tag as well; the route banner
  does not. Nothing lights for a way with no way back, for a tap that stays on its floor, or after a
  floor button. The ways the level holds back are not among the candidates: if the nearest way back
  is held back, the nearest of the others lights (a farther way back to the same floor), and if every
  way back is held back nothing lights; a held-back floor lights nothing. A second tap lights its own
  far end afresh and the 1.5 s run again from it. In the real maps 92 ways pair end to end and 16
  have no way back. _(#694)_
- **MAP-451** The lit tag is gold for 1.5 s and then as usual: its edge is the theme's
  accent, its fill a tint of it (35% of it over the surface) and its dot has a ring of it (the colour
  the map's dots already use, no colour of its own), and the light goes at once when another floor
  than the one it is on is shown, a floor button included, and does not return when that floor is
  shown again. There are no numbers on tags. _(#694)_
- **MAP-452** In a real browser, with the built stylesheet: the lit tag's edge and its dot's ring are
  the theme's accent, its fill is the tint of it and the other tag is as usual; with nothing lit both are as usual; with reduce
  motion asked for the colour applies and nothing animates. _(#694, `tools/ui-check-map-lit-end.mjs`)_
- **MAP-429** A floor tapped again while the fade is running starts the fade afresh: the floor just
  left is held at full strength and fades out over the whole 200 ms, not carrying on from where the
  last fade had got to. The two layers are separate elements for each floor, not one reused. _(#597)_
- **MAP-430** In a real browser, with the built stylesheet: the held layer lies over the new one in the
  same box, takes no touch, waits at full strength for the new picture, and then fades 1 to 0 and
  stays at nothing; the new layer is at full strength at every moment (no moment where both are part
  faded); a second tap mid-fade restarts the fade; with reduce motion asked for no layer is held and
  nothing animates; and the pins and labels, which are in neither layer, stay at full strength
  throughout. _(#597, `tools/ui-check-map-crossfade.mjs`)_
- **MAP-466** MAP-437's "drawn" holds for every way the Map draws a floor. A picture drawn as an SVG
  `<image>` (a floor with rooms hidden at the usual spoiler level, cut to its cells) counts as
  drawn once it has loaded or failed, as an `<img>` does; and a floor whose plan is still being
  fetched, which draws nothing until it arrives, is awaited like a plan-drawn floor. A floor that
  has no plan to wait for is not held. _(#698)_
- **MAP-467** A floor tapped again while the first is still awaited holds the last floor that was
  fully drawn, not the one just left, which has nothing drawn yet. A floor that was drawn is held as
  before. _(#698)_
- **MAP-468** The name a boss's pin keeps when no live boss of its fight got one (MAP-366) is
  promised where there is room, and room is made for it: when every side of the pin is taken by
  the ordinary labels, the name ranks after every live boss's label and before the ordinary
  and done ones, and the labels are placed again, so an ordinary label gives way, never the name
  and never a live boss's label (the name shows once, MAP-366). When nothing is taken the pin's side is as it was; when the map has no side at all
  (the edge, or markers all round) it stays unnamed, as nothing is moved for it. _(#657)_
- **MAP-469** A route's tag where it leaves a floor says only where it goes, as every other floor
  tag does ("Up to Floor 3", "Down to Floor 1", "To Floor 2"), its accessible name the same: never
  "· needs a small key". What the route needs is in the route's own line, which says "· needs <what>"
  after its distance as it did (MAP-13). _(#629 item 3)_
- **MAP-457** A live enemy, a live NPC or a landmark may name its own entry in the actor notes
  (`notes`, a key of the file, an sdk field on the enemy, NPC and landmark), for two kinds that
  share a name (two Axe Knights of 32 and 42 HP). Its card draws that entry's facts, and its token
  that entry's picture, not the ones its name's key holds; the name is only the fallback when it
  names none, or names a key the file lacks. Only an enemy or NPC has such facts: `notes` on any
  other kind is ignored. The key is bounded like an id and never empty. The entry shows on that
  pin's card only when the pin itself is shown (a hidden or unseen pin draws none: a plugin that
  names another entry on its own pin reaches no more than its label does). The note it names is
  never sent to the chat. _(#626 item 4)_
- **MAP-632** An enemy or person the game itself calls "?" (MAP-302) is drawn with no picture and no
  icon of the pack's, and its card has no facts, even when it names its entry in the actor notes.
  _(#1346, review)_
- **MAP-635** A mark whose picture didn't come from the PC has its glyph in the picture's place (a
  boss's skull, an enemy's, or a plain dot), never an empty ring. The picture is asked for again as
  a floor's is (MAP-585's waits) while the mark is shown, and drawn when it comes; a mark drawn anew
  asks for it at once. A mark off the screen asks for nothing. _(#1346, review)_


### A plan with heights has no stroke Hybrid draws at every height (#584)

- **MAP-453** The sdk's `strokesAtEveryHeight(drawing)` lists the layers of a drawing with `heights`
  whose stroke Hybrid would draw at every height (MAP-240): a stroked layer that is not marked
  `ground` or `walls`, draws paths, is no cell-areas layer, and is in an ink that is not one the app
  keeps for fills. It lists nothing for a drawing with no `heights`, and a layer in a fill ink
  (`#090d16`, `#131c2e`, `#0a192f`, `#0e1624`, `#1c2a42`, `#13263e`) is never listed. _(#584, the lead:
  Zelda's temples drew every storey's edges at once)_
- **MAP-454** The template's height-shading notes say the one quiet outline goes in a fill's ink, or
  Hybrid draws it at every height, and name the check. _(#584)_
- **MAP-480** When the game a gentle build (MAP-86) is for quits, the build stops resting: a rest
  under way ends within a tenth of a second and no later part is followed by one, whatever was
  still owed (MAP-322). The part being built finishes, and the cog and Settings read as
  for an ordinary build (no "slowly", MAP-320). Only that game's quit does this:
  another game's quit, a build that is not gentle, or one that has ended is left as it is. A
  build already running keeps its one builder thread after the quit: only its rests stop.
  _(#594, the maintainer on 2026-12-25: the build stayed slow after the game closed)_
- **MAP-481** A gentle build whose game quits before its worker has started (the downloads are
  still being fetched) starts as an ordinary one: every builder thread, and no rests. _(#594)_
- **MAP-488** The route bar at the Map's bottom ("Wayfind: ...", its distance and why the way is
  shut) is never wider than the Map: a long reason goes under the name and wraps there, and the
  bar's close button is always on the screen. Where one line fits it stays one line. _(#733, a
  first-time player's look, 2026-12-26: "needs the room cleared of enemies" pushed the close
  button off a 390 px phone)_

### An objective's number in a gold square, on the Map and in Missions

The maintainer, 2026-12-27, on Doom's "Find secret 3 of 4" labels: "'Secret X' where X is either
text or an icon that allows the user to marry it up under the missions tab too ... is it a number
in a square gold background?"

- **MAP-512** A pin that needs an active objective whose label carries a number draws that number
  in a gold square in place of its icon, picture or dot (a way out keeps its door, MAP-516), and the objective's row in Missions
  starts with the same square. The number is read from two exact forms only: "2. Locate the
  hangar" (first in the label) and "Secret 3 of 4" (one word, then the count, and nothing after).
  "Collect 2 of 5 hearts", "Find secret 1 of 4, about 8 m north", "1.5 km" and "Secret 5 of 4"
  give none. A row whose objective has no pin on this map has no square, and keeps its label. A
  pin or a row without a number looks as it did.
- **MAP-513** The pin's square and the row's match: the same number, a square with rounded corners
  (never the round of a pin group's count), the same size, edge and gold, whatever the theme's
  own colours, the number at least 4.5:1 on it.
- **MAP-514** While the Map groups pins (zoomed out), two numbered squares that would lie on each
  other are drawn just far enough apart for both numbers to show, a way out's by the number on its
  door's corner, and a group's count keeps clear of where they are drawn. A pin the spotlight or a
  route marks stays on its own spot, where the line ends, and only the other one moves. Zoomed in,
  and with grouping off, each is on its own spot.
- **MAP-515** The words beside a square don't repeat what it says: the Map's tag and
  the row in Missions read "Secret" or "Locate the hangar", with no number of their own. _(The
  maintainer, 2026-12-27, on "Secret 3" beside a 3: "you also have text with that number again")_
  With no square beside them (what a card says, a banner, a toast, a row with no pin on this map) the
  words keep the number: "Secret 3 of 4". A screen reader hears the
  whole label and the state: "Secret 3 of 4, not found", "Secret 2 of 4, found", and "done" or
  "not done" where the pack has no word of its own.
- **MAP-516** A way out still reads as one: its pin keeps its door, with the square, smaller, on
  the door's corner, clear of the found tick and of every label, and its tag and its name for a screen reader start with "Exit: " unless its words already say "exit".
- **MAP-517** A numbered pin is found, Next, open or shown from Missions in the looks every pin
  has: dimmed with the green tick, Next's round ring, the open pin's white line. The tick
  leaves the number uncovered. A pin the level keeps back as a "?" has no square and no number.
- **MAP-521** A way in or out that names an objective follows that objective as the objective's other pins do: it is drawn only while the objective is in this difficulty, or, while the difficulty is not known, unless its own "hidden when" holds (MAP-47). A way in or out that names no objective is always drawn, and the "ways in and out" switch still hides both.

### An exit that opens a map is named first, and isn't buried (#839)

Played in Termina Field (2026-12-27): its four gates into Clock Town, each of which opens that
place's map, had no name, while three holes that open nothing had theirs, and enemies and their
health bars lay over several gates. The rule is read from the pin's data (an exit whose tap opens a
map, MAP-518), never from a game's name.

- **MAP-558** Where there isn't room for every pin's name, the name of an exit whose tap opens a map
  is placed before the names of the exits that open nothing and of chests and every other mark, and
  after the Next pin's, a spotlit pin's, the bosses' (live, not beaten, or kept, MAP-468) and a
  co-op partner's. A done exit keeps the rank of a done pin (MAP-373).
- **MAP-559** Such an exit is drawn above ordinary enemies and above their health bars, and below
  bosses and the player; where it overlaps an ordinary enemy a tap on the exit opens its map, and
  a bar that lies over such an exit goes under it (`data-under-exit`, set by the label pass), while
  every other bar, a bar that lies over such an exit's name goes under it too, and one that lies over the player too, stays over the player's arrow (MAP-302),
  the marking made after the labels are placed; a boss is raised over it only where its marker lies
  over the exit (`data-over-exit`), no boss anywhere else (MAP-375); a Next pin that is such an exit
  keeps the Next pin's place in the stack; a tap takes the exit instead of the nearer ordinary enemy
  only on the exit's own drawn marker, not the pin's padded box or the whole 44 px area; its name is placed clear of ordinary enemies' markers and health bars when any side is, and over them only when none is; its name may lie over an ordinary enemy's marker (it is drawn above it), though never over
  another pin that is not an ordinary enemy.
- **MAP-560** It reads as different at a glance from an exit or a mark that opens nothing by more
  than colour: its marker is larger and carries a small arrow badge.
- **MAP-561** Where its name has no room on any side, the shorter name is tried before it is
  hidden: the place without "Exit to " (`data-label-form="short"`, as a floor tag drops its "To ").
  A name with no "Exit to " has no shorter form.
- **MAP-562** On a map shaped like Termina Field (a ring of four gates that open maps, eight holes
  that open nothing and thirty enemies), at 390 x 844 and 820 x 1180, every gate is named (the
  long name or the shorter one), no gate lies under an enemy or its bar, and each gate's tap
  opens its place. `tools/ui-check-exit-names.mjs` measures it in a browser; its judge
  (`tools/ui-check-exit-names-judge.mjs`) fails on measurements where a gate is unnamed, buried or
  not opening, and is tested offline on made-up measurements.
- **MAP-563** Where neither the whole name nor the shorter one has a side clear, the name is tried
  on two lines (the place broken between its words, "West" over "Clock Town", `data-label-form="lines"`,
  as Next's label has); where no side is clear in any form it may lie over ordinary enemies' markers
  and health bars (never over another gate), and last of all over marks that open nothing, never over
  a chest or any other pin. The order of `labelPriority` and the placement are tested on a map of
  that shape: with room for only four names, the four gates take them, and the placement is run in
  node on the geometry of `tools/ui-check-exit-names-fixture.mjs` (390 x 844 and 820 x 1180) and on
  gates 44 to 88 px apart, so all four are named without a browser (MAP-562).

- **MAP-570** The WebKit and Chromium pinch check (`tools/ui-check-map-pinch.mjs`, MAP-564 to
  MAP-569) fails in a full demo run when, in either engine at either size, no game's Map had a picture of the
  ground that the pinch zoomed: a floor drawn as an outline or from its mesh has none, and the
  check would pass on nothing. A run over some games only is excused. Where the first floor has
  no picture it looks at the last floor. A picture that is already flat at rest (the biggest
  share of one colour at `FLAT_SHARE` or more, before any pinch) fails with a message of its own,
  so no blank frame is excused; and what hides the things over the map for a sample is put back
  even when the screenshot throws. _(#841 follow-up, the lead, 2026-12-27; #884)_
- **MAP-571** The demo's Woodfall Temple (Majora's Mask, made-up floors) has a Render picture on its
  last floor: a 64 x 64 PNG of a made-up pattern written by `tools/make-demo-render.mjs`, checked in
  with the demo's other made-up maps, listed in its `assets-manifest.json` with `imageExt` png, and
  derived from no game (`.claude/rules/data-licensing.md`), so the run has a floor with a picture
  to pinch. _(#841 follow-up)_

## A floor painted from an angle (#829)

- **MAP-544** A floor may carry `camera`, twelve numbers (a 3x4 matrix, row by row): a world point
  `(x, y, z)` is at `u = pu / w`, `v = pv / w` of `[pu, pv, w] = camera * [x, y, z, 1]`, in the floor's
  `viewBox` units, and it is used instead of `affine` to place anything on that floor. A floor
  without `camera` places everything exactly as before.
- **MAP-545** The heading on such a floor is the direction on the picture, worked out exactly: the
  facing in the game's units (`headingSign`, `headingOffsetDeg`, the affine's inverse) carried through
  the camera's derivative at the player's own point, with no "a little ahead" length.
- **MAP-546** A tap or a dropped note on such a floor is where the line through that pixel meets the
  plane `y =` the player's own height (0 with none); where the line doesn't meet it in front of the
  camera, no note is dropped.
- **MAP-547** Tilt and rotation are off on such a floor, and the floor change treats it as `apart`.
- **MAP-548** A step's picture marks its place through the same function as the Map.
- **MAP-549** A place behind the camera is not drawn; one past the edge is kept just inside the
  floor's own `viewBox` (MAP-494), not the place's. It is kept at least half a pin in (3.5% of the
  floor's width, on both axes), so a pin at the side of a phone is not cut by the screen.
- **MAP-550** Distances, "Here", the nudge and the chat stay in the game's units on such a floor.
- **MAP-551** The sdk's change note names `camera` and what an older core does with it (draws the
  floor by `affine`).
- **MAP-552** The route arrow points along the picture on a floor of any shape: its angle is that of
  the picture's own across-and-up difference between the player and the next turn, 0 up and
  clockwise, with no division by the floor's width or height. _(#829, the lead's look at the
  real maps: 24 degrees off in Arni Village; an old fault on every non-square floor)_
- **MAP-564** While the Map is zoomed, the ground is never blank. The picture of the ground (Render,
  Hybrid, a floor drawn from a render with cells hidden, the raw picture) has the same picture
  beneath it, the stand-in, painted all the time at one fixed layout size (twice the whole map,
  MAP-569) and stretched by CSS to the live zoom: soft, but there when a phone's browser throws the
  drawn picture away to draw it again at the new size (#841, the maintainer, 2026-12-27: "why not
  just zoom in the pixelated data until its loaded in at higher resolution"). It is seen by
  opacity (near 0 when settled so no soft edge shows round the real picture, 1 while a zoom is
  under way), never by display or visibility, so a pinch changes only its transform and the browser
  has laid it out and painted it already, as a new floor or picture is shown. Its layout size is
  the same before, during and after a pinch. A floor drawn from its mesh has none: its canvas keeps
  its own drawing.
- **MAP-565** The stand-in is seen from the first frame the zoom changes and stays through the whole
  pinch, and for as long after as the sharp picture takes to be drawn: it goes only when the ground
  is loaded, decoded and two frames on, after a quiet moment (120 ms) with no new zoom (so
  at the camera's limit, where the zoom has stopped, it may go while the fingers still spread; the
  pinch check holds it for every frame in which the zoom still changed). A sharp
  picture for a zoom the pinch has left changes nothing. Panning alone changes no size and shows
  none.
- **MAP-566** The sharp picture takes the stand-in's place with no flash or jump: it is the same
  place and size, over it, and the stand-in is seen no more from under it. The stand-in follows the
  camera's zoom, not the last sharp one, so there is nothing to catch up.
- **MAP-567** The stand-in is the same picture cut the same way as the real one: a room the spoiler
  level hides (a cell not shown, MAP-19, MAP-27) is hidden in it too, at every level, and fog is
  drawn in it as in the picture. It never shows what the picture does not.
- **MAP-568** Lines, pins, names and the player stay sharp and on their places throughout: they are
  not in the stand-in, they are laid out at the real size each frame as before. The stand-in holds
  the ground and nothing else, and takes no taps: for a floor hiding rooms it is the cut picture
  alone, with no fog or shapes drawn a second time. The ground with its stand-in is one stacking
  context, so the picture stays under the Hybrid lines, the heights and the trail drawn after it.
- **MAP-569** The stand-in costs memory only for one more layer of the ground at one fixed size: it
  is the same address, so the browser fetches and decodes the picture once and both show that one
  bitmap, and `will-change: transform` keeps it from being drawn again at every size. Its layer is
  twice the whole map (about 1.3 million device pixels for the whole map on a 390 px phone at 3x,
  four times that at 2x), or the whole map where twice would pass a budget of 25 million device
  pixels (about 100 MB drawn, `STAND_IN_MAX_LAYER_PIXELS`), and there is none where even the whole
  map passes it. It changes with the map's size or the screen's, never in a pinch. _(#841)_
- **MAP-578** While the PC builds another game's maps, the empty Map of a game with none built says so
  in a line under its own words, naming the game being built and that this game's can be built
  once that ends ("Maps for Ocarina of Time are being built on your PC, one game at a time: this
  game's can be built when that finishes."), so a second game is never left with "none are built
  yet" and no reason. The PC builds one game at a time (`startJob` refuses a second, and one game
  launched meanwhile waits, MAP-86); the line promises nothing automatic. Said only for a game that
  builds maps and has none, never for a game whose own build runs (MAP-45), and not once the other
  build has ended. (#1000, Majora's Mask beside Ocarina of Time's build, 29 Dec.)
- **MAP-585** A floor's picture that is a mesh (Silent Hill's paper maps, Doom, Metroid Prime, any
  tilted map) and didn't come from the PC is asked for again, after 1, 2, 4 and 8 s and then every
  15 s while the floor is shown, and drawn when it comes. A file that came and is damaged is not
  asked for again. However many parts of the Map ask at once, one request and one picture are loaded.
  One lost request used to leave the floor empty until the player changed floor.
  _(the maintainer, 2026-12-29, Silent Hill on an iPad: "still nothing rendered or outline")_
- **MAP-586** While the picture the Map should be showing can't be drawn, the Map says why, over its
  bottom tools: "This map's picture couldn't be loaded from the PC. Trying again.", or that it
  can't be read and to rebuild (a damaged file alone, never an error while drawing). Never in Outline, which draws no picture, and gone once it draws.
- **MAP-587** When the device takes the Map's graphics context back (asleep, in the background, short
  of memory), the Map draws again on a new canvas once the page is seen. A device that gives no
  context, or takes back three within 30 s, shows the plan, and the Map says "This device can't draw
  this map's picture right now." with a Retry.
- **MAP-588** A plan that is one plain box and nothing else (no line, no heights) is no outline: a
  floor with a picture and such a plan has Render alone, as MAP-218's has, and a saved Outline shows
  Render there, as does one that opens in Outline (MAP-591). Silent Hill's sheets, in Outline, were an
  empty grey rectangle.
- **MAP-589** When the PC doesn't answer for a game's registry files, its built maps or the list of
  their pictures, they are asked for again at MAP-585's pace until it does, and the app says the
  maps couldn't be loaded meanwhile. A re-sync that isn't answered keeps the pictures already known.
- **MAP-594** A floor's painted picture, and its drawing (the plan), that the PC didn't give are asked
  for again at MAP-585's pace and drawn when they come; a drawing that isn't there (404) is not. A
  painted picture that failed is said as MAP-586's is, and a floor that hides rooms and has no
  drawing to cut by says "This map couldn't be loaded from the PC." instead of standing empty.

### A picture of another shape than the outline (Hollow Knight's own map drawings)

A game's own drawing of its rooms isn't the shape of the rooms' real ground, so a picture cut to the
outline would lose its lines, and in places it lies apart from where the player stands.

- **MAP-590** Where a drawing has a `cellAreas` area for a cell its layer names a condition for
  (`exploredWhen`, `secretWhen`, `drawnWhen`), the picture and its fog (MAP-27) are cut to that area and
  not to the shapes the Outline draws of the cell. A cell with no area is cut as before. An area of a
  cell the layer names no condition for cuts nothing and uncovers nothing: it is there for a list's
  marks (MAP-29), as Castlevania: Symphony of the Night's are, whose Map doesn't change.
- **MAP-591** A map layer may say it opens in Outline (`opensAs: 'outline'`). With a picture, it opens there
  whatever mode was picked on other maps, and the switch still offers every mode it has. A layer that says
  nothing opens as before (MAP-212). _(the maintainer, 2026-12-29, of Hollow Knight: the game's own drawings
  first, except in Dirtmouth and Howling Cliffs, with Render still there to switch to)_
- **MAP-592** The pick on maps that open in Outline is kept apart from the general one, by the bottom button
  and Map Options alike: none until the player picks there, then it holds on every such map and
  after a reload. Neither pick changes the other.
- **MAP-593** `opensAs` takes `outline` alone; the registry refuses any other value.
- **MAP-595** A floor the Map is holding for `hysteresisMs` is held only if it is one of this map's floors: a floor the map doesn't have (left from another place) is replaced at once by the one the player's room and height give. _(#1114)_
- **MAP-596** A floor change the hold put off is made when the hold ends, though the player has stood still since (no new room or height): the Map doesn't stay on the old floor until they move. _(#1114)_
- **MAP-598** A floor whose mesh is only a picture lying flat (rectangles of its picture, untinted, not
  repeated, no higher than 1% of their width: Silent Hill's paper maps and the marks on them) is drawn
  with ordinary images, however it is turned, and never by the device's 3D graphics. It can't be tilted
  (MAP-647). It shows with 3D graphics refused, and its marks come and go by the cells they
  name as before, and pieces that meet show no gap. No 3D canvas is made until the mesh has been read:
  while the PC doesn't give it, the Map says MAP-586's words, never that the device can't draw, and
  nothing about the device while the sheet is still being read, even when another floor's 3D was refused (#1165). _(the maintainer, 2026-12-30,
  Silent Hill on an iPad: "nothing rendered other than waypoint")_
- **MAP-599** A mesh drawn in 3D is drawn again on the frame after it loads, when the page is seen again
  and once its size on the screen has settled: a browser may drop a drawn frame without a word, and nothing else
  redraws a Map whose player stands still.
- **MAP-600** A device that gives no context, refuses the shader or the picture, or reports an error on
  the first frame gets MAP-587's words and Retry over the plan, never a blank canvas, and the PC is told
  which it was (REPORTS-56). A refused picture or an error while drawing is that floor's alone: another
  floor or game is still drawn in 3D. No context, no shader and contexts taken back are the device's,
  for every floor until Retry. The card is asked once a load, not each frame.
- **MAP-601** Follow, tapped while the Map shows another floor than the player's (picked by hand, by a
  tag or by "Show on map"), shows the player's own floor again, with Follow on afterwards: lit
  already, it stays lit. On the player's own floor it turns on and off as before. _(2026-12-30: Follow
  lit up over a floor the player wasn't on, and only the floor's own button led back)_
- **MAP-602** A route or nudge another screen set draws its line and its banner here and moves
  neither the floor nor the camera, whether the Map is open when it comes or opened later; the
  banner's tap goes to it. The screen that asked moves as before (MAP-13), and the PC telling it of its
  own route changes nothing on it. _(2026-12-30: "Show on map" on a phone moved the iPad beside it to a
  floor the player wasn't on; ITEMS-51 already said it keeps the player's floor)_

### Close pictures of a floor's rooms (Hollow Knight's real rooms, zoomed in; #1152)

A layer may give each of its cells a close picture, drawn in the place of the cell's flat drawing once
the Map is zoomed in. One picture of a floor would be hundreds of megabytes decoded, so there is one
for each room, loaded as it comes into view and held to a budget. Part 1 is the sdk's field and the
one pure choice of what to draw, load and drop; the drawing of it on the Map is not built yet.

- **MAP-603** A map layer may carry `closeUp`: `from` (the Map's zoom from which the pictures are drawn) and
  `cells`, a record by cell id of a `box` (x, y, width, height in the floor's viewBox units) and 1 to 3
  `images` (`id`, own `width` and `height` in pixels). A layer without it reads and is drawn as before,
  and a shared floor may carry it. _(sdk NEXT: an older core drops the field)_
- **MAP-604** The registry refuses a `closeUp` whose `from` is not over 1 or is over 6, a cell id that is not
  one, a cell with no image or more than 3, images not in rising size, a box with no width or height, and
  a box outside its floor's viewBox (the floor's own, else its place's).
- **MAP-605** `builtAssetProblems` names a close picture's id that no asset of the game builds as an image
  for the map, and one built at another size than the layer says; a picture not built yet is never a
  fault of the writer.
- **MAP-606** The choice of what to draw is one pure function (`closeUpPlan`). A picture is drawn when the
  zoom is `from` or more, and stays drawn until it is under 0.9 x `from`. In Outline, and on a map
  tilted or turned, nothing is drawn, loaded or held. Between 0.9 x `from` and `from` what is held stays drawn and nothing new is asked for.
- **MAP-607** Only a cell the cell view says is `shown` is in any list of the plan, the load list too:
  a cell in fog, held back, secret or not drawn is never asked for.
- **MAP-608** Only the pictures whose box touches the part on the screen, or half a screen round it, are
  loaded, the nearest to the middle first, at most 4 at a time.
- **MAP-609** The size is the smallest image with at least 0.75 of the device pixels the box covers, else
  the biggest. A zoom that settles on another size loads that one and keeps what is drawn until it is
  decoded.
- **MAP-610** What is held, on the screen or not, never passes 64 MB (width x height x 4). Before loading
  past it, the pictures out of view, the ring round the screen too, go first, the furthest first, and a
  load in the ring never takes the place of one in view or of a nearer one; when those in view do not fit alone, the biggest take
  their smaller image, and a room that still does not fit keeps its flat drawing.
- **MAP-611** A zoom back out under the line, a change of floor, or a mode that draws none drops all.
- **MAP-612** While zooming the plan loads nothing and changes no size: what is held stays.
- **MAP-628** The loader never plans from a frame older than the camera: a decode, a retry that falls due
  or a flush asks the camera for the Map as it is that instant (zoom, and whether a zoom is under way)
  before it plans, so a retry due between a camera change and the next frame asks for nothing while the
  zoom moves (MAP-612). _(#1287: the close-pictures check failed now and then in WebKit at iPad size)_
- **MAP-613** An id the build has not listed is not asked for. One that is listed and failed is asked for
  again at MAP-585's pace (`retryDelayMs`), never sooner. A chosen size that is not built leaves its room
  flat, however small a size is built, and takes no part of the budget.
- **MAP-614** The Map draws what the plan says to draw: a close picture is drawn over its cell only once it
  is decoded, fading in over about 150 ms (none with reduced motion). The flat drawing of that cell stays
  until the picture has faded in and is then cut away, so no moment has a room with neither drawing. A
  size that replaces a picture already covering its room takes over at once: the flat drawing stays cut and
  there is no second fade.
- **MAP-615** A close picture is asked for only because the plan's load list names it: no request names
  the picture of a cell that is held back, in fog, not drawn, or whose id the build has not listed. A
  picture of a cell that opens while the Map is up is asked for then, and a build that adds one needs no reload.
- **MAP-616** A dropped picture is out of the page and its `src` cleared. A change of floor, game or mode,
  or a zoom back out under the line, drops all within a second, and nothing runs on a timer after the Map is left.
- **MAP-617** A close picture that does not come is asked for again at MAP-585's pace, the flat drawing
  staying, with no message. A retry timer that fires a little before the clock says the ask is due is set
  again for the rest, so the room is not left flat.
- **MAP-618** In Hybrid the close pictures lie under the lines; in Outline none is drawn; a tilted or turned
  map keeps its flat drawing.
- **MAP-619** A layer without `closeUp` makes the same page as before, and pins, dots, names, the arrow,
  taps and the pieces of a map on Next and step cards are as they were.
- **MAP-620** The offline demo has a floor of made-up rooms with close pictures, and a check in Chromium and
  WebKit, at a phone's and an iPad's size, zooms in, pans to the far side and back and zooms out: pictures
  are asked for only for the shown rooms, all go within a second of the zoom out, what is held stays under
  the budget, no frame has a room with neither drawing, and Outline draws none. Each ask is judged where
  the page makes it (not under the layer's `from`, not while zooming); after the zoom out and after a
  change of floor no picture the page made still holds its `src`, one still decoding included; and when the
  first request for one picture is lost, a retry under its own address follows and the room is drawn.

### Where each room lies on a floor (#1169)

A game may report where the player is as a room's number and a spot in that room's own units, and keep
where the room lies on the page in a map file it loads only on its own map screen. The player's disc
holds that table, so the plugin's build fills it in on the player's PC and it is never committed.

- **MAP-621** A map layer may carry `roomShift`: a record by room number (a key of `rooms`, as a whole
  number written out) of `[x, z]`, how far that room is moved, in the room's own units (as the position's `x` and `z`:
  the first is added to a spot's x, the second to its z), before the floor's own affine is applied. A layer
  without it reads as before, and a shared floor may carry it. _(sdk NEXT: an older core drops the field,
  and would then draw the arrow in the wrong place, so a plugin that uses it asks for that sdk by `minSdk`)_
- **MAP-622** The registry refuses a `roomShift` key that is not a whole number, a shift that is not two
  finite numbers, and, where the floor's rooms are known (a manifest), a key that is not one of its `rooms`.
- **MAP-623** On a floor with `roomShift`, a position that names its room has its spot moved by that room's
  `[x, z]` first and is then placed by the floor's one scale and shift as any spot is: two rooms with
  different shifts and the same spot lie apart by the difference of the shifts, times the floor's scale. Both
  projections do it, flat and tilted. A tap on the map cannot know the room, so the inverse (a tap to a
  world point) never undoes a shift.
- **MAP-624** On a floor with `roomShift`, what the game gives in a room's own units (the player's arrow
  and trail, the route's arrow, live enemies and people, partners) is not drawn when its room is not in
  the table or it names none: never one in the wrong place. Pins, notes, place names and route points are
  placed by the world as they were and are never shifted (a pin names a cell, not a room). The floor and the
  player's room are still chosen by the room number, whether or not that room has a shift. The player's
  spot moved by their room's shift is a point in the world the pins are in, and it is the one every
  route start, distance, bearing, note and AI prompt takes: the Map's readout and arrow, a route from the
  player (the Map's, a chip's, the AI's), the nudge card's metres, a spot card's "metres from you", a note
  on the player, the prompt's player coordinates, and which pin or thing is nearest. Where the player's
  room is not in the table (or none is named) they have no such point: a route has no Start, no
  distance or bearing is given, and the prompt gives no player coordinates. A floor without `roomShift`
  is drawn and measured exactly as before.
- **MAP-625** On a floor with `roomShift`, a person the game lists (the AI's MAP_LANDMARKS) is placed by their
  own room like the player: their spot moved by that room's shift, given as a world point and ordered by how
  near it is to the player's world point. A person whose room is not in the table (or none) has no coordinates
  and comes after all the others. A floor without `roomShift` gives and orders them as before. (#1213)
- **MAP-626** "Add note on me" is offered only on the floor the player's room is on when either that floor or
  the one shown has `roomShift`; with another floor shown there the note opens at the view's centre. (Decided
  in the code: a spot in a room's units has no meaning on another floor, and a note belongs where the player
  is, so it is not projected through the player's floor onto the shown one.) Floors without `roomShift` act
  as before. (#1213)
- **MAP-627** Where a place has more than one floor and the Map lists only one (the others wait to be
  found), the corner says the place and the floor shown, as text and not a button: "Laboratory, B4",
  the floor named as its button would be. It says nothing of how many floors wait. A floor with no
  name leaves the corner as the place's name. A place with one floor reads as before (MAP-06, MAP-09),
  and with several listed floors the buttons are there as before. No name is said twice: a floor named
  as its place, or beginning with it, is said once, and a place whose name begins with the floor's (as a
  whole word) says the place alone. _(#1144, Resident Evil 2's
  laboratory on an iPad: the corner said "LABORATORY" while Next said "B4")_
- **MAP-630** A flat sheet (MAP-598) that is turned is drawn whole: what leaves the box it filled when
  flat is cut by the Map's own edge and by nothing before it. Beyond the paper's edge is the bare Map: no
  other piece of its picture and no mark the game hasn't drawn yet. _(found on Super Metroid, 2026-12-31:
  turned with two fingers, its outer rooms were missing and their pins stood on nothing)_
- **MAP-631** A floor drawn in 3D that is turned is drawn whole, as a flat sheet is (MAP-630): what leaves the
  box it filled when it lay straight is cut by the Map's own edge and by nothing before it, at a phone's and
  an iPad's size. A map that isn't turned draws on the canvas it had, so the old iPad pays for the larger one
  only while a map is turned. The larger canvas is sized in percentages of the box, so a box that changes (the iPad
  turned on its side, a panel opened beside the Map) takes the canvas with it with no new turn; at the 2048 px cap a
  turned map on an iPad is drawn a little softer than a straight one. _(found on Silent Hill's school floor, 2026-12-31, #1331)_
- **MAP-633** Before the player has chosen a level (MAP-43), a floor opens at the first of the five where its
  ordinary room (the middle one of its rooms' shorter sides) is at least 40 px wide, or at the last where
  none is, centred on the player with Follow on. It opens whole where its rooms read already, where its
  drawing names no rooms, or where the player has no spot on it (none sent, a shared floor, past its
  edge, outside the picture of one painted from an angle). Its rooms are the cells its `exploredWhen` names, with any its
  `secretWhen` adds; a floor with cells in `secretWhen` alone names none. _(The maintainer, 2026-12-31:
  "metroid starts out way too far". Crateria on an iPad drew a room 22 px wide, on a phone 7 px.)_
  - Each floor and place the player comes onto opens anew, once its drawing is read and they have a spot on
    it. What they or another screen did to the view on that floor before then (a zoom, a drag, a route, a
    "Show on map", cells asked for) stays. The page turned on its side, or a tenth wider or narrower, opens
    the floor again where nobody has changed the view; less height alone (a browser's bar, a keyboard)
    moves nothing.
  - Follow, pressed on the whole map, goes to the level the floor opens at, or to 2 times on one that opens
    whole; pressed closer in, it keeps the zoom. It stays on over floors, places and tabs. Follow the Map put on
    itself (opening close, the zoom button, coming back from another place's map or a shared floor) is no press of
    theirs: the next floor has it on only if it opens close.
  - Once the player presses Follow off, floors open centred on them with Follow off, until they press it
    again, tap the zoom button on the whole map or open their own place again from another's (MAP-499).
    Another game, or Mabel's page loaded again, forgets a press of Follow. A drag ends Follow: the
    next floor has it on only if it opens close.
- **MAP-634** By hand (pinch, wheel, keys) a floor zooms as close as the last level, 8 times, on every screen: a
  phone and an iPad either way up, a laptop and a TV. The readout is a whole number, so a level reached by the
  button reads as it is, and a pinch between two as the nearer. _(The maintainer, 2027-01-01: "just use whole
  numbers though, not 7.8x, just 8x".)_
- **MAP-637** (#1409) A way out may name the floor it leads to, `opensFloor` (a floor id, optional): a floor of the place in
  `opensPlace`, or with none of the place the way out is on. A way out without it reads and draws as before.
- **MAP-638** A floor that `opensFloor` names is looked up when the map is read, like `opensPlace` (MAP-491): one the
  place does not have (its own floors and the shared floors offered there) fails, and the words name the pin, the floor
  and the place. On a shared floor with no `opensPlace` every place that offers it must have the floor.
- **MAP-639** Tapping a way out that names a floor of the place the Map shows shows that floor, with no card, under the
  rules of MAP-518 (the level draws it by name, and the floor is not held back); a long press or a right click opens its
  card. A way out that names the floor already shown keeps its card. With `opensPlace` naming another place, the tap opens
  that place on that floor, in place of the floor MAP-574 would choose. A floor the level holds back is not opened this way either, in another place or here: the place opens on the floor it would choose itself (as long as another floor can be opened).
- **MAP-640** On the floor a tap on such a way out shows, every way out there that names the floor just left lights for
  1.5 s, as MAP-519 does for a place: only a pin the level draws counts, and it lights once.
- **MAP-641** A way out's `opensFloor` makes no route and no floor tag: the routes Next and a route's steps draw are
  those of a pack without it.
- **MAP-642** The support feature "Tap a stair to change floor" (`map.stairLinks`) counts `landmark.opensFloor` among the
  fields that make it, so a game whose ways between floors are ways out with `opensFloor` has it.

- **MAP-643** A way to another floor that the walk data links and a pin drawn by name on the same floor also marks (an exit
  whose `opensFloor` names the floor the link leads to, and whose `cell` is the link's `cell`) has no floor tag of its own.
  Where either names no cell, both stay: no guess by distance. The link leaves before ways close together are made one, so
  a plain door to the same floor keeps its tag. With the pin held back ("?") or filtered out, the tag is there; the route's
  own tag stays and the route goes on using the link. _(#1421)_

- **MAP-644** A game's registry data is accepted only when each of its shared floors (`sharedLayers`) names a file of
  the game's own `maps/` folder, as `games/<gameId>/maps/<file>.svg`, the rule a place's floor already has. A name that is
  anything else (a file it lacks, another game's file, an address with a scheme, `//host/…`, a backslash form, a leading
  slash, dot segments, plain or encoded) is refused in the same words: "shared layer <id> names <name>, which isn't in
  its maps/".

- **MAP-645** The page asks for a floor's drawing only from its own address. A drawing address (a place's floor or a shared
  one, in the Map and in a step's picture) that resolves, against where the page is, to another origin (`//host/…`,
  `/\host/…`, `http:`, `https:`, `data:`, `javascript:`, `file:`) is treated as a drawing the PC does not have: nothing is
  asked of the other origin, the floor draws no picture and nothing crashes.

- **MAP-646** A shared floor that a plugin's asset code outputs names only a drawing built by an asset of the same run
  (`maps/<id>.svg`); an address with a scheme, `//host/…`, a backslash form, a leading slash or dot segments, plain or
  encoded, names none and fails that asset with nothing of it written.
- **MAP-647** (#1451) A floor whose mesh is a flat sheet (MAP-598) has no Tilt: no button, and two fingers or the
  mouse don't tilt it. Turning it works as on any map, with North to put it back. _(the maintainer, 2027-01-01:
  "why does super metroid have a 'tilt' on the map")_
  - It is read from the mesh itself, in Outline too; no game says it. A floor with any real height keeps Tilt. One
    with a painted picture has Tilt without its mesh being read, which happens only once it is tilted.
  - The button never comes only to go: on a game's first floor it waits until the mesh is read, and on the next
    ones it stays as it was on the floor before until theirs is. A view tilted meanwhile is laid flat.
- **MAP-648** (#1379) Focus never scrolls the Map's own box. Tab to a pin that is off the screen leaves the Map, its pins
  and its buttons where they are: the box clips what lies outside it (`overflow: clip`, which no focus or
  `scrollIntoView` can scroll) and is not a scroll container, so nothing sideways is left to put back. Moving the view
  to a pin stays with "Show on map" and the Map's own pan. Safari before 16 does not know `clip` and keeps `hidden` (the browser check lets in 15.4, BROWSER-09): the fault stays there, and nothing is clipped wrongly.
- **MAP-649** The words a note of the player's own offers at a tap fit any game: "Locked", "Come back", "Can't reach
  yet" and "Need an item". Its empty field names no one game's things either. _(the lead, 2027-01-01)_
- **MAP-650** Turning or tilting the Map with two fingers keeps what is between them where it is, as a pinch does, at
  every level past the whole map and anywhere on the floor, its corners too, flat or in 3D. Turned with the North or
  Tilt button or with the mouse, what is in the middle of the page stays there. _(Found in an iPad's engine, 2027-01-01:
  at 8 times the map turned about its drawing's middle, far off the page, and the place looked at was gone.)_
  - The floor's edge still holds the map as far in as it does when dragged, measured on the floor as it is turned; a
    place on the page never leaves the page by it. The whole map turns about its own middle and stays there.
  - With Follow on, the player's arrow stays where it is on the page as the map turns about it, and Follow keeps it in
    the middle, but where the floor's edge holds the map: there the arrow moves on the page, on its own spot of the
    floor.
  - The player's arrow, a partner, a live enemy or person, a note and a group of pins turn with the map, each on its
    spot of the floor, in the corners too. One past the floor's picture is drawn at the edge of the floor as it is turned.
  - A floor that lays a tilted map flat, or a turned one straight, keeps the place in the middle of the page.
  - On a tilted map the spot is the one at the height the map turns about. A place above or below it moves by a part
    of its height.
- **MAP-651** A build part that names no place (MAP-51) counts as building the place whose id is its own, at the
  start of a build and when the player moves while it runs (MAP-330). A part that names any builds those and no
  other, whatever its id. An id counts only when it is the place's, letter for letter: a part that builds two
  places under a name of its own, or whose id only holds a place's, says nothing by it and keeps its listed
  order, as does one that names none and isn't a place. So in a game whose outlines name nothing and whose
  pictures do, both of the player's place come first, in their listed order. _(#1521: 24 Nintendo 64 games and
  Perfect Dark's outlines, while the website says "the place you're in comes first")_
- **MAP-653** A build that has ended, in any way (done, cancelled or failed), keeps its times in a file of its
  own beside the maps, `.last-run-times.json`, on the PC only: when the run began, how long after that its
  first place landed, how long after that the player's own place landed (none when no game was running, or
  when that place was not built by this run), and how many builders worked. The run's clock starts at the
  first line of the run, so the listing of the parts and the reading of the inputs are in the wait; what
  comes before the run (a download, starting the worker) is not. The times are counted on the monotonic
  clock, which on Linux leaves out the time the PC sleeps and on Windows counts it, as far as we know; the
  start is a time of day. A run that has parts to build takes the earlier file away as it begins, so a run
  that is cut short or throws leaves none rather than an earlier run's; a run with nothing to build leaves
  the last good one. A file that cannot be written does not change how the run ended.
  _(#1551: how long a new player waits from Build to the place they are in being drawn was not recorded)_
- **MAP-654** The run's times are never put in `.last-build.json`: that file keeps exactly the keys it had, so
  an older Mabel reads it as before (`.claude/rules/security-design.md`, "A file an older Mabel reads").
- **MAP-655** A place counts as the player's own when the run was told it at its start, or when the player
  entered it while the run went on (MAP-330); it lands when a part that builds it is stored. A place whose part
  an earlier run stored, and this one kept as up to date, lands nothing and leaves that time empty; so does a
  place that landed before the player walked into it.
- **MAP-656** `/local-assets/` answers 404 for any file or folder whose name begins with a dot, so the times
  (and the build record and stamps beside them) are never sent to a device.
- **MAP-658** At "Where to go next" and "Everything", two places are joined to the player's by a **way by exits**:
  the place of Next's step, and a place the Map was opened on (MAP-660). The way is the shortest chain of exits
  from the player's place, by their `opensPlace`; of two as short, the one whose exits are listed first. An exit
  its plugin holds back (its `revealWhen`, or a pin rule's, not met or not read) or says is not there
  (`hiddenWhen`, or a pin rule's) is in no way. An exit that names only an `area` may end a way and is never passed through, for
  the parts of such a place may not join. Each place on a way opens (MAP-499). Its name is told, reached or not,
  at "Where to go next" and "Everything": on each exit to it and, once it is opened, on its tab. Such an exit
  shows its own context line too, where that line names nothing unseen (SPOILERS-19). Nothing else there
  changes: its other pins and exits stay as the level keeps them, and an exit whose words name something else
  unseen stays "?". With no such chain nothing changes. At "Only what I've found" there is no way at all: no
  place opens and no name is told by it. A pin rule tied to one place (`at`) is asked with the place the exit is
  in, not the player's. _(#1586; the maintainer, playing Majora's Mask: at the ranch "the exit to overworld/other-maps did
  not work")_
- **MAP-659** On a map of a place on a way by exits, the exit to the next place towards Next has Next's ring and
  words (MAP-502), and the exit to the place before it, towards the player, has the white ring of
  `is-here-pin` and reads "<name>, the way back to you". Following the white rings ends on the player's own map.
  The Map's "Next mark" switched off (MAP-425) takes away Next's ring alone: the ways stay open, and the
  white rings stay. _(#1586; `tools/ui-check-way-back.mjs`, in Chromium and WebKit, at a phone and an iPad)_
- **MAP-660** "Show on map" for any mission's pin gives the place it opens a way by exits, as Next's has. The way
  stays while the player goes on by exits from that place, and over a reload, until they are back on their own
  map. Only Next's own way is marked as Next's. _(#1586)_
- **MAP-661** The card of a pin with no words of its own names the place the Map shows ("Exit in Romani Ranch."),
  not the one the player is in. _(#1587)_
