# Ref manuals and guides

Read when you write a walkthrough, a Ref manual or hint text.

- **A guide (sdk >= 0.4.1):** a story game can carry a `walkthrough` (chapters of short steps,
  shown at the top of Missions, the next step's title with its directions behind a Hint) and
  Reference rows that name their `item` (its icon, a tick once held, greyed until then; the
  inventory's tapped slot shows the same entry's summary and notes), a one-line `summary` and
  details that open on tap
  (where to find it, `needs`, a `pinId` for Show on map). Ship of Harkinian's
  `catalogue/walkthrough.ts` and `catalogue/guide-reference.ts` are the worked example. What
  that taught:
  - Write a master walkthrough in your own words first, in the repo's git-ignored
    `private/<game>/master.md`, from sources kept beside it in `private/<game>/sources/`; cut
    the catalogue's short steps from it, and run `mabel-plugin overlap` on both.
  - Gather sources from at least three independent sites (`private/<game>/sources/<site>/`
    or `<site>-<page>.txt`): `mabel-plugin overlap` fails with fewer. Why: on 2026-12-15
    The Wind Waker's guide was written from 113 pages of one wiki, and a fact the review
    doubted had nothing to be checked against.
    `overlap` matches six words exactly, so a source's sentence with one word swapped ("Wait
    until his claws stop moving", from "Wait until Nipper's claws stop moving") passes it, and an
    OCR'd guide's misread letters hide a match too. Reword a tip until its sentence is your own,
    not until the check goes quiet (Banjo-Kazooie's data-licensing review found six such lines,
    2026-12-21). A booklet's short captions (a character's line beside their picture) are where
    the OCR misreads most ("fo" for "to"), so a copied run there passes `overlap`: read them
    against your text by eye (Paper Mario's Twink line, 2026-12-21).
  - **Read the game's own booklet first, the US one where there are several.** It gives the page
    order, the topics a new player needs and what needn't be held back; the code then settles each
    fact. Symphony of the Night's Ref was written from guides, and the booklet, read last, still
    added what each sub-weapon does and what ends poison, a curse and stone (mabelguide-ps1
    SOTN-103 to SOTN-105, 2026-12-25).
  - **Two playable characters: check each item fact in both characters' code**, and say whose it is
    on any card both can see. Alucard's Holy Water card described Richter's flames, and a cost was
    given for one where the other's differs (mabelguide-ps1, 2026-12-25).
  - **Read which release a guide walks before counting it.** A guide site files a guide under
    every platform the game came out on; the guide's own header says which it covers ("Platform:
    Wii"). Sonic Unleashed's three GameFAQs walkthroughs, filed under PlayStation 3, all cover the
    Wii and PS2 game, whose stages, fights and enemies differ from the Xbox 360's. A fact the
    releases share (the story, a boss's name and country) counts where a source on the pack's own
    release agrees; a tip, a button, a stage list or a first appearance doesn't (mabelguide-xbox360
    SU-22, 2026-12-21).
  - **A story page from general knowledge is held against the game's own text on the disc before it counts.** Of Pikmin's, two
    statements were wrong and two belonged to Pikmin 2 (2027-01-01).
  - **Fetch sources that serve plain pages, and never work around a bot wall.** GameFAQs,
    StrategyWiki, the Fandom and wiki.gg wikis, IGN, Neoseeker and SuperCheats answer a script
    with a challenge page (403); fetching their archived copies instead was refused as getting
    around them. Look for guides that serve plain HTML: for Symphony of the Night, Gamer Corner
    (`guides.gamercorner.net`, whose area pages list every found item with how to reach it and
    its map cell), LevelWinner, Ludo.guide and old fan sites. Save each page with its URL and
    the date at the top. A list of links read in zsh goes through `while read`, never an
    unquoted `$var` (one word: every page fetched as one bad name, 2026-12-17).
    For an older game, archive.org's search API (`advancedsearch.php?q=<game>+AND+mediatype%3Atexts
    &fl[]=identifier&output=json`) finds the scanned instruction booklet and the official player's
    guides, each with OCR text beside it (the "find a scanned guide's text" pitfall below): for
    Banjo-Kazooie, with StrategyWiki, the Fandom wiki, GameFAQs and TCRF all walled, the US and
    PAL booklets, Nintendo Power's and Prima's guides and a magazine tips book made five sites
    with Wikipedia (mabelguide-n64, 2026-12-21).
  - **Check a controls table's buttons.** A wiki draws them as pictures, so its saved `.txt` has
    empty cells: read the `.htm`'s `<img alt>` (StrategyWiki's "A button", the Sonic Wiki Zone's
    "XboxA"). A scanned manual's OCR turns the PlayStation's face buttons into `@`, `®` and `©`:
    tell them apart by the moves that share a sign, and count a row as agreeing only where the sign
    is legible. A control the sources don't name alike three ways is left out of the pack's controls
    text and named in the README's Limitations (mabelguide-xbox360's How to Play, SU-21, 2026-12-21).
  - **Directions: draw the rooms, trace the route, and start each step where the last one ended.** A
    step in Symphony of the Night sent the player up a dead end until it was checked against the
    disc's layouts, which a test now holds the words to. Name a lever by what it starts ("Lever:
    starts the elevator"), and a tip that needs an item says "if you have it" (mabelguide-ps1
    SOTN-70, SOTN-75, 2026-12-24).
    A way through a room is read from every door of it and every moving platform's path points, the next
    rooms' included, not from the one platform the question names: Woodfall Temple's boss key step named
    the wrong ledge until a test on the archive held its doors and lift (Majora's Mask, 2026-12-27).
  - **A manual's story can open by the game's own progress flags.** With no walkthrough to
    reach, gate each part of The Story So Far, and the people and enemies first met in it, on the
    flag the game sets when that part opens (Sonic Unleashed: each country's open-on-the-globe
    flag, the last battle on the final boss's clear), and test a save just past each flag: its
    part opens, the next stays back (mabelguide-xbox360 `manual.ts`, SU-19). Where the sources
    disagree on the order parts open in, each part's text stands alone: no "with the professor
    free" in a part that may open before the rescue. Pin each person's first part in the test as
    a literal, not through the lookup the code makes.
    A part whose own flag the pack hasn't seen set in a run (a note door, a final door) opens on
    `all` of that flag and a proven one before it (every world's entrance): a misread bit can
    then only hold the part back, never tell it early; a person first met behind such a flag
    waits for the next proven one (Banjo-Kazooie's Brentilda, past the first note door, waits
    for Treasure Trove Cove's entrance beyond it). Title a gated person "Name, the description"
    ("Chimpy, the monkey") where the bare name is an always-drawn mission title, or
    `spoilerProblems` flags the mission (mabelguide-n64 `manual.ts`, BKREF-02, BKREF-03). Then
    test always-shown text by each gated entry's own name (the title before the comma), less the
    names the pack draws at every level anyway (item labels, counters, mission titles): a test
    by full title passed "Mumbo's spells" and a bare "Snacker" (BKREF-05, the test-quality lens).
  - **A game with one story-progress value gates on its named values.** Where the decomp keeps
    the story as one counter (Paper Mario's `StoryProgress` byte), each part opens at its
    chapter's first value, a partner at the value named for their joining (taken with their
    party slot, unproven), a boss at its `DEFEATED_` value and a freed helper at the chapter's
    rescue value: add the names to the addresses spec's `constants` and regenerate, never type
    the numbers, and write them out as literals in the test (mabelguide-n64 `paper-mario-64/manual.ts`,
    PMREF-02, PMREF-03). Title a chapter's part apart from its mission ("Chapter 1 begins"): the
    mission title is drawn before the part opens, so `spoilerProblems` reads it as naming the part.
  - **A pack that already holds its levels back opens the manual's parts by the same reveal.**
    Where a level's mission, layout and Ref entry already share one reveal (Donkey Kong 64: a
    golden banana found there), export that function and gate the level's part, boss and enemies
    on it, so `spoilerProblems` reads the part and the level's title as one gate. A person caged
    in a level opens on their freed flag `all` with that level's reveal: the entry names the
    level. A purchase the pack doesn't read (Cranky's potions) is told with the one who uses it,
    once freed, and the gap goes in the README's Limitations; don't add a memory read for the
    manual alone. In the playthrough sweep, count the gated missions' titles (the level names)
    among the names held back, not only the manual's people, and check the ending's words in
    gated text too: the last part opens before the fight (mabelguide-n64
    `donkey-kong-64/manual.ts`, DK64-02, DK64-05). A booklet's level pages are prose like its
    Story: parts written from them kept their order and adjectives ("grimy", "rusty", "edge
    round") at 0 `overlap` runs, so give the writer facts per level, not the page.
  - **With no proven flag, a part waits for the Reveal.** A part whose flag no run has proved
    (an evidence group still off) is gated on that flag anyway: left out of the state, it reads
    unknown, so the part stays a "?" until the player reveals it, and opens by itself once a run
    lifts the group. Test both: the shipped state (flags absent) holds it back, a state with the
    flags read opens it just past its flag. A game whose arcs run in any order and whose sources
    don't agree three ways on which quest opens each arc may hold them all on the final story's
    own quest while it is unread (Legend of Mana, mabelguide-ps1 `manual.ts`, LOM-02), but that
    gate would open unplayed arcs once read: add a test that fails when the group is lifted
    while the arcs share one gate. The people the game's own manual
    introduces are safe to name from the start, at the manual's depth: their twists go in the
    gated parts, and a test of always-shown text against a twist-word list keeps them there.
  - **Say the gate with the sdk's helpers, not by hand (sdk 0.27.0, SPOILERS-32 to 35).** A
    part only the player's Reveal opens takes `revealOnly('why')`, not a flag left out of the
    state (that opens by itself once a run reads it). A flag no run has seen set takes
    `openAfter(flag, { atLeast: provenCondition })`, and the pack test asserts
    `unpairedUnprovenGates(catalogue, unprovenFlags)` is empty so the next manual can't forget
    the pairing. The pack's `spoilerProblems` call passes `{ entryNames: true, allowedNames }`:
    it then scans always-drawn text for each gated Ref entry's name (the title before the
    comma) as well as its title, and `allowedNames` is the pinned list of names the pack draws
    anyway (labels, counters, mission titles), as a literal.
  - **A door's or key's flag no run has seen set goes with what the door asks.** Where a part
    opens on a save bit read from the decomp's constants but never seen set, take it with a
    proven value the bit can't be set without (Super Mario 64: each star door's bit with the
    stars that door asks, `savedStars`, read in a run), so a misread bit opens a part only for a
    player who already holds those stars; test each part opening alone just past its gate, and
    staying back with its bit but one star fewer, and with the stars but no bit
    (mabelguide-n64 `plugin/super-mario-64/manual.ts`, SM64REF-02).
  - **A booklet's prologue can be wrong about the game; the pack's own data can't be.** Super
    Mario 64's booklet says the Toads are missing, and three sources repeat the prologue, but the
    castle is full of Toads and the pack pins the ones that give stars. Before the manual says
    who is gone or where something is, check it against the pack's own pins and catalogue.
  - **A character named inside an always-drawn heading is titled apart.** A course heading "Big
    Boo's Haunt" names a gated "Big Boo", and `spoilerProblems` flags it though the name is no
    secret: title the entry "Big Boo, the ghost of the house" (or "Boos", "Whomps"). The
    reveal-word test that skips names drawn anyway pins the skipped list as a literal, so a new
    label can't quietly drop a gated name from the check (mabelguide-n64 SM64REF-05).
  - **Test the manual over a playthrough, not one list.** Build the saves a step at a time
    (each the last plus one item, pearl or boss bit, decoded from fake memory as the live pack
    reads it), pin which part each step opens and the step each person is first named at, then
    assert at every step that no entry shown names a person, enemy or twist whose own gate isn't
    met there (mabelguide-gamecube `guide/manual.test.ts`, TWW-54). It catches a boss tip naming
    an ally met later (Gohma's fight and Valoo), which an always-shown twist list never reads. A
    How to Play entry for an item takes the item (`item: id`, found once held) and no
    `revealWhen`: a gated title becomes an unseen name, and `spoilerProblems` then flags every
    walkthrough step that names the item ("Buy a sail"). Where an older test holds the pack's
    Ref to a stricter always-shown rule (The Wind Waker's TWW-48: no twist even at Everything),
    append the manual beside the sections it reads and say in its comment which test covers the
    manual. Give each gate its own step: a dungeon's item and its boss's beaten bit in one step
    can't tell which one a boss is gated on (Jalhalla and the Mirror Shield). Run the sweep again
    on the shipped evidence groups and pin, as literals, where a part reads unknown there.
    Assert a name stays named at every later step. A person whose name already has a pack-wide
    gate (STORY_NAMES) takes no "met in" field of its own: the field is never read, so it drifts.
    Number the criteria with the game's own spec prefix (TWW-51), written in its spec: a prefix
    no spec defines (TWWREF) is traced by nothing (the test-quality lens, 2026-12-21).
  - **Read a booklet's prose against your text by hand, a sentence at a time.** `overlap` counts
    shared runs of six words; run `mabel-plugin overlap <sourcesDir> <files> --paraphrase`
    too: it lists each sentence of ours with 0.6+ of its content words (4+) in one source
    sentence, beside that sentence, for you to read. It is noisy and never fails, so it points
    at what to read and clears nothing. A retelling that keeps the booklet's order, images and one fact per
    sentence passes it with none and is still the booklet's text. Write a Backstory from the
    facts alone, with the booklet shut: a new order, your own pictures, none of its turns of
    phrase ("the dark one", "golden power"). The same goes for a control hint cut from the
    booklet's page ("sail with the wind behind you"). Why: The Wind Waker's first Backstory
    passed `overlap` at 0 runs and the data-licensing lens still found it the booklet's prologue
    sentence by sentence (mabelguide-gamecube, 2026-12-21). A translation passes both checks at
    0 too, as they compare words in one language: Vagrant Story's first story parts were the
    Japanese Wikipedia's plot rendered into English clause by clause, in its order and with its
    images, and only the data-licensing lens caught them (mabelguide-ps1, 2026-12-22). Take
    only facts from a source in another language, and write each part as a recap of where
    things stand, not as the article's run of events. Synonyms hide an English source's frame
    the same way: the rewrite still followed the English article's sentences ("escapes with his
    accomplice Hardin … leaving" became "slipped out with his lieutenant Hardin … leaving") and a
    guide's bios, field by field. After `overlap`, read each story sentence beside the article's
    plot and the guide's bios, and recast any that keep their who-with-whom order. Characters written from a booklet's
    blurbs go the same way ("not a Belmont by blood"): give the writer a list of facts per
    person (mabelguide-ps1 SOTN-44).
    Per-character plot sections are the trap's commonest shape: Japanese Wikipedia's ストーリー
    entries and Italian Wikipedia's Trama per character are each a ready-made "start of the
    story" part, and Sonic Adventure's first draft rendered them clause by clause ("lives alone
    … bored … a bird crashes into her"; "one night Froggy grew a tail, swallowed the lucky stone
    … ran off") while passing `overlap` at 0 (mabelguide-dreamcast SA-15, 2026-12-22). Read
    every `*-start` part beside that wiki's entry for the character, and keep to one state
    sentence plus at most one fact where a source tells the part as a run of events.
  - **Write the pack's skeleton first, then brief the writer.** Lay out the chapters and steps
    with every `done`, `needs`, `pinId`, `locationId` and `revealWhen` wired and `'TODO'` text,
    plus a guide test that fails while any `TODO` is left; the writer fills only text, so the
    wiring stays the game's and the test says when it's finished. Give the brief the facts the
    decomp or disc already settled, marked as overriding any source (mabelguide-ps1 SOTN-30).
  - **Before writing a Where line, ask the disc where the thing is.** A probe of each stage's
    layout (Symphony of the Night's relic orbs, entity 0x0B) gave the zone of 20 relics, where
    the pack's old Where lines, written from memory, had never been checked against anything,
    and the guides then gave the room. A test that every Where line starts with its zone's name
    keeps the line honest when the room detail changes. A line about the game's own screen names the run's picture or the
    drawing function it is from, or is left out: two games had the numbers over a load the wrong way round (Pikmin, 2026-12-31).
  - **Where guides disagree on a number the game computes, read the comparison in the code,
    not its comment.** One guide gave 185% for Symphony of the Night's best ending, others
    "about 196%"; `boss/rbo6/e_conclude_fight.c` compares `g_RoomCount > 1846`, which the map
    shows as 196.0%, while `include/game.h`'s comment beside the ending names reads the other
    way. Derive the text's figure from the constant in code (`roomsToTenthsOfPercent(1847)`), so
    a test holds it.
  - **A tip found in one guide only waits for the game's code or a second guide** before it is written (Silent Hill, 2026-12-29).
  - **A walkthrough step's title is a name `spoilerProblems` guards,** and Next shows it before its
    own `revealWhen` is met: `next-step.test.ts` (every scaffold) plays the guide as Next. A boss step titled with
    the bare boss name ("Olrox") makes its own zone's name ("Olrox’s Quarters") in a chapter
    title or chip read as a leak; title the step by the act or the room ("Olrox’s arena").
  - **A step's first sentence names the place its way starts from,** never "the arena" of the step before:
    the player reads it alone, from anywhere. Hold it with a test over every step (mabelguide-ps1's
    `guide/guide.test.ts`, SOTN-154, 2026-12-27).
  - **A dungeon goes room by room,** each room's floor and door named, with every key's finding and spending, one
    step per thing the save keeps. For each door read what opens it (a cleared room bars it), and for each foe
    what hurts it, in the game's source. Then **a second reader follows every step against a guide and the
    source**, counting keys: two fresh readers who only read the texts passed ten wrong lines (a sword for a foe
    only fire kills, a torch not yet lit). What the archive tells, a test holds (mabelguide-shipofharkinian's
    `dungeon-steps-archive.test.ts`, 2026-12-28).
  - **A chapter's chip is offered while the chapter is open:** `when` = in one of its zones, the
    story chapter before it done (begun) and its own last tracked step not done, with the
    chapter's own `revealWhen`, built from the walkthrough so the two can't drift (mabelguide-ps1
    `guide/chips.ts`). Without the "begun" half, a zone shared by several chapters offers all
    their chips on the first visit, each prompt claiming relics the player doesn't hold. Test
    a new game's first zones offer none of the later chapters' chips.
  - **A chip names the task, never its boss or its reward** ("Clear the Fire Temple"), for a chip whose
    label holds a name not yet revealed is hidden until there is nothing left to ask. Test both halves
    over story saves, in every place: nothing given away, and each chip offered before its task is
    done. The Zeldas' first fix tested only the hiding, and hid all 14 dungeon chips (2026-12-26).
  - **A question about "here" or "near" has the place in its `when`,** not only the story's step, and its test
    stands the player in the place and out of it (Super Mario RPG, 2027-01-01).
  - **"Save here" needs a save point there.** A test takes every line that says to save, and looks for a save
    point's pin in the place it names, or in the step's own: several had none (Super Mario RPG, 2027-01-01).
  - **The sdk counts a chapter behind once its last tracked step is done.** A chapter the player
    takes in any order (five guardians, a castle's optional finds) ends on a closing step whose
    `done` is the `all` of the steps above it, or the next-step card moves on when the last
    *listed* step falls first. Put a step the route can skip (a ring before or after a boss)
    after the step it is often skipped for. Test it with `findNextStep` on "everything done but
    these" states.
  - **A time-attack or event flag's place comes from the code that sets it**, not the step it
    sounds like: SotN's "final save point" record is set on one cell of the Black Marble
    Gallery, not in the last chamber, so a step on it would tick during the relic hunt. Nor does its name say
    when: a ride's mark is set as the player gets in. Read the events on until they are free to walk, and take
    the last mark (Super Mario RPG, 2027-01-01).
  - Draft the text with the `guide-writer` agent (`.claude/agents/guide-writer.md`, on
    Sonnet): it writes the master and the catalogue's titles, texts and summaries, passes the
    overlap check, and hands back the steps that need wiring and the facts to check. Then wire
    the conditions and pins yourself from the game's code, and check each listed fact against
    it: rewording is cheap work, a wrong order or flag is what a player acts on (2026-12-09).
  - Ref is for what the inventory can't show (songs, secrets, spells, how the game works). An
    item already has a slot, and its slot's detail shows its Ref text, so don't give items a
    Ref section too; a set worth a checklist (Pieces of Heart, bottles) gets a collectible set
    whose counter opens it from the inventory.
  - Where an item is comes from the game's data where there is any (SoH's randomizer location
    table names every vanilla check's item, scene and chest flag), not from a guide or memory:
    it put two Spirit Temple chests on the Desert Colossus map, which no walkthrough said.
  - A step done by an item accepts its upgrades: a save shows only the newest (the Ocarina of
    Time replaces the Fairy Ocarina, gauntlets the bracelet), and a shield can burn. Give such a
    step `done: { any: [...] }`, or the next-step card sends an adult back to the forest.
  - The next step is in the first chapter not yet behind the player, and a chapter is behind
    once its **last tracked step** is done. So end each chapter on the step that proves it's
    over (the boss's reward), and keep steps that can be done early out of a chapter's last
    place. Chapters the game lets the player take in another order (OoT's temples) each stay
    open until their own last step, so the card goes back for one skipped.
    A last step that can be done with an earlier one still needed (the eighth shard, a cavern entered without
    its song) drops the earlier one for good: its `done` also asks for what the story still needs.
  - **What the game takes away or swaps for a fight (items, songs, the whole record) sends Next back: play
    the walkthrough through the climax with them gone.** Assert that Next stays and no step, quest or name
    is undone. The Wind Waker empties the bow's slot on its last roof and hands back the first fight's
    things for each rematch, so ask what was ever got, by the game's own record of it, or for what was done
    with the thing (mabelguide-gamecube's `guide/conditions.ts` `held`, 2026-12-27).
  - **A step ticked by a scene has a second way to be done:** what can only be had after it. Play the steps
    with every scene left out: Next is always past the step just done (2026-12-27).
  - A step's pin is looked up on its `locationId`'s map, the chapter's unless the step names
    one: a dungeon's chest in a chapter named for the town outside needs its own.
  - **In a game with days or cycles, check each person and object on every day,** and write each
    step for a player who has just reset the cycle: what is shut again, what they keep. A `done`
    marks what a reset wipes apart from what the save keeps (`thisCycle` in
    mabelguide-shipofharkinian's Majora's Mask `walkthrough.ts`), or a finished step comes back.
  - **Before calling a step untracked, look at the scene switch flags the pack already streams:**
    a door opened or a web burnt is often one of them (2026-12-25).
  - The guide describes the plain game: a run whose variant is `shuffled` (or undeclared) gets
    a note in its place, so declare every variant the decoder emits.

## Pitfalls seen in real plugins: Ref manuals and guides

- **A step lists everything it can't be done without, and an errand it hides is a step of its own.** Test
  it: walk the guide from a new game with only what earlier steps give, and fail on an item a step's
  words name that is in neither its `needs`, an earlier step nor what it gives (a short table holds
  the exceptions, each with why). What gets used up is in `needs` even when an earlier step gave it.
  Why: Majora's Mask sent the maintainer to break ice "with bombs from West Clock Town" with only the
  bow under Needs and no step to buy a Bomb Bag; the same test then found 20 more
  (mabelguide-shipofharkinian's `plugin/step-needs.test.ts`, 2026-12-27).
  - Holding an item's slot isn't having any left: a step that uses bombs reads the count, not the bag.
  - "Ticked by something later" needs proof that the later thing can't be reached without the item.
- **For each step, ask who or what must already have happened for this person, door or fight to be
  there, and name the step that says so.** No item check sees it. Read the actor's create check and
  the room's story layers, or the part's script, and compare the step with the side quests, which
  often know. If nothing earlier sends the player, add a step, ticked by that event or by anything
  that can only come after it, and put the mark on what comes first. Why: The Wind Waker sent Link
  to pirates who hadn't come and to a Tingle still in jail, and Demon's Souls marked a fight that
  can't be won yet (2026-12-27).

- **A Reference panel states rules, not tables.** "Game rules stated as text" (2026-12-06) covers
  a single rule the player reads: a cap, a cup's level limit, an unlock. A whole gameplay table
  restated as text (a type chart, a damage table) is still the table: leave it out until the
  maintainer rules, even when a gated test proves the text matches the ROM (Stadium's type chart,
  2026-12-08). Put a rule in only when two published sources agree; write "listed in badge order",
  not "in this order", unless the game is shown to enforce it. A rejected draft must not reach the
  pushed history: squash it away before the release.
- **Check hint facts against a walkthrough, and test hints for quoted labels.** Generated hint prose
  invents plausible detail: TS2's Siberia hints had the filing cabinets burnt by shooting "red fuel
  drums" in "four rooms", where the game has five cabinets you open and burn with timed mines,
  and a dish "console" where you stick a mine on the dish. Write each fact from a walkthrough
  (a GameFAQs FAQ, often mirrored as PDFs on video-games-museum.com; the Wayback Machine serves
  pages that refuse fetches; StrategyWiki answers 403; zeldadungeon.net blocks automated fetches
  behind a bot challenge, but Zelda Wiki serves wikitext at
  `https://zeldawiki.wiki/wiki/<Page>?action=raw`, following a `#REDIRECT` stub to its target),
  in your own words, and name it in the commit. Add a test, gated on the local labels file, that
  fails when a hint holds a label whole,
  a quoted multi-word piece of one, or a five-word run of one; pin its matcher on made-up labels
  so it runs everywhere (TS2, 2026-12-05).
- **Fact-check every level's hints, not only the one caught.** The other nine TS2 levels were
  invented the same way: a getaway car behind the club (it comes down the street early on), a
  Jacque who drops the crystal (it sits on the altar), a "police precinct" upload (it's a
  computer inside the lab), fire against Stone Golems (trapdoors and grenades). Walkthroughs
  split by difficulty (bomb, poster and golem counts, where the crystal is), so say which
  difficulty a fact holds for, or leave the number out. Drop `obj_N` ids from hint text: the
  player never sees them. Then compare the hints with the walkthrough texts and reword any run
  of six or more words they share: `mabel-plugin overlap private/<game>/sources <files>`
  lists each run with its line and source, and exits 1 while any is left; with `--paraphrase`
  it lists the sentences that follow a source sentence with words swapped, to read (#209). Keep the texts in the
  repo's git-ignored `private/` (or a scratch folder), never anywhere else in the repo or a
  worktree (TS2, 2026-12-05; `private/` decided 2026-12-08): name the sources in the commit
  message only.
  `plugin/tracked-documents.test.ts` fails on a tracked PDF, HTML, Word, RTF, EPUB or TXT file
  outside licences and `fixtures/` (data-licensing rule, 2026-12-05).
- **Invented hints name the wrong tool, place and method.** Perfect Dark's hints were wrong on
  almost every mission: a Data Uplink on cleaning robots (two consoles start them), Mining
  Explosives on a hangar door (a technician's key card), a security "booth" with biometrics, a
  saucer-hangar medpack, made-up `X=…, Z=…` coordinates. Never put coordinates or button names
  in hint prose unless the plugin's own data supplies them. A game's briefings are often in its
  language banks; the decomp's extracted text lets you check them locally, but cite a public
  copy (the LP Archive shows PD's). When no walkthrough covers a level (PD's Pelagic II), write
  only what the briefing says and keep it vague. Run the run-comparison after every rewrite:
  writing from a walkthrough copies its phrases (PD's first rewrite shared 41 six-word runs with
  its sources, against 6 before). Where an extractor already reads the labels from the player's
  file, the quoted-label test can call it directly, gated on the input's env var (PD, 2026-12-05).
- **When sources disagree on a number, leave it out; and find a scanned guide's text on
  archive.org.** Body Harvest's Mutant comes from six harvested people in the Prima guide and
  eight in Wikipedia, so the reference says "too many". Archive.org keeps OCR text beside a
  scanned strategy guide (`https://archive.org/download/<id>/<name>_djvu.txt`, the names listed
  at `https://archive.org/metadata/<id>/files`): read that when the PDF tools aren't installed.
  `revealWhen` means unlocked by progress: the Reference panel counts an unmet entry as locked
  ("Not yet", the N of M unlocked count). Gate an entry only on progress the state records,
  never on where the player is now (Body Harvest, 2026-12-07).
- **When a hint correction disagrees with the game's code, the code wins.** A reviewer said MM's
  barn defence starts at 2 AM; the invasion actor runs from `CLOCK_TIME(2, 30)`. Check timings and
  rewards in the decomp (the Oceanside Spider House's wallet is chosen by the day it's paid out),
  then name a walkthrough that agrees (2026-12-05). A giver's hours are the door's as well as theirs:
  read the door's own schedule too. Majora's Mask's Madame Aroma is in the Milk Bar until late, but
  from 10 PM its door wants Romani's Mask (2026-12-25).
- **Check a text that places something against the room it is in,** read from the game's files (its
  chest, enemy or pin), never by searching your texts for floor words. Why: such a search passed
  "in the deepest pit" for the Lens of Truth, whose chest is level with the well's way in
  (2026-12-25).
- **Write a Ref panel's rules from the game's code, and check the instructions in the ROM.** With
  the guides behind bot walls, Bomberman Hero's pickup panel came from its pickup routine instead:
  one `switch` on the touched object's type (a jump table of 25 cases) says what every pickup
  changes and its limit (`slti at, t3, 200` for the gems that grow the health bar, which the
  README had credited to hearts). The replay confirmed it (the bar grew exactly where the gem count
  wrapped past 200). The code is loaded linearly from ROM 0x1000, so a gated test can decode each
  quoted instruction in the player's ROM (see "by what it does", below). State a threshold table as the rule it encodes ("gold
  needs every stage at 5": the first threshold is the stage count × 5) and leave its other values
  out: they are gameplay values (mabelguide-n64, 2026-12-07).
- **In written Ref text, "Name: fact" notes break a reader's sentence chain.** A list of
  "<person>: <what they do>" lines reads as a table, not a story: write sentences that follow
  on from each other (mabelguide-ps1 0.4.23, the Chrono Trigger rewrite, 2026-12-22).
- **An obstacle's `needs` opens its card by itself**, whatever `done` says: "Open to you" once every
  item listed is held. Something only an adult, a form or a full magic bar can use goes in a row
  that shows once held, and in `done` with its limit, never in `needs` (2026-12-26).
- **What breaks, melts or opens a thing is its hit mask in the decomp, not its look.** Read the
  actor's collider flags and its check of what hit it before writing "needs": two item lines had Fire
  Arrows melting red ice, which asks for the blue flame's own actor, and a hammer breaking every
  cracked floor (2026-12-26).
- **Before "no source says", read what the port itself adds.** Ocarina's side-hop and back-flip
  buttons are in the port's `z_player.c`, and Ship of Harkinian saves a beaten count per enemy, a
  record of what the player has met that the original game doesn't keep (2026-12-25).
- **Name each How to Play row's buttons for the pad picture** (`minSdk` 0.36.0; the fields are in the
  sdk README's 0.36.0 entry).
  - `pad` is the pad the game's own text talks about; keyboard and mouse text gets none.
  - One row a use, its gate kept, so a button never tells of a move the player hasn't got.
  - Take each form's buttons from its own step function in the decomp, one proof a row (copy
    mabelguide-ps1's `controls-decomp.test.ts`), else from the repo's record. Unknown: leave the row
    without, never guess.
  - A row for one form or one place needs a `when` that says so, or it reads as the button's main use.
  - Characters or forms with their own moves are an entry each with its own `pad`.
  - From 0.37.0 a row says what a move takes: `needs` (items, all of them; another way is another
    row), `also` (what isn't an item: "a shield in that hand"), `revealWhen` (not shown until
    learnt) and `sequence` (the motion before the press, written for facing right).
  - **Write no "?" row for a button that waits for an item:** Mabel draws it (PADREF-100 to 103), from a
    row whose `revealWhen` holds a `has` of every item in its `needs`. Whatever else holds the move
    back goes in the same `revealWhen` (a story flag, a cast, or that another
    hero is played): that part stays back at every spoiler level, with no "?". Why: a pack's own
    "?" rows also hid the moves of a player who had asked for everything (2026-12-31).
  - A `sequence` step (a row's or an entry's, a song's included) may be `c-up`, `c-down`, `c-left`
    or `c-right` for the N64's C buttons: drawn as the arrow, named "C-Up" and so on. `up` and the
    rest are the D-pad, so an ocarina song written `up` reads as the D-pad. The sdk that adds
    these (PADREF-97) is the plugin's `minSdk`: in a Reference entry's or moves page's `sequence` an
    older core prints the words as text; in a pad row's `sequence` it refuses the pack (strict schemas).
- **Lay Ref out as a manual with `manual`** (`minSdk` 0.37.0; sections and kinds in the sdk README's
  0.37.0 entry): name only sections that have something to show, in the order a player needs them.
  - **The same tabs, words and order in every manual:** Story, Characters, Controls, On screen, then
    what the player collects in the game's own words (Relics, Songs), Enemies, and last the pages only this
    game has. Leave out one with nothing to show, never rename or move it. A test in the plugin holds the
    order. Why: three manuals matched only because they were built side by side (2026-12-26).
  - Look at a new player's save first: one relic in a grid looked broken where 27 looked fine.
    Look again after each new gate: holding back one name left a page of eleven "?" cards.
  - Set it beside the last game's manual, page by page, and look over maps built by the last release.
    That found pages with no opening line, and an Enemies page that is empty until a rebuild. A test
    holds the opening line (`ref-pages.test.ts` in mabelguide-shipofharkinian).
  - A page's `revealWhen` counts what is held, not only what the story did, or an item found out of
    order leaves its page hidden (2026-12-26). And it survives a fight that swaps or takes the player's
    items: put each new page through the test that takes things away (The Wind Waker, 2026-12-27).
  - A held-back title blanks any text that contains it: "Bat form" hid the bat's moves, and a place
    called Menus hid "In the menus". Name the sets, then run `spoilerProblems` at once.
  - Run the repo's whole test suite before the first commit: the pad, registry and live tests that
    a manual breaks sit outside the pack's folder.
- **Mark an optional chapter `optional: true` and give areas `reachedWhen`** (`minSdk` 0.37.0): Next
  passes over an errand while the story has a step left, and an existing save on a new device
  knows the areas it has been to. Put optional chapters after the story, and test what each story step
  reveals, not only which is Next: every step before Next counts as reached. Take both from flags the save keeps, and check in the decomp what
  *sets* each: Majora's "entered the moon" flag has a name and no code that sets it.
- **A side quest is named by the time its Show on map has somewhere to go.** Steps on a quest are the core's signs
  that it was reached, so adding them can turn a named row into a "?" with no button until the first is done. Test the
  button as the starting spoiler level draws it, not `pins` alone (The Wind Waker's Hero's Charm, 2026-12-27).
- **What a side quest needs next is what the giver's own code counts** (three goods in the shop, pendants handed
  over in all), not a guide's order of trades: the save often holds just that (2026-12-27).
- **Enemies' tips in a built file reach a player only after Build in the cog:** the release note says so. An
  enemy whose `seenWhen` can't be read (the title, a load) is not named below Everything and is counted Not
  tracked (QUEST-10, 2026-12-29).
- **Write guide text from the game's code or from what the player sees, never down a guide's page.** Reworded line
  by line it shares no run of words and still copies the source's order of facts, which `overlap` can't see. Then
  set the finished passage beside each source and compare the order of its facts. Five games had it, two of them
  after a clean `overlap` run (2026-12-27).
- **A rewording is a new claim: check its facts again.** Three of 33 suggested rewordings were wrong about the game.
- **A condition the manual and the walkthrough both use lives in a file of its own that imports no values** (types
  only), or the two files import each other and one reads it before it exists (Demon's Souls, 2026-12-27).
- **When a tip or a page's name changes, search the other tabs for the old words:** a boss's short tip on its card,
  "see People" in Side Quests after the page became Characters (2026-12-27).
- **`overlap` at 0 doesn't clear a reworded sentence:** `--paraphrase` lists the ones to read beside their source
  (2026-12-29).
- **An entry with no `summary` is drawn with its notes open.** Where the notes are the answer or tell who a fight is with, give it a summary that
  is a nudge, and test that every such entry has one (Resident Evil 2, 2026-12-29).
- **An entry for one thing in several makes needs `done` over all of them:** an `item` ticks for the first alone. And give no tick to what is used up.
- **`overlap` can't see a translated guide.** Look for odd details no direction needs (a colour, a state of repair, how things are stacked), and
  write Missions before opening any guide. Resident Evil 2's draft followed an Italian one in twelve notes and every overlap mode passed (2026-12-29).
- **An entry known only by `item` goes back to "?" once a better thing takes its slot** (the first sword, the bow). Give it a `done`
  that lists what follows (A Link to the Past, 2026-12-30).
- **Correct a fact with the source closed.** Note the bare fact, shut the guide, then write: text written before any guide was
  opened took over two of its sentences while its facts were being checked (A Link to the Past, 2026-12-30).
- **Write each source into the README's table as you fetch it,** with its owner, licence and version. Written from memory at the end, one had the
  wrong owner and hid that it is for another version of the game (Final Fantasy VI, 2026-12-30).
- **Where a puzzle's answer is random, give the way to find it,** not a list of answers (Resident Evil 3, 2026-12-30).
- **Before writing the steps, list what can be lost for good and what shuts each way.** Then, for every step (2026-12-31):
  - a warning stands in the last step where the player can still act on it, and doesn't say why: "Fill your bags first" came past the point of no return (EarthBound);
  - ask what shuts the way there on a first visit. Lists, tests and finished saves all had it open, and four of Spyro the Dragon's 28 portals stood behind a
    wall: flood the ground from the start, with each moving piece where it first stands;
  - search for what shuts, don't guess: a script that follows every way on foot, once for each moment of the story, found a castle nobody had listed
    (Secret of Mana). Ask of each side quest whether one can get there at the moment it is offered (Final Fantasy IV);
  - what it leaves the player with is what the next one needs: a flower used up the Pikmin the next part takes;
  - a thing that may be done early proves nothing about the steps before it, and a mark that opens or ends a step may be cleared again: search
    for what clears it, and see that the next step's is set first (EarthBound).
- **With a walkthrough, Missions draws no `main` mission,** only the chapters: 25 of Pikmin's ship parts were in the pack and on no page, with every test green.
  What is left to find in each place goes in `ui.timelines`, which costs the plugin's description nothing (2026-12-31).
  A line there that is only a value (a best result) leaves out its `status`, and its `minSdk` is 0.63.0 or later, for an older core refuses the whole view: sixteen results all said "done" (2027-01-01).
- **An id in `inventory` that no layout shows is listed under Gear by its inner name** ("Person 1"): send it as a flag instead (EarthBound, 2026-12-31).
- **An enemy's "Where" can't be held back line by line:** name only places the story has reached by the time the enemy is named. Hold each word on elements to the
  game's own table: a guide was wrong four times (Final Fantasy VIII, 2026-12-31).
- **Next reads a step's `done`, never its `revealWhen`:** it lands on the first step not done, held back or not. Say what shuts the way in the step's own words
  (Spyro 2, 2026-12-31).
- **A step that ends on being somewhere ends at that place's first room,** which may lie before the door the step is about: end it on a room behind the thing it
  tells the player to do. One that ends on a thing held needs a mark that stays once a script takes the thing, and "has the copy" isn't "has read it": ask which
  mark the next scene looks for. Go over every such step, not the one reported: Resident Evil 3 had one reported and five found, Soul Reaver two of
  twelve (2026-12-31).
- **What can be missed goes in Side Quests with `failed`,** not on Ref cards: hidden before its time, open, then ticked or missed. Two "While you can" cards read
  "Not seen yet" for good (Breath of Fire IV, 2026-12-31).
- **Write each line with its source open beside you, never from memory and compare after.** Keep a table (thing, line, what bears it out), and cut
  what nothing bears out. Of 94 "what it does" lines written from memory four were wrong and several had no source, with every test and the
  overlap check green; the game's own state machines settled most in minutes (Hollow Knight, 2027-01-02). The table quotes no guide.
- **A review or a brief never repeats a facts-only source's words.** It names the place by its id or coordinates and the file to check. Five sentences came in through a
  finding that quoted them. Run `overlap` on each text commit before its review (Breath of Fire IV, 2026-12-31).
