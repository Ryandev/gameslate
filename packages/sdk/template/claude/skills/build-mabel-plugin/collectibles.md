# Checklists, pins and collected state

Read when the game has checklists, pins, collectibles, item grids or mission steps the save records.

- A checklist row tells the player how to get it: give each entry a `where` sentence, its
  `needItems` (catalogue ids, shown held or not) and, where the player's assets can build one, an
  `icon` (greyed until collected) (sdk 0.5.14, ITEMS-27/28). Fill `where`, `needItems` and
  `reward` separately (sdk 0.5.15, ITEMS-32, design rule 10): the row draws them as labelled
  lines, Where, Needs, Reward. `where` says only where it is and how to get in; what it gives
  beyond the thing itself (a fairy's bigger quiver, a chart's sunken treasure, a payment) is
  `reward`, never the where sentence's last clause; leave `reward` out where the thing is its
  own prize. A reward given in tiers (a count of tokens buying a wallet at 10, a stone at 20)
  is `reward: [{ count, text }]`, in rising count, never a sentence listing them: each tier is
  drawn on its own line, count first (sdk 0.5.16, ITEMS-35). The same lines open from an item's
  slot and from a Ref entry (ITEMS-34, QUEST-07): give an `itemGuide` or Ref entry its `where`,
  `needs` (item ids), `needsText` (any other requirement, a sentence) and `reward` apart, and keep
  `uses` and `notes` for what's left; never pack where, needs and reward into one note
  (Ocarina of Time's Gold Skulltulas, 2026-12-16). A plugin using `needsText`, a Ref `reward`
  or tiers requires `@mabelguide/sdk` ^0.5.16. A `ui.timelines` entry takes the same `where`,
  `needsText` and `reward`, drawn before its `detail` (MISSIONS-22): never `detail: "${reward}.
  ${summary}"` (the Bombers' Notebook until sdk 0.5.17); a plugin using them requires
  `@mabelguide/sdk` ^0.5.17.
  A catalogue mission takes them too (MISSIONS-23, sdk 0.5.18): its place goes in `where`
  (the older `location` is drawn as Where only when `where` is absent, and was drawn nowhere
  before 0.5.18, so a mission naming both is refused), its reward in `reward`, never run into
  `detail`. A Ref entry that isn't a catalogue item (Gold Skulltulas, Pieces of Heart) names
  its picture as `icon` (QUEST-08); an `item`'s picture wins over it. A plugin using either
  requires `@mabelguide/sdk` ^0.5.18: the schemas are strict, so an older core refuses its packs.
  A row with none of them shows nothing when opened, which the maintainer called
  unhelpful (The Wind Waker's figurines, 2026-12-15), so give every row its where. Pieces of Heart and other "where is it" sets follow Ocarina of Time:
  a checklist opened from their counter, each entry with its place, needs and map pin.
  **Every progress count opens what's left** (design rule 12, sdk 0.8.0): a counter Items draws
  with a maximum (rooms, relics, enemies, spells) opens a checklist, by a set's `counter` or its
  own `opens: { checklist }` (several counts may open one list); a quantity held (hearts, ammo,
  money, a level) says `amount: true`. `progressCountProblems` lists the rest: a warning in
  `validate`, and the pack test asserts none, from the first release: never a list of allowed ones,
  nor a "Not shown" line in the README. It passes over a counter with a `role`, no `max` or
  `amount: true`, so look at those yourself: keys, and what a container's size is made of (hearts,
  wallet, quiver, bottles), open a list too, each row with Show on map. A key's card counts the keys
  held, which a door takes, and its list the keys found, and says so in its title. Why: Majora's Mask
  shipped with four counts named as allowed and its keys unseen, and the maintainer asked for each in
  turn ("small key too?", "and bottles", 2026-12-25). A card and
  its list read the same fact: a card that reads what is held, over rows that read a chest's flag, is
  tested on a save after the reset that clears one and not the other (its Compass card said Yes, its row
  missing). A list of hundreds (a castle's rooms) sets
  `rows: 'left'` (only what's left is listed, and below level 3 what's kept back is one count), with rows named by
  floor and `namesSafe`: chests named by what is inside gave it away, or were one bare number;
  a row that joins the list later (a second castle's rooms) takes `when` (ITEMS-41 to ITEMS-44).
  **Building the list checks the maximum.** Take the whole from the code that computes the
  game's own percentage, or fills its menu, never from a table's length: Vagrant Story's 409
  rooms were 361 (its completion mask) and its 80 spells 50 (the menus' four class lists), and
  Final Fantasy Tactics' 20 jobs 19 for Ramza (men can't be Dancers), so three lists could never
  have been finished (mabelguide-ps1, 2026-12-23). A count of who is with you now (guests in a
  roster slot) is an `amount`, not progress: the save doesn't say who has ever joined. Where the
  game hands a thing out at random, no row can name its source: say what gives one at random, and
  check a hint that does name one against the reward code (two Sound Novels named bar jobs that
  don't give them).
  **A scan made once per level is marked done only after every read succeeded**, and the last
  level's data is cleared first; test it with one failed read of each table. Send no flag or list
  read from a level's tables while its clock is 0: they may still be empty (on Doom's engine for
  about 0.2 s, 2026-12-23), and a test on a real engine waits for the clock too. Before inferring
  a state from something absent, look for the engine's own copy of the original value: a Doom
  line's side keeps the texture it loaded with, so a switch pressed before Mabel attached
  still reads as used (mabelguide-idtech1 0.10.14).
  **A gated test asked for by name fails when its file is missing.** `VAR=$(fetch) vitest …`
  drops the fetch's exit code, so every test skips and the command passes: fetch in a script that
  stops, then run. A pre-push hook tests the files on disk, so it refuses a pushed commit that
  isn't HEAD, and uncommitted changes to files the test reads (`yarn golden`, 2026-12-23).
  **Test a list's bits where a short read would lose them**: the last id as well as the first, a
  count past 255, every state the source returns (a battle, the world map), and another unit's
  record beside the one read, with different values. With low ids in one state, cut-off
  and misdirected readers passed every test (found by the same work's test review).
  A list whose rows are places on the map (rooms, map squares) gives each entry its `mapCell`,
  the cell id its drawings tag (sdk 0.10.0): the row then opens the map on it, and Map Options'
  "<title> left" veils the cells left (MAP-29, MAP-30). Tag the cell on every layer that shows
  it: a drawing that draws rooms of several cells adds a `cellAreas: true` layer, one path a
  cell, so the Local map marks the very cell the game counts (mabelguide-ps1's SotN rooms).
  Rows built from the player's files go in a `localSource` file the asset code writes. An enemy
  list is the `actorNotes` file with each actor's `name` and the game's own record of meeting it
  (`seenWhen`), drawn as a Ref section by `actorNotes.reference` (QUEST-09, QUEST-10).
  A game that keeps no record of meeting an enemy (Doom) leaves `seenWhen` out, so the list
  waits for the Everything level, as does one whose `seenWhen` can't be read at the moment (a title
  screen, a load): never make one up from a session's sightings. Where only the story says that an enemy
  can be there by now, use `namedWhen` (QUEST-103): it names and draws it with no tick and no count.
  One whose "?" would itself tell (a boss nobody knows is coming) also takes `absentUntilNamed: true` (QUEST-108): not in the list, its counts or its chips until it may be named.
  Give it a condition that never turns back once met (a story flag, not where the player stands), or the enemy vanishes again. Where the game's
  own manual lists every enemy, set `namesSafe` on `actorNotes.reference` (sdk 0.22.0, QUEST-14):
  the list names them at every level and only `where` (places, lines up to 400 characters, drawn
  first) waits behind a Reveal; a `tip` (a sentence, drawn last) is no spoiler. Put neither in
  `stats` (80 characters, drawn before Drops). A Where line that starts with its group
  ("Not on skill 3: MAP02") counts that label in its 400: budget the text after it, as
  mabelguide-idtech1's `levelsText` does, or the core refuses the whole file. A golden hash of
  the extractor's outputs (mabelguide-idtech1's `yarn golden`) runs in CI and the release run, not
  in `yarn run check`: run it before handing back a change to what the asset code writes (a monster
  list too), or the push or release fails; `yarn golden:update` takes a change you meant (idtech1
  0.10.6, 2026-12-21). Where the same
  engine's games name their enemies differently (Freedoom renames every Doom monster), one table
  names them for both the live dots and the asset code, picked by the same input (the IWAD's file
  name on the command line and in the WAD list), with a test gated on the free game's files that
  checks the table against the game's own strings (its DEHACKED cast names) (mabelguide-idtech1
  `monsters.ts`, DOOM-17). The items go the same way, everywhere the player reads a name (the
  Inventory, pins, guide rows, chips, the asset list's notes): the catalogue is static, so the
  decoder sends whose names as `state.variant` in every state, the title's too (an absent variant
  leaves both games' slots drawn as not tracked), a thing named apart gets its own item or counter
  id with one slot per game gated `when: { variant }`, a counters layout with both games' ammo
  takes `hideMissing`, and every condition on an item (a door's key, a chip) accepts either id.
  The skill level is one of those things: the core labels a difficulty by its id alone (the
  registry manifest's `difficulties`), so a renamed skill is its own difficulty id per game
  (`freedoom_hmp`) at the same rank, and every pin or row gated on a skill accepts either id. Sweep
  every table a renamed game touches, the difficulties too: DOOM-18 renamed the items and left
  Freedoom's skills labelled with Doom's names (mabelguide-idtech1#17). A changed id reaches the
  core's copies too: the demo's frame (`tools/demo-frame-*.mjs`) and a committed fixture built by
  the pack (`tools/fixtures/doom-freedoom/manifest.json`, which DEMO-07 compares: any change to
  E1M1's pins) change in the pin's commit.
  The free game's test strips its own names before looking for the other's, in any case
  ("Pump-action Shotgun" holds "Shotgun"), and skips ids (`shotgun_zombie`) (mabelguide-idtech1
  `names.ts`, DOOM-18).
  Where the game names no enemies anywhere on the disc (only a set editor's internal names, which
  stay uncommitted), key a committed table of guide names by each kind's code address (its step
  or create routine, a fact), and look each placed kind up through the act's own object list; a
  stage module's address is that stage's only, as the same address in another module is
  something else (mabelguide-dreamcast's `enemies.ts`, SA-09). A tip there is written from what
  the player sees, never reworded from the decomp's comment on the enemy: two such tips shared
  six or more words with the headers, and `mabel-plugin overlap` against them caught it. A
  place list longer than one fact's 80 characters takes a different label per row ("Where",
  "Also in"): the core keys a card's rows by label.
  Give each actor its `picture` (sdk 0.9.0, QUEST-11): an `image` output of `purpose: 'actor'`
  the same asset builds, which its Ref row and its card show; a live dot's name note can name the
  first list entry's picture. **Before rebuilding an enemy from its sprite and animation tables,
  read how the game's own bestiary screen draws it:** Symphony of the Night's Librarian loads a
  ready-made 96 x 112 page per list entry (`LoadMonsterLibrarianPreview`, `BIN/MONSTER.BIN`, 15-bit
  colour), so 146 pictures, bosses and palette swaps included, came from one file with no sprite
  assembly (mabelguide-ps1 SOTN-24). Clear only the black joined to the page's edge, never every
  black pixel (outlines are black too), and crop to what's left so a 40 px row thumbnail shows
  the enemy, not its frame.
  A row's `pinId` and `collectedBy` come from the same function the map's pin builder uses
  (mabelguide-gamecube's `pin-ids.ts`), and a gated test on the player's files checks each row's
  pin exists with the same condition and every pin of that kind has a row. Where the files can't
  say which pin is which (The Wind Waker's two submarines share one stage, and nothing on the
  disc ties a sea sector to its room), leave both rows unpinned and untracked and name the pins
  the test expects to stay unmatched, rather than guess a pairing. A quest item's slot (each
  Triforce Shard) gets an item-guide entry too: `where`, `rows` for the steps (its chart, who
  reads it) and `needs`, so a tap answers where it is without a trip to Ref (2026-12-15).
- A row the save keeps only as a total shared by several givers (The Wind Waker's Great Fairies:
  two give the wallet's steps in either order, and the save holds only the size) streams a flag
  per giver only where the total decides it: none of the steps taken (all false) or all of them
  (all true). With some taken, leave every giver's flag out, so the rows read not tracked, never
  one guessed. Test a row a branch: none, one, all (mabelguide-gamecube `great-fairies.ts`,
  2026-12-16). And before calling a thing unrecorded, look for the container it comes in: a
  Tingle Statue has no bit of its own, but its chest does, so the chest's opened bit is the row's
  `collectedBy`, checked against the disc's chest in a gated test.
- **Pictures:** give every slot item an `icon` and every checklist set an `icon` (a
  piece-of-heart for Pieces of Heart), built by the asset code from the player's files. The core
  shows pictures over words, greys or colours them by state, and writes an item's `short` label
  ("Btl") only while it has no picture (`docs/game-skins.md` (in the core repo), "Design rules
  (every game)", the maintainer, 2026-12-15: "use an icon when you have one"). Several slots of
  one kind (bottles) share one picture rather than none.
  - **Only the game's own files.** Build pictures from the game itself, never from mods or
    add-ons beside it: mabelguide-idtech1 reads IWADs only, so a PWAD can't redraw the game's
    pictures. A sprite one edition lacks is an expected gap the asset list's notes explain, not a
    build failure (Doom's Super Shotgun without Doom II).
  - **Test every icon name against the game's own table.** Keep a pack test that every icon its
    items, counters and sets name is in that game's icon table: Majora's Mask's Wallet and Bomb
    Bag named Ocarina-only icons and nothing caught it (mabelguide-shipofharkinian `b02a7f4`,
    MM-12).
    A wired icon can still be a bad crop: look at every picture beside its name. All 16 of Chrono
    Cross's characters had one, and most showed only hair (2026-12-24).
  - **Read the HUD's palette code before writing "one picture for all" or "untinted".**
    Banjo-Kazooie's `jinjoscore.c` builds a separate palette per Jinjo, so one picture would draw
    every Jinjo the same colour (mabelguide-n64 `932e1cd`).
**A grid over a game's whole item list draws only what's held, one condition a slot.** Demon's
Souls names some 1,800 weapons, shields, armour and goods (every upgrade level of every weapon is
its own id), and a grid of all of them, the missing greyed, buries the few the player has. Give
each slot `{ id, when: { has: id } }`, and a worn grid `{ id, when: { flag: 'worn-<id>' } }`, with
the worn flag set, true or false, for every wearable item each poll (an absent flag is unknown, and
an unknown slot is drawn not tracked). At the title, and before the inventory is set up, state
nothing carried and nothing worn: `inventory: []`, every worn flag false, and the items whose grids
list every slot (keys, rings) in `inventoryUnread`, so they stay not tracked. Keep it to one
condition a slot: the app parses the whole catalogue with zod when it opens the pack, and
`{ all: [flag, has, flag] }` slots made Demon's Souls' 500 KB and 1.2 s to parse on the dev
machine, against 346 KB and 0.4 s with one. Watch for the empty slot's placeholder: an empty hand
holds the Bare Fists' id and an empty armour slot a bare piece's, the equipment screen says "No
Equipment", and taking a helmet off can add a Bare Head record to the inventory that no tab lists:
leave the placeholders out of the names, and prove each one with an unequip in a run
(mabelguide-ps3 0.2.5, 2026-12-21).

- **A pin says when it's collected with `collectedBy`** on a flag set the decoder streams (a
  chest's opened bit: `{ bit: { set: 'chests', index: scene * 4 + (flag >> 3), mask } }`). A
  flag the game keeps only for the current scene is a flag set named for that scene
  (`chests:<scene>`), so a pin elsewhere reads unknown rather than the wrong scene's bit. There
  is no `stats` bag (sdk 0.4.0): numbers are `counters`, bits are `flagSets`.

   **An item the evidence never showed both ways, in an inventory that ships.** List its id in
   the state's `inventoryUnread` (sdk >= 0.5.12) and leave it out of `inventory`: `{ has }` on it
   reads unknown and its slot "Not tracked", not missing (an id in both lists is refused). Tie the
   list to the evidence group that would ship it, so turning the group on tracks it. Before
   0.5.12 Wind Waker faked this with a slot `when` on a flag the decoder never set
   (`wind-waker.unread`): don't. The core keeps it out of the grid's count and tells the AI it
   may be held; an id simply left off reads as not held everywhere. List it only where no read
   rules it out, or every empty slot turns "Not tracked": an empty slot whose own item was seen
   both ways rules out its later stages (no bow, no Light Arrows), and a bottle holding a content
   a menu showed holds no other. Test the grids through the decoder (fake memory, the state,
   `layoutSlotViews`), not hand-made states, and sweep every slot's every item: whatever the read
   with every group on holds, the shipped read lists held or unread, never neither (Wind Waker's
   `source.test.ts`, ITEMS-25).
   **An upgrade chain** (Picto Box then Deluxe Picto Box, a sword's stages, a wallet's sizes) is
   one slot, `{ chain: [first, ..., last] }` (sdk >= 0.5.12), counted once: the core draws the
   latest stage held, the first missing when none is, and the first not tracked while the
   inventory is unread. A held stage before one in `inventoryUnread` (the bow, then the Light
   Arrows) is drawn not tracked, never as the answer, and counted held. Don't build it from one `{ id, when }` slot per stage: while
   the inventory is unread every `when` is unknown and every stage is drawn (a bottle's eleven at
   the title and on every stage load), which Wind Waker papered over with an "inventory read"
   flag. A plugin using either requires `@mabelguide/sdk` ^0.5.12: an older core refuses a `chain`
   slot and drops `inventoryUnread`.

## Pitfalls seen in real plugins: Checklists, pins and collected state

- **A placed item's pin needs the stage's scripts, not only its placement list.** Scripts move,
  hide, shuffle or hand over objects, and show some that start hidden or can't be picked up yet:
  read them, then pin. When the map comes from one region's ROM and the player runs another's
  build, compare the two setup lists before naming a pin by its index. Count the placements in the
  ROM before trusting a README's number (mabelguide-perfectdark 0.5.8, mabelguide-n64 0.159.30,
  2026-12-23). Read the whole of a placed object's setup entry, and which setup (age, day, time)
  it is in: a thing never reachable there would never tick. A pin with its own flag is never a
  duplicate, however near another is. Compare what was found with what was placed: a pin outside
  its layer's frame is dropped silently, and a `length > 0` test hides that (Zelda, Sonic
  Adventure, 2026-12-23). A "chest" holding an impossible item is some other object
  (mabelguide-ps1, 2026-12-23).
- **A checklist's row ids that a decomp doesn't list come from the ROM, held by a gated test.**
  Which map holds which balloon, token or shard is level data. Commit the ids and the place's
  name, no coordinates, and have a test gated on the ROM read the placements again and compare,
  both ways: a row nothing places can never tick (Banjo-Kazooie's flag table has a Mumbo token no
  map holds), and a placed one with no row is a count that never fills. CI has no ROM, so also hold
  what committed data can: each row's level against the level its save bit belongs to, and the
  count a kong or a world. And a row that says "the Map pins it" names the category to turn on
  when that category is off by default (mabelguide-n64#3, 2026-12-23).
- **List things in the order the game's own screen does.** A save's numbering (emblem bits, flag
  order) and the stage ids are rarely the order a menu shows: Sonic Adventure's Emblem Results
  page lists a character's stages in its story's order (Casinopolis third, Ice Cap fourth), not
  by stage or emblem number. Read the page's own table from the menus' module (its items' story,
  stage and place, sorted row by row), commit the order as ids, and hold it with a test gated on
  the disc (mabelguide-dreamcast's SA-11, `tools/disc.test.ts`). A RAM dump taken on the page
  holds the same module, to check the table against what the screen drew.
  Then sweep every list built from the same tables, not only the one reported: SA-11 put the
  stage missions in the page's order, but the story checklists still ran in the flag table's
  order (Ice Cap seventh) until SA-12 (2026-12-21). A story's order comes from the decomp's
  story tables (Sonic Adventure's `progress/story.c` sections) or a menu's per-story list (the
  trial lists), never from the flags. And a flag table can hold flags no path sets: Tails' clear
  flags name Emerald Coast and Red Mountain, which his story never plays, so they were steps that
  could never tick. Before listing a flag as a step, find the story section or menu that reaches it.
- **Before calling a checklist row untrackable, look for a total that would prove it.** Ten of
  Wind Waker's 44 Pieces of Heart ticked for weeks and 34 were listed as unknowable. The save's
  heart containers say how many pieces were taken, so 18 shared quest logs, decoded offline,
  proved every row's bit at once: rows ticked equal pieces held in all of them.
- **A size or a count isn't proof of who gave it.** A pair of Great Fairies raises the same wallet,
  so the size read "one of the two" for both. The giver's own event names her.
- **Read the slot's byte in the save before calling a menu item unseen.** An item missing from the
  runs' screens may sit in a saved file already, and an edited slot byte in a copy of a shared
  save shows the rest: two copies drew every bottle content and arrow. Move a menu's cursor with
  the stick: the D-pad did nothing there.
- **A menu draws the best of an upgrade chain, so list what it draws.** Wind Waker's Quest Status
  shows one sword and one shield, the best held (`d_menu_collect.cpp`'s `itemSet`), while the
  save keeps a bit for each; run ww14 caught the inventory listing the Hero's Sword beside the
  Master Sword. Read the menu's code for every grid before shipping it, and check each against
  its own save's pause-menu screen across saves at different progress.
- **Turn an event-flag byte and bit into a flag number with the pack's own bit order, and test
  it.** Under high-bit-first numbering byte b bit 0x08 is b×8+4, not b×8+3: a Castlevania: Legacy
  of Darkness brief gave the Deck Key's flag as 79×8+3 (2026-12-07); it is 0x27C, and a hand-made
  test caught it.
- **A bit that marks a mission done must never be cleared.** Check `clear…Bit` calls in C *and*
  the cutscene bytecode's `CLEAR_SPECIAL_BIT n, array[w]` (numeric, so grep the word and bit, not
  the name). HM64's `HAVE_GREENHOUSE` is cleared by a typhoon and `WON_VEGETABLE_FESTIVAL` after
  Basil's visit, so neither can be a mission. Read where a bit is set, too: `HAVE_STABLE` reads like
  a house extension but is a Horse Race medal prize. Where the game resets part of its save (the Song
  of Time), check each flag for a lasting thing against the save's own table of what is kept, not a
  randomizer's or a guide's list: one named two bottle flags that the song clears (2026-12-25).
- **Use the item-name table the menu itself reads.** Quest 64's decomp leaves item ids unnamed;
  disassembling the inventory menu's draw (`names[gInventory[i]]`, a pointer table in a
  decompressed data blob) gave the id → name map and the empty value from the init loop. Pin the
  names with a ROM-gated test that decodes the table, so a wrong index fails.
- **What the player carries now is counter cards, not item slots.** A game that keeps only counts
  (Symphony of the Night's Equip lists: no record of having had a Potion) can't use `slotGrid`
  slots of `{ id, when: { has: id } }`: a slot not held reads as not found, so every such name
  becomes an unseen name the core holds back on pins, enemy drops and the chat; the heading reads
  "n/n" as if complete; Hide items found empties the grid; and with no inventory read (a menu, a
  cutscene) every slot draws, name and all. Write one counter per piece (`amount: true`, its
  picture as the counter's `icon`), in `counters` layouts with `hideMissing: true`, and put a
  piece's count in state only while one is owned. Declare those counters last: the AI's share of
  the state fills counters in catalogue order. (SotN SOTN-47, 2026-12-23, the pack-boundary lens.)
- **A piece in both hands may be one piece.** Count an equipped piece once per hand or slot that
  holds it (two of one sword, two of one ring), except where the game writes one item into both
  hands: SotN's two-handed weapons (`ITEM_TWOHAND`, `menu.c`'s equip code) fill the other hand with
  the same id. Pin which ones from the disc's own category byte.
- **Declare every pin `category` in the pack's `catalogue.pinCategories`.** An undeclared one still
  draws and is still offered by chips, the nudge and the AI, but the player gets no toggle for it,
  so a spoiler can't be hidden. Write it as `PIN_CATEGORIES.<key>` from the game's
  `pin-categories.ts`, which the pack's declarations read too, never as an expression; shared
  builders (`topdown.ts`) set none. `plugin/pin-categories.test.ts` (in every scaffold; it scans
  each game's folder, or `plugin/` in a one-game plugin) refuses anything else: run it by itself after
  adding a category, or a `? :` there costs a whole check on the PC (2027-01-01). A
  map test checks the built pins' categories. The core checks too: `mabel-plugin validate`
  (sdk 0.3.28) fails on registry pins in an undeclared category, and `extract-assets` writes
  extracted ones but prints each category and exits 1 for pins your current asset code built
  (pins in maps an earlier release left are reported, and a rebuild replaces them), so run it
  on a real build before a release. Mark spoilers
  `shownByDefault: false`. Renaming an id leaves maps built by earlier releases on the old id
  until the player rebuilds them (mabelguide-n64, 2026-12-06). When a category's pin `context`
  ends with the answer (how a secret opens), set its `cardSentences` (sdk 0.3.28) to the leading
  sentences the spot card may show; the AI still gets all of it. The core keys on no category
  id (Doom's `secrets`, 2026-12-06). A category's `icon` is one of the sdk's `PIN_GLYPHS` (sdk
  0.3.36), the glyphs the web draws; the schema refuses any other. A glyph that isn't there
  (Conker wanted `flag`) is a core release first, sdk and web together; only then may a plugin
  name it, depending on that sdk version, because an older core rejects every pack of a plugin
  whose catalogue names a glyph it doesn't know. Emit those leading sentences for every pin, even when the
  fact behind one is missing: a Doom secret with no pin to place it by dropped its "where"
  sentence, so a two-sentence card showed how it opens. A sentence ends at `.`, `?` or `!`
  before a space.
  A category's `doneWord` (`Opened` by default, else `Collected`, `Activated`, `Unlocked` or `Found`, the last for a place the player finds) is what
  its pins are called once the game ticks them (`collectedBy` only says the game tracks a pin, so
  the pack names the word: an emblem is "Collected", a statue "Activated"; sdk 0.23.0, #144, so
  `minSdk` 0.23.0). Set it on every category whose pins carry `collectedBy`, with a test that
  walks the categories the pin builder emits: Doom's pickups read "Pump-action Shotgun (Opened)"
  on the demo page until idtech1 0.10.8 (#167). No word yet says found (a secret area): #198.
- **A pin helper spreads its spec** (`...spec`), never `category: spec.category` by hand, or the
  pin-categories scan can't see the category (mabelguide-n64, 2026-12-06).
- **An item "a script hands out" is usually in the ROM's data, not only in code.** DK64's 12
  "unpinnable" golden bananas, 10 crowns and 8 keys came from the model scripts (asset table 0xA:
  an arena pad's map exit, a key's `SAVE_FLAG_SET`), the camera paths (table 8: a command point
  that spawns the present actor with a reward index) and a few code anchors (a goal node, a boss on
  its boss map), each placement read from the ROM. Census which flags the save counts that no pin
  holds, then follow each flag's writer before calling it unpinnable (mabelguide-n64, 2026-12-06).
- **Numbered pins need gapless slots.** If pins are numbered over the set slots after filtering
  out empty ones, refuse a set slot after an empty one: otherwise the labels drift from the slot
  index a counter reports, and a `pinRules` match hides the wrong pin (2026-12-05).
- **A pin rule never matches a name several places share.** Its condition reads the player's
  own place, whichever map is open: holding one temple's Boss Key ticked every other temple's Boss
  Key chest, in both Zelda games (2026-12-25). Let a pin go by its own flag.
- **An upgrade counts as what it replaced.** With the Longshot, a need for the Hookshot read as
  missing (Ocarina, 2026-12-25). Test each need with the better item held.
- **A row whose `when` can't be read is drawn,** so two rows meant as either/or both show. Gate the
  pair on a flag the decoder always gives, and test with the flags unread (2026-12-25).
- **A list's row says in its name what sets it apart.** Closed, a row shows only its name: 65 rows of
  "Life Max Up" told a player nothing until each named its room (Castlevania, 2026-12-25).
- **Pickups from a setup's spawn list: copy every skip the spawn loop makes.** Pin only what the
  loop would spawn: walk the loop's disassembly and list each branch that skips an entry (the
  placement flags, a pad of -1, an index past the loadout, and also a loadout slot of 0, a mode
  flag), then either apply it or name it as unchecked in the reader's comment. Refuse a kind the
  build's setups don't use rather than dropping it, and in the gated test check that every entry
  the reader returns lands on a drawn floor. TS2's first cut pinned an empty slot as "Unarmed"
  and dropped unknown kinds silently; the lenses caught both (0.4.8, 2026-12-23).
- **Pins need fact-checking as much as hints.** Seventeen TS2 pin labels named places the level
  doesn't have: a "Dish Control Room" anchored on an oil drum, a "turret" that was a console.
  Label a pin after what its anchor actually is, the model or object type of its setup entry
  (`damfilecabinet`), not after the objective it helps with. A point called a "portal" or an
  "exit" may be the player's start position, so check it. A pin whose object appears only on
  some difficulties gets `hiddenWhen`, built from the setup entry's per-difficulty flags
  (TS2, 2026-12-05).
- **Give a pin status from an item only when owning it proves the pin.** An item that's sold,
  consumed, burnt or traded on (a Deku Shield, Magic Beans, Bombchus, the Odd Mushroom) doesn't
  show which chest it came from: use the chest's own flag, or leave the pin untracked. Check
  how the game hands the item over before writing a "Chest" rule (OoT's Fire Arrows lie free at
  Lake Hylia, Zelda gives the Light Arrows, MM's Link starts with his sword), and test that
  every rule's label is one the pin-label table can produce: a rule no pin matches does
  nothing and nothing reports it (SoH, 2026-12-05).
- **Build every published pin from the inputs; don't carry old ones forward.** The Zelda builder
  copied 201 MM exits, grottos and Pieces of Heart from the previous manifest because nothing
  made them; once the maps moved into the extractor there was no previous manifest. Each came
  from the scene: a collision polygon's surface names an exit index into the scene's exit list
  (the entrance there names the destination), and a collectible actor's params name a Piece of
  Heart. Compare the rebuild with the published pins by id, label and position, and explain each
  one you can't derive (one was placed by hand on a moving platform) (2026-12-05).
- **A pin for something a mission tracks takes that mission's own condition.** Build the missions
  in a module the pack and the extractor both import, look the mission (or its step) up and use
  its `done` object as the pin's `collectedBy`, and test with `toBe` that it is the same object:
  a second condition written by hand then fails, and the pin and the mission can't drift apart.
  Don't write `{ mission: id }` instead: pins are evaluated without the catalogue
  (`isPinCollected`), so it reads unknown on the map. Read what each actor's code sets, not its
  name: Banjo-Kazooie's grate and pipe switches only set a flag for the map, which the grate and
  the pipes turn into save bits (one switch raises two pipes, two bits), and the crypt's lid isn't
  in the setup file at all (its coffin spawns it, so the coffin carries the pin). A thing whose
  state the save drops (a water level that drains, a timed pad) still gets a pin, with no state
  and a card that says why (mabelguide-n64, 2026-12-07).
- **Items a room's scripts place: read the bytecode, follow the record.** Paper Mario places its
  badges, Star Pieces and items from EVT scripts in each room's overlay, not from a data table.
  An EVT command is opcode, argc, args (big-endian words), and a call's first argument is the API
  function's address from the symbol map, so scanning the overlay for `EVT_OP_CALL` with a known
  function and a sane argc finds every `MakeItemEntity` and `MakeEntity` without walking scripts.
  What an entity is comes from its blueprint's `entityType` byte, read from the ROM's entity
  segment (the US symbol file has no blueprint addresses). Then read the API function, not the
  macro, for what the flag argument means: `evt_get_variable_index` passes a plain number through
  as the flag's index (a debug room uses 1), and `make_item_entity` checks the flag only in some
  spawn modes, so a decoration-mode item has no record. An `Assign*Flag` names the flag of the
  entity created just before it, so take only the very next command. Take a census against the
  decomp's source text room for room before trusting the counts: it found Tubba's Mystical Key
  chest, whose script gives the key with `AddKeyItem` where the common chest scripts start
  `Set(LVarA, item)`, and showed the source's extra hits were its `dead/` copies and test map
  (mabelguide-n64, 2026-12-07).
- **A stage's own objectives are the location's, and each of several targets takes its own record
  where the game keeps one.** GoldenEye's watch objectives aren't catalogue missions: the
  extractor lists them as the stage location's `objectives` (the Missions panel's area objectives,
  text read from the player's ROM), and the reader keys `state.objectives` by an id that holds
  across difficulties (stage and slot, not the watch's letter, which shifts with the difficulty).
  Pins read only conditions, so the reader also streams a flag set from the same status, and a
  pin that is all its objective waits on takes that flag's condition, one object per objective
  (memoised, tested with `toBe`), with `requiresObjective` naming the row. Count what it waits on
  by the objective's criteria, not by the pins drawn: an exit, a pad that doesn't resolve or a
  script flag draws no pin but still holds the objective open after the drawn target is done.
  Otherwise read the game's status routine criterion by criterion: GoldenEye keeps a record per
  target for its destroy (the tagged object's prop and destroyed state), photo, room and deposit
  criteria, so those pins take their own; a collect (Bond's inventory) or a script's stage flag
  keeps none, so those pins take the objective's and say so in their `context`. Test that the flag
  and the status agree for every status, and census the pins against the ROM (mabelguide-n64,
  2026-12-07).
- **Data a script hands another script is found by the handing, not by scanning for the data.**
  Paper Mario's trees and bushes take their drop lists through `Set(LVar0, config)` and a
  `BindTrigger` or `Exec` of the room's own copy of the shake or search script, which has no fixed
  address: recognise that script by how it unpacks the config (its buffer reads, and the call that
  does the work), then read the config whose pointer reaches it, past an `Else`, a `Set` in the
  other arm and an `EndIf` and nothing else. Count every such bind no `Set` reaches as unread, so
  a pattern you didn't foresee shows up in the census instead of vanishing. A struct the decomp
  declares in a `.c` (`FoliageDropList`) still comes from the probe through `sourceTypes`, and an
  array's stride from `offsetof(Type, arr[1])` (mabelguide-n64, 2026-12-07).
- **A reward's spawn call: check its map against the floor, and whether it counts things or
  events.** Banjo-Kazooie's tooth jiggy sits in `CC/ch/tooth.c` with Clanker's Cavern's code, but
  its coordinates are inside Clanker, another map: only a ROM test standing every reward over a
  drawn floor or water of its own map (and inside its drawing) caught it, so write that test
  before trusting a giver's map from its file's folder. Then read what picks the spot: a reward
  "in the last one" is pinned only when the game names which one. Bubblegloop Swamp's mud huts
  number themselves by height (`(y - 600) / 430`; the code spawns the jiggy from any hut numbered
  5 or more, so compare as it does, `>=`, not `===`) and its fifth Croctus by its node's
  selector, so they pin; Mumbo's Mountain's huts count smashes, not huts, and the orange pads,
  flower pots and Jinjos give it over whichever is done last, so those stay unpinned. A giver
  looked up by actor id takes the one node of that id in its map: refuse none or two rather than
  take the first, and refuse one outside the cube grid like a placed pin. A giver that spawns
  from its own actor is pinned only if nothing moves it first: read its update for a position
  write or a spline (`func_80343DEC`) before the spawn, and copy any height the spawn adds
  (Juju's, Chimpy's); the grown Eyrie flies his spline first, so his jiggy stays unpinned.
  **Code-literal positions are read from the ROM, not committed**: a position the giver's code
  holds (a static array, or floats assigned in the function, which the compiler keeps in
  `.rodata`; check the disassembly: a `lwc1` reads `.rodata`, a `lui`/`mtc1` pair builds the
  value in the instruction itself, read as below) is game data like any other. Commit only the symbol or static that
  locates it (`statics` in the addresses spec, with the instruction as evidence), unpack the
  overlay as the game does (code and data streams back to back) and read it at extraction; a
  record that also names its reward (the tooth's `jiggy_id`) is checked against it. The height a
  giver adds is part of the position too: read it from its instruction (an `addiu` immediate, a
  `lui` that builds an f32's high half, or a `.rodata` load), located by the function's symbol and
  the instruction's distance into it, and check the opcode so a moved instruction fails loud.
  Unit tests use made-up positions, heights and instructions, kept off the game's own values (a
  ROM test checks the made-up mud hut heights against the real huts), and a ROM test stands each
  reward over its map's floor (mabelguide-n64, 2026-12-07).
- **A position the code passes to a spawn call is read at the call, never copied.** Super Mario
  64's given stars fly to `spawn_default_star(x, y, z)`: x and y in `$f12`/`$f14`, z's bits in
  `$a2` (o32), which IDO sets from `lui` (+ `ori`) + `mtc1` immediates or from `.rodata` by `lui` +
  `lwc1`, often one of them in the jal's delay slot. That is a spawn position, local tier: commit
  the function (a mapped global; when the giver's function is static, the global the call
  follows, since IDO's map lists globals only) and the jal's offset from it, from `objdump -dr` of
  the object. In the extractor check that the word there is a `jal` to the expected callee, walk
  back over those set-up instructions only, run them forward with the delay slot, and throw on any
  argument left unset. A table of positions (`sKoopaTheQuickProperties[].starPos`) is a
  file-static: place it with `statics` and lift its struct with `sourceTypes`. Unit-test the
  reader on hand-made code with made-up floats (one with a nonzero low half, one `.rodata` load
  with a negative `%lo`), and take the census before and after in the scratchpad (every pin's
  position from main's extractor against the new one's on the ROM), so the old numbers never
  enter a test. Read lazily, the first time a placed giver asks, so a synthetic ROM with no code
  still builds. Where one function holds several such calls (Big Boo's Haunt's three Big Boos),
  an offset alone can slide onto a sibling and read another giver's home without any check
  failing: commit each call's order among the function's jals to that callee, count them in the
  ROM, and test that the order follows the cited source lines. Walk back no further than the
  segment's start, never into a branch-likely's delay slot (it runs only when taken), and start
  the run at any earlier branch's target inside it (mabelguide-n64, 2026-12-07).
- **An unknown kind gets its own category, never a known one's.** Items whose kind no run named
  go in an Unidentified category, so a key among them doesn't drop out of the Keys filter.
- **A pin's id comes from the entity (its flag, its record), never its place in a list,** which moves
  when the reader finds one more (2026-12-25). **Ids are unique across a game's maps:** a waypoint
  matches by id alone, so a shared id let
  an old waypoint show an unbeaten demon's stone (mabelguide-ps3 0.2.12, 2026-12-23).
- **A set whose names are no spoiler says `namesSafe: true`** (`minSdk` 0.34.0): cups or planets that
  Missions already names. Every row is then named, found or not, and a row's `revealWhen` is ignored.
- **A table worked out from the game's scripts has a test listing the script bodies no entry claims,**
  or a missed giver is silent. A script that gives several things isn't named after its last one
  (2026-12-25).
- **Test a README's "not shown because …" before believing it,** and when you can't tell when a thing
  appears, show its pin: a pin too early costs a look, a missing one hides the thing (2026-12-25).
- **Filters must earn their height on a phone:** compare the chips' height with the list's (under about
  7 rows a filter loses). Gate each choice on something that guarantees one named row, or it opens an
  empty list (2026-12-25).
- **What a thing needs, or where it is, has one source for the pin, the list and the guide,** and a test
  that compares every row, not only the empty ones: most of 66 chests said one thing on the Map and
  another on Items, and looking for "nothing special" had found 13 (2026-12-26).
- **When a counter changes meaning, search for everything that reads it in the same change.** A count of
  spiders beaten went on ticking six quests that pay by tokens held (2026-12-26).
- **A list under a counter adds up to it at every spoiler level.** Hearts said 9 over five ticked rows;
  "2 hearts: made from Pieces of Heart so far" was the missing one (2026-12-26).
- **In a randomizer only a place's own flag ticks it,** never an item held or a count (2026-12-26).
- **A fact added to a list's row costs a tap:** a row with a place on the Map and nothing more to say opens
  the Map at once, and one with a fact opens itself first. A place the game doesn't name is said by what is
  near it, using only what every spoiler level may show (mabelguide-ps1, 2026-12-26).
- **Print a list's words before building the maps that carry them,** at their longest and beside the row's
  buttons on a phone: a build cost six minutes to show an overflow (2026-12-26).
  Text is never cut to fit: the build stops, and a test runs the longest real one (Final Fantasy VIII, 2026-12-31).
- **An item's card names its pin's place wherever the player stands** ("On the map in ..."): put the
  condition that the place is reached on each of the entry's `pins`, beside what else that pin waits for.
  With none reached there is no button, so the list needs no last entry (2026-12-26).

**A quest's row has a small picture before its name** (`shows` on a mission, one or two of an `actor`, an
`item` or an `icon`; MISSIONS-59). Give the person it is about, or what it wins, and only what the row's own
words name: the core holds back an unseen item they don't name, but knows no actor's or icon's. With none
the row draws the map around its `pins`, but below "Everything" never where the Map would hide something
(a floor with `exploredWhen`, a place not visited), so give those quests `shows`. Keep the pictures in one table by mission id, with why a row has
none, test that every id is in it, and look at the page: a tall model is small in it.

**A quest's row points at its next part** (`pins` on a mission, a timeline entry and a Ref or item
guide entry; MISSIONS-55, ITEMS-91). List them furthest along first, each with the `when` it is for;
only a `when` that reads met counts, and a last entry with no `when` shows only when all before it read
unmet, so an unread flag gives no button rather than a wrong place. In a timeline a `when` over 1,000
characters, or one holding a `{ ref }`, fails every view the pack sends, and an older core drops the
pins without a word: let the pack's code pick the pin and send that one with no `when`. A
person who moves by the clock gets one entry a window, and the entry's words say when. Test every
state a trade can be in, not the list: which pin shows, and that it is on the map you build
(`rowPinProblems(catalogueRowPins(catalogue), places)`, in the test that already builds every map). Where a
walkthrough step already goes to the thing a row is about, give the row that same pin and test that the two
agree in every state. The core draws no button on a row a level keeps as a "?", so an unnamed boss is reached
from his step, not his row; test that a row is named only where its pin is. A pin's id is unique only within
its place (`ex_1` is in 79 of Ocarina's): name a pin with its `locationId`, and compare both.
Where a person is listed isn't where they stand at that hour: follow the walk their schedule takes to
its end (Majora's Mask's Anju meets in the kitchen, fifteen walks on from the desk she is listed at),
and check the half days the actor is listed for in the same test. Somebody only a later day or age has
is in no main setup, so mark them yourself, hidden until the game puts them there. Run every state's
pin through the levels as a device that has been nowhere: a place the row names needs `reachedWhen`,
and a common word that is also an item's name ("Cucco") holds back whoever has it in theirs
(mabelguide-shipofharkinian, 2026-12-27).
- **A chain is played through once per way it can go wrong.** Read each person's day from start to finish
  and list every step that can be missed: a thing not handed over, a letter not posted, a fight lost, another
  quest that sends the person away. Each is a row of the test table with its moment, and says where the button
  goes, or that the entry is missed and why. A table of runs that go right passed 176 tests while Anju's keepsake,
  Kafei's letter, the Gorman race and the milk run each led nowhere (2026-12-27).
- **A deadline ends one reward, not always the whole row:** ask of each what can still be had after it, and
  until when.
- **Check who a pin is, not only that it exists:** beside each state write the name the quest wants, and
  compare it with the built map's label. A wrong pin copied into pack and table passes every other check.
  Two of a kind stand apart in the fixture: two postboxes at one spot let the wrong one pass.
- **A way in isn't always a doorway in the ground.** It can be part of an actor (a temple that rises, a turtle), a
  hole that names its own exit, or an event a tag starts; and the stage's file, not the room's, may place a
  person. Read its place as the maps are built and give it a mark of its own (2026-12-27).
- **A "Show on map" pin stands where the map is drawn.** For a room the map hides, pin the way in
  (Blasphemous, 2026-12-27).
- **A checklist row reads unknown until the source sends it as not found,** not only as found (2026-12-27).
- **A category that ticks needs a `doneWord`,** or its ticked rows say "Opened", the default, of a bone that was found (2026-12-27).
- **A boss's pin has a plain label ("Boss"), and the name goes in `holds` with `holdsRevealWhen`.** A goal's copy of a
  pin carries no `collectedBy`, `context` or `holds`, or one beating ticks two (2026-12-27).
- **Several stories in one walkthrough** (Resident Evil 2, 2026-12-29): a shared step is one step, and each step that isn't takes
  `when: { variant }` (as does a chapter; `minSdk` the version with MISSIONS-67), never a `done` that another story meets: that ticks what the
  player never did. Unread, nobody's steps show, so the decoder gives the variant as soon as a game is loaded. Test each story apart,
  `playAsNext(catalogue, { variant })`. What a story can go on without goes in `optional` chapters: a skipped step in a main one holds Next there.
  Hold it with `playOutOfOrder` (`@mabelguide/sdk/testing`): list the needed steps and what each waits for, from the scripts. A chapter ends on a
  step the story needs, and one that can't be done before the chapter's others: else Next goes past them for good (2026-12-30).
- **Compare a mark with its script by the item as well as the number:** games use one number for different things in different stories.
- **A guide may tie a prize to a place the game doesn't** (Twilight Princess, 2026-12-29): both ours gave each howling
  stone its own skill, but the code teaches the next of one list, whichever is met. Read who gives it before a row says where.
- **Rows that name places are for the original game only:** give them `when` the original, and in any other a row that
  ticks without a place. The app holds a walkthrough back in a shuffled game, not a list's `where` or a side quest.
- **The app heads a list by `locationId`'s own name, over `locationName`,** and a row with neither by its own name.
  A thing in a nameless hole goes under the place above it, without the hole's pin; a list with no places needs one heading.
- **The first actor of a name in a room may stand there for a film:** name its layer, and look at the spot.
- **A mark of "ever held" is set by the routine that hands a thing over.** What somebody comes with, or puts on in the shop, has none, so count
  what is worn and what the other party has laid by too, but not what somebody not met yet will bring (Breath of Fire IV, 2026-12-31).
- **The game's own list can miss a fight it scripts.** Symphony of the Night's Enemy List has no mark of the Dracula who opens the game, so he stood
  unticked after he was beaten. Check each boss's row after his fight; where the list has no mark, take the win Missions
  reads too, by the enemy's number and not his name, for the last Dracula is another entry (2026-12-31).
- **Before a thing goes to another list, read the panel that draws that list, then look at the page.** The app draws no main
  missions when there is a walkthrough, so 25 ship parts moved there were gone from the screen with every test green; and a
  collectible set opens only from its `counter`, shown in an Inventory layout: one without was released and never seen, and
  Super Mario RPG's hidden chests passed every test and a review with none. A test asks that a layout draws the counter of every set. A
  thing not got yet is "Not seen yet" there, `where` and all, unless its `revealWhen` holds (Pikmin and Pikmin 2, 2027-01-01).
- **A list that "can be opened", and a note about one, are tried at the middle level with nothing found yet,** drawn in the app.
  A row not found can't be tapped, so a list opened only from such rows is shut when it's needed. One total for several
  places tells at the first of the later ones, and a count above nought is drawn whatever its `revealWhen` says: leave it out
  of the state until all are told of, in a counters row with `hideMissing` and no `revealWhen`, which would draw a "?" that
  reveals nothing (The Wind Waker's charts, Metroid Prime 2's temple keys, 2027-01-01).
