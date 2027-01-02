# Spoilers

Read before you name anything the player may not have met: missions, checklist rows, headings, pins.

- **Say which missions are reached.** The core's spoiler level 1 (MISSIONS-21, SPOILERS-10)
  keeps a mission the save marks done or failed, or reached on a sign the save keeps: its
  `availableWhen` holds, its `progress` is above nought, or one of its steps is done
  (`getMissionReach`, sdk 0.4.8). Its `location` is no sign: being there lasts only while there,
  so the mission would hide again on leaving; put a visited or entered flag in `availableWhen`
  instead. A mission with none of these declared stays listed at every level, so give
  the next stage, cup or chapter one: `availableWhen` on the one before it
  (`{ mission: '<previous id>' }`); the first, a condition a started save meets. A mission locked
  by an unmet `availableWhen` is counted among the hidden. Check it in a test with
  `getMissionReach`: a fresh save reaches the first mission, a mid-game save the one the player is
  on, and a mission ahead is `'ahead'`, not `'unknown'`.
- **`availableWhen` isn't a filter: its holding counts as reaching the mission.** One mission per
  player character, each with its own `availableWhen`, named Castlevania's hidden bosses at once, with
  every unit test green. After any change to missions, look at pictures of an early save (2026-12-25).
  To leave a quest out of the page without saying it is reached (a randomizer setting that
  removes it, a mode that hasn't it), give it a `when` instead: unmet leaves it out, and it is no sign of reach
  (MISSIONS-41, #642). "Not Richter's game" as `availableWhen` named Death and Maria to Alucard at once (2026-12-30).
- **Mark spoilers (sdk 0.6.0).** The player picks one spoiler level per game in the core
  (design rule 11): "Only what I've found", "Where to go next" (the default) or
  "Everything", and every page, the map and the chat draw by it. Found and reached things are
  always drawn. What the pack adds:
  - `revealWhen` on anything whose name alone gives the game away before the player meets it:
    a boss's mission, a late chapter, a song or pearl in Ref, a figurine, a layout or counter
    that names a late collection (a Triforce grid, a Pearls counter). Use the game's own "met"
    or "seen" flag, not "beaten". While it doesn't hold, level 2 draws a "?" with a Reveal
    button and level 1 leaves it out.
    A boss the game keeps no "met" flag for waits on its own clear flag, not on its country's or
    chapter's opening, which names it before the player meets it: the "?" and its Reveal serve
    the player stuck in the fight (mabelguide-xbox360 SU-22, 2026-12-21).
    A counter at 0 gives its name away too: Hollow Knight's first screen said "Essence 0", "Lifeblood 0"
    and "Grubs freed 0" before the player had met any of them. Leave it out of the state until it applies,
    and have a test list everything a new save shows, whole (2026-12-29).
    Headings and place names do the same, and so does a state that looks like a later one: Majora's Mask showed the
    Deku Mask from the curse on, and Castlevania's opening, played as Richter, opened the ending of his own game.
    A side quest not met yet carries `when` as well as `availableWhen`, or its tab is offered with nothing in it
    (MISSIONS-41).
  - A pin's `area` (the location id it is in or leads to): its label is held back until the
    player has been there. `contextRevealWhen` holds back what a chest holds apart from the pin.
    `storyLayer` on a pin, matched by a pin rule's `match.storyLayer` with `hiddenWhen` on the
    pack's live read of the layer, shows only the current layer's characters.
  - **When a pack starts holding something back, the core demo's save must meet it,** or the core's
    browser check finds nothing to look at. Say in the release which state the demo needs
    (`tools/demo-session.mjs`, in the core).
  - **Always-shown text names places, not bosses or twists.** A chapter title, a step that
    isn't gated, a chip, a section note and a counter label are drawn at every level: "The
    temple in the volcano", never the boss inside it. A name that names a gated thing is held
    back with it, so a title that gives a boss away hides itself at levels 1 and 2.
  - The template's pack test asserts `spoilerProblems(catalogue)` is empty: it lists always-drawn
    text naming a gated item, mission, chapter, step, Ref entry or checklist entry. Since sdk
    0.7.0 it reads mission section headings and section notes (drawn under the section's
    `revealWhen` when it has one, sdk 0.7.6), a set's and a
    layout's title as drawn under its own `revealWhen`, and a chip under its `when`. A chip that
    names a gated thing takes that thing's condition as its `revealWhen` (offered below level 3
    only once it holds), or a `when` equal to it. Keep a
    reveal-word test beside the guide as well, listing the boss and twist words that must not
    appear in always-shown text before their reveal (mabelguide-gamecube's TWW-48 in
    `plugin/wind-waker/guide.test.ts` is the worked example). Names match whatever their
    leading "The", "A" or "An" (sdk 0.7.4, SPOILERS-28): a heading "Tower of the Gods" names
    the gated chapter "The Tower of the Gods", so dropping the article doesn't hide a name of
    two words or more.
  - **A step that repeats its quest's title is flagged unless it carries the same reveal.**
    `spoilerProblems` reads a walkthrough step as drawn under its chapter's and its own
    `revealWhen`, so "Beat Volvagia" under an ungated chapter names the gated "Beat Volvagia"
    mission. Give each step its place's reveal (the condition its mission or chapter carries),
    or word it by the place ("Climb to the volcano's peak") (mabelguide-ps1 `abe1473`, 2026-12-16).
  - **A progress counter at 1 reads the quest reached.** `getMissionReach` takes progress above
    nought as a sign the quest has begun, and a reached quest is drawn whatever its
    `revealWhen`. A counter that fills before the quest starts (Wind Waker's pearls, before the
    Master Sword quest) shows it early: give the quest its real start as `availableWhen`, which
    keeps it out until it holds (SPOILERS-23; mabelguide-gamecube `2318b9d`, 2026-12-16).
  - **A heading that is itself the spoiler gets the section's own reveal.** A Missions section's
    heading is drawn whatever its quests gate, so a heading naming a late place or twist ("Tower
    of the Gods") takes `missionSections: [{ section, revealWhen }]` (sdk 0.7.6, SPOILERS-29; the
    note is optional beside it). Below level 3 the whole section, counts included, stays out
    until it holds, and `spoilerProblems` reads the heading, note and the section's quest titles
    as drawn under it. Give the section the condition of the thing its heading names (the gated
    chapter's), and its quests the same as `availableWhen` where their progress would read them
    reached early (mabelguide-gamecube, 2026-12-17). The held-back heading and its quests' titles
    become unseen names, so other text naming them hides too and `spoilerProblems` names any
    always-drawn text that gives them away: gate only a heading that is a specific name ("Tower
    of the Gods"), never a generic one ("Dungeons") that would hide every text holding the word.
    Where you can, reword the heading instead: gating it makes its own words a secret (Zelda,
    2026-12-23).
  - **A Ref section's heading is always-shown text, whatever its entries gate.** A Ref section
    has no `revealWhen` of its own: the Ref page draws every section's heading, intro and count
    at every level, its gated entries as "?" or left out. So a section held back whole is titled
    to tell nothing ("Later on", "How it ends"), never by the twist it holds: Symphony of the
    Night's "After the throne room" said the game goes on past that fight, and "Endings" that it
    has more than one. The count counts too: a section whose rows have no `done` or `item` reads
    "0/N" (N its rows) at every level, so "0/5" under the endings told how many; `badge: ''`
    draws none. The pack's always-shown test reads every section's title, intro and badge, and
    pins, for each section held back whole, its heading, intro and count as drawn, so a reworded
    heading needs a reviewer (mabelguide-ps1 SOTN-02, 2026-12-22).

## Pitfalls seen in real plugins: Spoilers

- **A checklist row with no `revealWhen` is a "?" until it's found.** At the default spoiler
  level (`left`) a row the game says isn't collected, with no reveal, is masked, so a set with
  nothing to keep back (Mario Kart 64's cups, Star Fox 64's planets, which Missions already names)
  opens as a page of "?"s on a new save. Don't paper over it with a reveal that always holds
  (`{ counter, gte: 0 }`): `spoilerProblems` then reads every mission title naming a row as a
  gated name given away, and the pack test refuses it. Say so in Limitations until the core lets
  a set call its names safe (Mabel #256). And give every row a `locationName` (or
  `locationId`): the sheet groups rows by place and falls back to the row's own name, so seven
  place-less rows drew as seven headings over themselves (Paper Mario's Star Spirits). Found by
  the correctness lens and the pack tests, mabelguide-n64#3 (2026-12-23).
- **Missions checklist before the check refuses it.** The catalogue check
  (`checkCatalogue`) refuses a `revealWhen`-gated title that an ungated mission, item or section
  also names (Sonic's "Emerald Coast" beside Big's gated one), and a `missionSections` entry with
  neither a `note` nor a `revealWhen`; gate a whole family alike or not at all. A story's steps
  can't be gated one by one, so leave out a step whose name tells what's ahead (a boss). And the
  README's `panels.missions`/`inventory` flags must match the catalogue: regenerate the support
  table with `mabel-plugin support plugin --built dist/<id> --write` (mabelguide-dreamcast
  0.2.7, 2026-12-20).
- **A Ref manual's sweep covers the pack's own older sections too.** Doom 64's always-shown Levels
  list named its four secret levels from a new game (mabelguide-n64#2). With no lasting record of
  levels reached, gate each secret level on `{ at: <its map> }`, in a section of its own: a gated
  entry in a shared section gives its header a count at Everything ("1/5"). Hold the names back
  from asset-build labels as well. A changed Ref section list also changes the README's
  `panels.reference` line and the support table: run `yarn build && yarn validate && yarn support`
  before the full check (2026-12-23).
- **A counter labelled exactly like a gated Ref title is hidden by the app's spoiler rule,** and
  its AI line dropped: test labels and AI lines with `unseenNames` and `namesMatcher`
  (mabelguide-ps3 0.2.12, 2026-12-23).
- **A card that names things has a test that runs the app's own holding back (`unseenNames`, `namesMatcher`) over it at every step, with nothing bought:** shops' cards in
  three games hid their own goods, and a longer page title that freed one gave its person away on a button in Chat (2027-01-01).
- **Where a thing's name changes as it is upgraded, or is its kind's name too, run `unseenNames` with the later form held:** the earlier weapons'
  plain names went back to "?" once a better one was carried (Secret of Mana, 2027-01-01).
- **A row that says where to buy a thing needs the proof its place needs:** the app doesn't look for places' names in those rows, so give it what
  the place's `reachedWhen` asks, and that the seller is there by then (Secret of Mana, 2027-01-01).
- **A name the game's own menu shows from the first minute is no spoiler:** check the menu in a
  fresh save before gating it (mabelguide-ps3 0.2.12, 2026-12-23).
- **"Area reached" can't rest on the area's name card:** it shows in one room, or never, so a player who
  came in by another door had the area's quests held back. Test it on every shared save, and look for
  what the game keeps of every way in; places worked out from the disc follow `data-licensing.md`
  (mabelguide-ps1, 2026-12-25).
- **Gate a section's heading with the quests in it:** a quest held back by its title still showed
  its name as the heading over an empty list (mabelguide-shipofharkinian, 2026-12-26).
- **Gate a grid's items, not the grid:** a layout with a `revealWhen` is drawn as a box with no heading. Give
  the grid a heading that names no twist, and look at the picture before writing the test (2026-12-27).
- **A chapter or step titled with a bare place name hides that place's exits** while it is held back:
  "Dodongo's Cavern" became "Inside Dodongo's Cavern". Then build the registry again where the repo makes
  it from the steps, or the map keeps the old names (mabelguide-shipofharkinian, 2026-12-26).
- **A gated title hides every text that contains it,** so never gate a bare word like "Woodfall" or
  "Piece of Heart": name the quest instead ("Woodfall's fountain") (mabelguide-shipofharkinian,
  2026-12-26).
- **A record can be set by the mode, not the player.** Boss Rush starts with every fight marked begun,
  and a randomizer hands out a boss's remains, so both named bosses nobody had met. Test each reveal
  on a file of every kind the game has, made by the decoder (2026-12-25).
- **Test "Only what I've found" without the dungeon's map:** holding it counts every room as found, so
  everything shows and the test proves nothing (mabelguide-shipofharkinian, 2026-12-26).
- **Next draws a step's picture at once.** A boss the step's title doesn't name gets a step of his own that
  opens in his lair, under a new id: a Reveal pressed on the old step would show him early. Judge his
  picture at the closed chapter's size, not the card's (2026-12-27).
- **A step that's done only by arriving somewhere comes back:** read its words as somebody who has already
  done it. "Turn the water the other way" undid the route the second time (Majora's Great Bay). Put the
  condition first ("If the whirlpool still runs ..."), from which switches the game keeps.
- **Tap "Show on map" at every step that keeps a name back.** It opens the pin's own place, whose map and
  name can tell the scene. Give such a step its own `revealWhen` and a goal pin (MAP-421) on the last place the
  player can see: it can mark any spot, so also the door out of the area they are in, without unmasking the
  exit's own "?" (Castlevania's Gold Ring, 2026-12-27).
- **A walkthrough step with no `revealWhen` is always named at the default level.** To keep one back until
  it is Next or done, set its reveal to its own `done`: the app shows Next whatever the reveal says. Where
  one flag opens many places at once (a second castle), test the default level with the flag just set and
  list what it names (2026-12-26).
- **A boss's page opens when his fight starts, not when he is beaten:** the player wants it during the fight.
  When you change what opens a name, change every row that carries it (pin, card, quest, Ref), and test with the
  names the map build gives, not a list typed in the test (Blasphemous, 2026-12-27).
- **A key or item held is no proof its giver was met:** some can be had another way. Open a person's name on
  the meeting's own record (Demon's Souls, 2026-12-27).
- **An item with a quest's name needs the quest's own reveal,** or the core keeps the quest's title a "?" until
  the item is held. Test with `unseenNames` and no area visited; a bottle's "Water" or "Fairy" hides common
  words the same way (The Wind Waker, 2026-12-27).
- **"Been there" names an enemy only if it was there for the player then.** Compare a place's lists by age or time
  before a visit counts as a meeting: a child was told of Big Poes, and ten more kinds (2026-12-27).
- **"May be named" and "has been there" are two questions, each with its own proof.** A step being over may let a place be named, and doesn't show that
  the player was there: many steps tick from another map, so search every map for what sets the mark (EarthBound, Super Mario RPG, 2027-01-01).
- **A boss's room is not its fight.** A name that waits for the room is told when the player first walks through it: four bosses of Metroid Prime and
  its sequel were. Wait for the fight's own mark, or the scan (2027-01-01).
- **Text that is the same on every save says nothing relative to the player.** "Later places" is false for one
  standing in one of them; "other places" is true (2026-12-27).
- **A set an older launch wrapper doesn't send is "unknown", and the Map draws unknown ground as explored.**
  Send a "was read" flag and hide the floor on it (`revealWhen`), or an update shows the whole world (2026-12-27).
- **Ids reach the page.** Give cells and goal pins ids that name nothing, and that don't move when a step is put
  before them (a short hash, not a position): a Reveal is kept by id, so a moved one uncovers another place.
- **The app holds back an unvisited place by its whole name only.** "Shevat's Three Rocks" and the pin
  "Taura's House" showed in the first hours, for the places are "Sky City Shevat" and "Taura's House &
  Mahanon". A quest or Ref entry that shortens a place's name takes a `revealWhen`, and a pin an `area`. Test it
  as Xenogears' XG-28 does: decode the first minutes and match what Ref and Side Quests draw against a list of
  late names (mabelguide-ps1, 2026-12-29).
- **A quest told as two, left and done, gives both the same `revealWhen`,** or the done one's title names the other
  before its time; and a section of quests all held back takes one too, or a new game shows a page of "?" (2026-12-29).
- **A pin that names a thing not carried yet is a "?",** though Ref names the same thing: nineteen herbs and boxes of bullets on one floor of
  Resident Evil 2. Give what spoils nothing a `revealWhen` that always holds, and its label to `spoilerProblems` as `allowedNames` (2026-12-29).
- **`allowedNames` is only for what is never held back.** Resident Evil 2's held every weapon, so the spoiler test agreed with a Manual that named
  the whole arsenal in the first minute. Open every Ref section at the first minute and read it as a newcomer; a list with the last weapon in it,
  or shells for a gun not found yet, is the fault (2026-12-30).
- **A pin that opens a place carries its name:** give a dungeon's door `revealWhen` he has been in, or a new game's map names them all.
- **Look at a group that is often empty while it is empty, in the app.** Gated on its own slots it leaves a "?" with a Reveal on the page
  all game: a dungeon's keys outside it, or "Switched off" while all is on, with every test green (Super Metroid, 2026-12-31). Give it
  a `revealWhen` that always holds and a `when` on each slot, or make it a `counters` row with `hideMissing`.
- **An unnamed mark still gives a place away:** a boss not met hides its mark as well as its name (`hiddenWhen` beside
  `revealWhen`), or a diamond on the unseen part of a dungeon says which room is his (A Link to the Past, 2026-12-30).
- **A place told of in a flashback isn't reached by it.** Final Fantasy VII's World Map named Nibelheim as the player left Midgar, for its
  fields are "reached" from Kalm's story on. Hold each name on a world map against the step that first sends the player there (2026-12-30).
- **A page that waits holds its title back everywhere:** every Inventory group, counter and quest whose title has that name in it reads "Not seen yet"
  too. Pages called "Edea" and "Irvine" did it to the party's own lines, and a Ref entry titled with a level's bare name did it to Missions ("In Stone Hill"
  doesn't, Spyro the Dragon). Use the full name, or a title nobody else has, never `allowedNames` to
  quiet the check, and test that no group's title holds the title of a waiting page (Final Fantasy VIII, 2026-12-31).
- **"Met" has one answer, in the reader.** Ref, the Map's mark and the live creature each had a rule of their own, and disagreed. Then read every text at an early state,
  the pins' too: two pin texts named colours not met yet, beside counters that were hidden (Pikmin, Pikmin 2, 2026-12-31).
- **A door is named from outside only once he may know it, and who stands inside waits for their own time.** Ask both whenever a door is given a place
  to open.
- **A chat question never quotes `{location}` where two places share a name:** it is held back while either is unseen, so nearly everywhere (Final Fantasy VIII, 2026-12-31).
- **Every new page gets the test on a state that has met nothing:** no place, person, colour or creature is named. Next hid an area that the page of
  equipment, made later, named; the Map named a big creature the Manual hid, and two people passed the picture (Pikmin 2, 2026-12-31).
