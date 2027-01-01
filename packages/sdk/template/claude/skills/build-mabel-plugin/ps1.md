# PlayStation

Read for a PS1 game. Its build ids are in `addresses.md`.

## Pitfalls seen in real plugins: PlayStation

- **People from the stage's own entity layout, not from a guide's screenshot.** A PS1 stage overlay lists each room's entities (`LayoutEntity`: x, y, id, slot,
  params); the id is the `EntityUpdates` table index plus one, so compute it: the decomp's comments count from 0 in some stages and from 1 in others. A header
  without a layout pointer (SotN's Castle Center) has its table where the build's splat config names it; a boss overlay's room header gives a scene's room. Expect the count the game has, inside the zone's rooms,
  and fail the asset otherwise: a params filter left out found the Ferryman twice as often. Name a person once the game's own met flag is set (mabelguide-ps1
  SOTN-19, 2026-12-17). Names over a whole map are `poi` pins with the area as `area`, so they wait for it like its pins.
  Every reader of that layout (people, relics, pickups) takes the same table lookup, and a room that lists entities with no table found throws: SotN's relic
  pins skipped eleven stages silently. An item can sit inside another entity (a glass case), so a gated disc test lists what in play has no placement, and
  names why each (SOTN-36).
- **Run the game's own routine off the disc when a formula or a place is unclear** (mabelguide-ps1's
  `plugin/psx-cpu.ts`). An entity's own code can stand it elsewhere than its layout record does
  (Symphony of the Night's Castle Keep lift, SOTN-55, 2026-12-25).
- **Draw what a room sets up at each of its ways in on every screen of it,** and look at the joins: an
  object that draws one screen at a time stops short of the next, so take the rows between from the
  screen half way (SOTN-78, SOTN-79, 2026-12-25).
- **A comparison with the game's screen that skips poor matches must also list the rooms that never
  matched.** Otherwise a room drawn wrong everywhere reads as one no recording visited (Legend of
  Mana's drawn scenes, 2026-12-25).
- **A port of an older console's game may keep the old addresses:** look at what its helpers are called with. Final Fantasy IV's take the Super Nintendo's,
  so one helper's answer placed every value, and the older game's documented memory held (2026-12-31).
- **Count a documented file layout against the disc before writing its fixtures.** A made-up fixture
  repeats the document's mistake and passes. Final Fantasy VII's wiki had the ground's tile runs in the
  wrong order and left out what 0 texts means and the 4-bit tiles; a sweep of every file, collecting what
  failed, found each in minutes (mabelguide-ps1, 2026-12-28).
- **A shared save's recipe steps off the save point first,** whose message swallows the menu button, and
  uses the release's own buttons: a US game may confirm with Circle and cancel with Cross. Open every
  list a value needs (items, key items, materia), not only the first page.
- **In a fight, check the current HP can be seen in the picture.** The open command window covers it in
  Final Fantasy VII and leaves the maximum, which a hurried comparison takes for a match.
- **Watch a fight the enemies run from, not only one that is won.** An enemy that fled kept its HP and its
  bit in the game's list of enemies; only a second list, of who is still there, dropped it (Final Fantasy
  VII, 2026-12-28).
- **Ask what Next says on every shared save before a step's condition ships.** Ticks from held things alone
  pointed Final Fantasy VII's late saves back to the first towns, and a guard flag nobody sets still read
  as "not done" beside a thing not held: `all` of unknown and unmet is unmet (2026-12-28).
- **The story's number comes from the scripts that set it, not from a save map's list.** Read every field's
  script for the values it sets, leave out the makers' test rooms (they set any), and give no story point for
  a number outside that list. Where the number stands still over several steps, the place tells them apart.
  A thing that can be had out of turn ticks its own step only (Final Fantasy VII, 2026-12-28).
- **Read every step beside the thing that ticks it.** The app folds a done step away, so whatever its text asks for after that is lost: the held
  thing comes last, and what follows goes in the next step. A step that ticks late is the same fault turned round. Final Fantasy VII had about
  twenty (2026-12-28).
- **A gated title becomes a secret word across the whole app.** Every title that names a gated entry is held
  back too, so never gate a bare place name: "Mideel" in a list of fights would have hidden the step "Fly to
  Mideel". Title the line for what it is ("Fight: Mideel") (Final Fantasy VII, 2026-12-28).
- **Read a shared save's clock, level and money before counting it as proof.** Of 19 saves, one was edited
  outright, three were boosted, and fourteen were one player's game: say how many players, not how many files.
- **Overlay the read spot on our own picture beside the game's screen** (find the scroll by matching the
  two): it shows a wrong spot or picture at once, where numbers alone show none. Then press all four ways, in a place and on the World Map, and hold the
  drawn person to the facing read: a number that followed his walk said left for right. List every second the spot is null, and explain each (Suikoden, 2026-12-31).
- **`plugin.extractors` is a Map:** ask it with `.has`, for `Object.keys` is always empty.
- **Check what the app holds back of Next.** It hides a line that names a thing not held or a place not visited,
  so a guide of named items and places hid 83 titles, texts and places of its own next steps. Run `unseenNames`
  over each step while it is next, with the disc's place names (`heldBack` in Final Fantasy VII's tests).
- **Run Next over every story number the scripts set, on the World Map too,** and list each step that comes back.
  A number that stands still over a mountain sent the player to the town behind it.
- **One mode word can stand for several grounds.** The World Map's program has three; the same coordinates are
  somewhere else on each. Find the word that says which is loaded before drawing a marker.
- **Give each step its own place:** without a `locationId` the app draws the player's own. Look at all those places on one sheet and ask what each tells:
  one showed a place as a later scene leaves it (Suikoden, 2026-12-31).
- **A field with no name keeps the last one in the game's menu.** Name it after the field beside it, or the Map
  says "Field 189" over a house the player spends an hour in.
- **A person's name comes from the script they run when talked to, read from the running game.** Xenogears keeps
  the field's lines and script unpacked in memory, the same bytes as the disc's, so no name need be committed.
  Take a name only from that slot: in a scene's slot an actor often says someone else's lines. Two names, or none,
  is a plain word ("Someone to talk to"), and whoever says nothing is no person: they were chests, save points and
  scenery, and a third of the marks. Key what was read to the bytes in memory, not the field number, which changes first.
- **Try a line that ends before the next one starts.** A search for the end of a name ran on into the next line and
  took its name; a hand-made field with two lines showed it, the disc's names all looked right.
- **A fight on a ground of its own still has a place: where it began.** The Map draws no enemy without a place, and no
  bar along its top, so names and HP sat in Items as bare tiles. Final Fantasy VII keeps the spot the player left the
  field or the World Map from; the enemies go in a ring round him, each with its name, bar and card, and the README says
  the ring is ours (2026-12-29). Before a README or a message says what the app draws, read the core's spec for it as it
  is now and look at it in the app: "a boss has a bar of its own" had been written of a bar the core had dropped.
- **Run a new rule over the recordings before its tests are called done.** A game cuts a fraction short where
  `Math.floor` rounds down, so every spot left of the middle failed a check that made-up whole numbers passed (Final
  Fantasy VII, 2026-12-29).
- **A script that sets a bit and looks at the same bit again is a chest;** one that only sets it is a scene
  (Final Fantasy VII, 2026-12-29).
- **A mark needs every order that writes its bit, in every place, clears included, and what each setter gives.** The rule above reads one place. Elsewhere in
  Final Fantasy VII a bit was turned over as a coupon was handed in, two chests were filled again, and a second way through a cave set a lost weapon's bit, so a
  lost quest read as done. A disc test lists every writer (set, clear, toggle, whole byte or word) and fails on one that isn't beside the same gift; each
  exception is one order, named with its reason (2026-12-29).
- **Two places spelt alike become one name to the spoiler rule.** Mending "Nothern" joined two gates; take the names
  again after a spelling is mended (2026-12-29).
- **A quest in Missions and its line in Reference share one gate and one tick, from one table.** Held back in one and
  open in the other, the name is out. A quest named after its prize alone ("Mime") makes that word a secret in every
  text: name the place too ("The Mime cave") (2026-12-29).
- **A colour over 128 brightens a picture, and the app can only darken:** keep each picture brightened by what its faces have on the whole, one
  measure a picture. A copy for each step of brightness showed as pale squares (Spyro the Dragon, 2026-12-31).
- **Room scripts give more than the things lying about** (Resident Evil 2, 2026-12-29). What is handed over comes by a "give" or
  "rewrite" step with a mark of its own; skip scripts nothing starts, filler after the last one, and an end inside a branch. Hold the reader
  with a disc test that each script ends exactly where the next begins.
- **A mark no script sets may be set by the program itself,** as an item is used: look for its number there before calling it unused.
- **Read the game's own routine that draws its map first, then compare dot by dot with its screen.** Guesses from the tables alone put
  rooms on the wrong page; the routine settled it (Resident Evil 2, 2026-12-29).
- **A save put together by hand needs the room's height as well as its spot,** and is best entered at a door's own landing place, read from the
  neighbour's file: at the wrong height the game moved the player to the far end of the room, and nothing there answered (2026-12-29).
- **A place on a world map is read off its scripts, not placed by eye** (Final Fantasy VII, 2026-12-30). Each town's script names the
  ground that runs it and the field it opens. Check both ways: every script has its ground, and next to no such ground lacks a script. Saves
  made out on the world map are a second witness: they stand beside a way in.
- **Before "the game keeps no list of towns visited", read what the towns' own scripts set on walking in.** One town that sets nothing is
  proof; then a name waits for the story's number, and the README says it never means "visited".
- **Low field numbers may not be places.** Final Fantasy VII's 1 to 64 are the World Map by the disc's own file names; an exit to one had
  read "To Field 15".
- **A floor whose name says its place gets `levels`,** or the Map says the place again in the line under it: "Junkyard, 3" stood over
  "Junkyard" with every test green, and only a picture showed it (Legend of Mana, 2026-12-30).
- **The app gives room to the first `placeNames` first.** Put a name's second place after all the others, or a town goes missing beside
  a mountain named twice (Final Fantasy VII, 2026-12-30).
- **Read a room's own messages before writing its step.** They settle what a thing is: two of our words for a machine and a hut were wrong, and so
  was how a disk is freed, until the room file's text was read (Resident Evil 2, 2026-12-30).
- **In a Chrono Cross script an item's number has its top bit set;** the same number without it is a variable. Counting both put relics in
  rooms that give none, so match the whole word (2026-12-30).
- **A role-playing game may keep a fight's HP elsewhere, and lose the place's number while the winnings show.** Compare HP in the middle of a fight, and
  look at the place during the winnings, before either is called proved (Breath of Fire IV, 2026-12-31).
- **Measure the load limits before a game is built and first thing after a rebase:** `yarn vitest run plugin/load.test.ts` takes seconds and can
  stop everything else. A `display` map is paid for once per counter: give each only its own names (2026-12-31).
- **Pages of a group that is switched off cost letters and show nothing:** leave them out with the group. Before cutting words, weigh the built pack by kind of
  counter: a table of names four times over was 9,700 letters (Final Fantasy VIII, 2027-01-01).
- **Each branch under the letter limit can be over it together:** run `plugin/load.test.ts` on the release branch after every merge, not at its end (0.25.0, 2027-01-01).
- **A party's name in the game's text may be an order and a number,** so a search for its letters finds nobody (Breath of Fire IV, 2026-12-31).
