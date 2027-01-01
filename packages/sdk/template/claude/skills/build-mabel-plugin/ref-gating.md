# Ref manuals: what shows when

Read with `ref-manuals.md`, before you gate any part of a manual on the player's progress.

  - **A part shows from its stage's clear until the next one, scenes and all.** Write what
    still holds through the scenes that follow the clear: Sonic Adventure's Casinopolis part
    said Sonic "holds" two emeralds that the next scene's sleeping gas takes, so it was wrong
    for nearly all the time it showed. And a part never tells another story's ending, even a
    scene its own character sees ("Big has Froggy back", in Sonic's story; SA-19).
  - **Nothing hangs on a mark of the save that the game takes back.** List those from its scripts. Whoever was met, beaten or told of by
    one is told by any later step of the story too; a mark that stays stands alone, for the fight may be one that can be passed by.
    The test drops each such mark in turn from a save near the end, and every entry still shows.
    Why: late in EarthBound two people and the first boss read as never met, and only a picture of a recorded run showed it
    (2027-01-01); the walkthrough's steps had the rule already, the people and bosses didn't.
  - **Read from the scripts when a step's mark is made,** not only that it is: a test whose saves are built from the steps can't see one
    that comes an hour late. The testers' own menu, where a cartridge has one, lists the marks in the story's order (EarthBound's step
    "Look around the dark town" stood for a whole chapter, 2027-01-01).
  - **"Behind him once any later step is done" suits a list, never the question of where he is now.** Steps can be done out of order, so a later mark
    may be made before he walks in. Ask the game's own pair of marks, going in and coming out, and test one order the walkthrough doesn't have: with
    EarthBound's monkeys done first, 106 things opened the Map outside while he was shut in a town (2027-01-01).
  - **A new README Caveat changes the pack's README tests.** A pack whose test counts its
    Caveats (mabelguide-dreamcast SA-03) fails on the bullet a manual adds: run the whole pack's
    tests, not only the manual's, before the lenses.
  - **Where guides print the face buttons differently, the decomp's button settings decide.**
    Symphony of the Night's 1997 official guide and Prima's give the hands the other way round
    from the manual's legible scan; the game's own Button settings strings (`config_us.h`'s
    `g_MenuStr` "Right hand", "Left hand", "Jump" .. "Bat") in the order `g_ButtonMask` lists
    Square, Circle, Cross, Triangle, R2, L1, R1 settled it, as a third source beside the manual
    and a guide (mabelguide-ps1 SOTN-45, 2026-12-21).
  - **Title a How to Play entry gated on its relic by the act, not the form or the relic.**
    "Bat form" and "With the Soul of Bat" both failed `spoilerProblems`: the pack's ungated spell
    and gate text says "Bat form", and the relic's walkthrough step is gated on its zone, which
    `has(relic)` doesn't imply. "Flying as a bat" names neither (mabelguide-ps1 SOTN-45); or,
    where the entry can show before the item is held, take the item-only rule above.
  - **A guide-writer's "couldn't confirm" list is the lead's to cut.** It counts the brief's own
    facts as a source; a fact it lists there (Maria's distrust, Shaft's plan, the forms' MP
    drain) is checked against the saved sources or left out before the commit (SOTN-43).
  - **A part that opens before its fight tells no outcome.** A part gated on the door to a boss
    (Symphony of the Night's floor to Shaft) told the fight's end and the next boss rising; the end
    goes in the part gated on the fight's own record.
  - **Sources that serve plain pages, besides Wikipedia:** archive.org's scanned manuals (the
    item's `_djvu.txt` is the OCR) and Miraheze wikis (`/w/index.php?title=<page>&action=raw`).
    For a Mario game, the Super Mario Wiki serves `index.php?title=<page>&action=raw`, and The
    Mushroom Kingdom's Mariopedia (`themushroomkingdom.net/mariopedia/game/<code>/full`) lists
    every enemy and boss with a line each: a third source where Wikipedia names only the bosses
    its plot needs (Paper Mario, 2026-12-21). An archive.org guide may be lending-only (its
    `_djvu.txt` answers 401): search the title again for an uploaded copy (`…_201805`).
    Wikipedia's other languages are other writers but one site to `mabel-plugin overlap`;
    the Japanese article often has the most story (facts only: a translation is still its text), with the Japanese names (Larc's master), so
    write around a name the English sources don't share.
    Wikidot wikis answer a script with plain pages too (Demon's Souls' PS3-era
    `demonssouls.wikidot.com`, over https), and archive.org's magazine scans carry controls lists:
    with no booklet found, a 2010 Italian magazine guide's button list was the third source for
    Demon's Souls' How to Play (mabelguide-ps3 DES-13).
  - **A story with no chapter gates on the bosses' beaten bits, in the order a run sets them.**
    Vagrant Story keeps no chapter, but its pack reads each boss's kill bits; each part opens on
    the first boss after everything it tells. Take the order from a run, not from the pack's
    mission list: decode every snapshot of the replay and note the first frame each flag sets
    (the mission list placed the Ogre Lord in the Undercity; the replay first set his bits in the
    Limestone Quarry, where BradyGames' walkthrough fights him, so the mission moved too), then
    check it against a walkthrough's order of events. Gate nothing on a boss no run set (the Iron Golem), and tell
    no ending when the last boss's flag sets at his first form. Test each gate with the boss
    alone, every boss before it but not it, and a sweep of the route a boss at a time
    (mabelguide-ps1 `vagrant-story/manual.ts`, VS-02, VS-03).
  - **A racer's adventure gates its story on the boss races, a world at a time.** Diddy Kong
    Racing's pack reads no "entered a world" bit, only each track's win and silver coins, each
    boss's two beaten bits, the amulet count and the trophies: each world's part opens on its boss
    beaten with the four wins before it, its second on the rematch with the silver coins, and the
    worlds open in any order, so each world's parts stand alone and the sweep runs all 24 orders
    (mabelguide-n64 `diddy-kong-racing/manual.ts`, DKRREF-02, DKRREF-05). Knock out every link of
    each chain in its own test row (each of the four wins and coins by index, every world's links
    under the later parts): a knock that cleared only race 0 passed a gate on one win. Read the
    decomp for what a part's text promises, not only for its gate: "the spell on Drumstick can be
    broken" opened on Wizpig beaten, but the frog appears only with gold in every trophy race
    (`object_functions.c`), so the line went. A defeat pattern over always-drawn text catches
    goals too: mission titles ("Beat Wizpig") are goals, so sweep them for twists only, and write a
    backstory's goal as "take him on", not "outrun him". A row test by keyword ("missile") passes
    a row whose prefix is swapped: assert each row's word appears in its own row only.
    The data-licensing lens found the writer's character lines (Taj's lamp, Krunch's "lend a
    hand", T.T.'s sealed courses, Wizpig's planet to planet) following the booklet's blurbs, the
    balloon rows in Nintendo Power's page order with its lead sentence, and a frog line a word
    off Wikipedia's, all at 0 `overlap` runs, from a fact list the writer had and the sources it
    never opened: a fact list that keeps a source's pairings ("cut off from his lamp") carries its
    phrasing through. Write the fact list as bare attributes, not clauses. A game rule restated
    in the booklet's clause shape stays its sentence ("still hold some bananas when the other
    three have none"): point at a rule already told ("the pyramid's battle again") or state it
    from the other side.
  - **A branching game's save is every run's clears at once: gate a part on a chain along the
    map.** Star Fox 64's save keeps a clear bit per planet (Normal or Expert, set apart), across
    every run, and the routes branch, so "this planet cleared" alone opens a part for a world
    whose way in the save never shows. Gate each planet's part on its clear `all` with `any` of
    its predecessors' gates on the game's own path table (`sPaths`, warps included), down to the
    first world, one memoised object per planet so every entry on it shares the gate
    (`spoilerProblems` compares gates as written), and open nothing on the last world's clear,
    which is the ending (mabelguide-n64 `star-fox-64/manual.ts`, SF64REF-02). Sweep every route
    the path table draws (25, Nintendo Power's own count) and every ordered pair of routes, the
    save keeping both runs' clears, and knock out each link of each route's chain by index, on
    both difficulty bits. Title each part apart from the planet's always-drawn mission title
    ("The siege of Katina"), and key the sweep's shown set by section and entry id: the Medals
    and Routes sections both hold a `corneria` entry, and a set keyed by entry id alone counted 65
    of 75. Knock out the links of every gate that rides a chain, not only the parts': the people
    met on a planet and the part that opens past the last planets ("Venom ahead") passed a gate
    on their own planets' clears alone until the test-quality lens knocked them out. Pin the
    always-shown text (the start part, the Backstory) by its line counts, and test the story parts
    against an outcome pattern ("blows it apart", "rescued"), not only the ending's words. The
    first Backstory kept the booklet's prologue order and swapped its words ("planet by planet",
    "turned them over" as "handed the others over"), the start part kept the booklet's "first
    objective, final objective, up to you" frame, and the story parts and bios followed the
    Japanese Wikipedia's entries point by point, all at 0 `overlap` runs: fold a prologue into a
    line told from the hero's side ("Fox lost his father to Andross"), lead each part with what
    the hero meets there, never the planet's description, and drop a detail only one source has.
  - **A pack that reads no progress at all still gates its story on the flag a read would set.**
    Demon's Souls reads the place but no demon beaten, and no lead names an address for one: its
    later parts, people and demons wait on `beaten-<demon>` flags nothing sets, so each is a "?"
    with a Reveal until a run proves the read. Name the flag in one place (`beatenFlag`), test
    that the source never emits it with every evidence group on, list it in the README's
    Untracked as "(no read)" and in Caveats, and don't gate on the live place (`at`) instead: a
    part that opens while the player stands in a world closes again when they leave, and a name
    shown at one step must stay shown at every later one (mabelguide-ps3 DES-11, DES-12).
    Before settling for that, look for the save in the decomp: a native port or a decomp that
    names the loaded save file's struct (Perfect Dark's `g_GameFile`, a best time per mission and
    difficulty and a co-op bit per mission) gives every part a sticky gate. Probe the struct with
    `offsetof`, read it only where the file is surely loaded, abort the sample on a failed read,
    and ship it "(untested)" in Caveats until a screen shows it (mabelguide-perfectdark PDREF-02).
    Find where the file select runs in the decomp before trusting a phase: Perfect Dark's opens
    inside a playable stage (the Institute hub, `menutick.c`) with the save still the defaults,
    so "in a stage" read "nothing done" there until the correctness lens caught it; leave the
    save out in that stage too, not "none done".
    Where the only progress read is an unproven save's completion bits, gate each part on the
    whole chain the game's own unlock rule asks for (every earlier mission completed, on the
    difficulty the decomp's unlock function names), not on the last mission alone: a misread
    byte can then only hold a part back, never open one early (mabelguide-n64 GE-02, GoldenEye
    007's `fileIsStageUnlockedAtDifficulty`).
    The chain walks the order the story is played in, which a pack's own list may not keep: Conker's
    Bad Fur Day's chapters are in the ROM menu's category order, the river and the tower before the
    barn, while both guides play the barn first. Write the play order out (`PLAY_ORDER`), from two
    guides that agree, and pin it in the test; a chain over the menu's order would hold the barn's
    part back until the river is reached (mabelguide-n64 CBFD-02).
    Give the chapter's mission, its existing Ref entry, its story part and the people met in it the
    one chain gate (`chapterOpen`). `spoilerProblems` compares gates by identity, not implication,
    so a later part whose summary names an earlier chapter's title ("the war") fails against that
    chapter's own gate even though its chain includes it; and the playthrough sweep runs over
    every Ref section, not only the manual's: Conker's older Chapters notes named the last boss
    (an ending twist) and a character first met two chapters later.
  - **A manual shown whole from the start is tested by stems and by the game's own roster.**
    Where the brief says to leave the story out (TimeSplitters 2 reads only the mission being
    played, no save), Backstory, Characters and How to Play show from the start, and the test of
    always-shown text is the only gate. Its turn list first held the plot article's own words
    ("killed", "destroy the station") and passed a paraphrased ending ("Hart is shot", "sets the
    station to blow", "returns to Earth with every crystal"): write each turn as stems
    (`kill|die|shot|surviv|fate…`, `destr|explo|blow…`, `break|storm|attack|overr…`) and prove it
    on a sentence in other words. Take the names to keep out from the pack's own character table
    (the dots' labels, `TS2_CHAR_NAMES`), split into words, less a pinned list the manual may say:
    a typed list of one name each passed "Gregor and Sosa" and missed the villains. A "nothing
    else names X" criterion sweeps the pins' labels too, and says where the game's own roster
    names X anyway (a live dot in the level). The data-licensing lens still found a recap of the
    opening following the plot's sentences under synonyms twice; two short entries in a new
    order, the time-travel sentence dropped, passed on the third. Name no source in a tracked
    README, spec or comment: data-licensing.md puts them in the commit message only (mabelguide-timesplitters2
    `manual.test.ts`, MANUAL-02, MANUAL-05). Run `overlap … --order` too and read its whole list:
    it shows passages that retell a source's points in the source's order under other words
    (a list for you to judge, not a gate; it exits 0). `overlap --paraphrase` and `--order` are only in a newer sdk's
    `mabel-plugin`: from a repo on an older one, run the core's
    `packages/sdk/bin/mabel-plugin.mjs`. `yarn release-plugins` takes the lock's plugin id
    (`timesplitters-2`), not the repo's name, and reads it only after its wait for a quiet
    machine: an id typed from the repo name waited 45 minutes to be refused (core #241).
  - **A save's character byte opens the characters a finished quest unlocks.** Castlevania:
    Legacy of Darkness reads no unlock record and no story progress, so its manual has no story
    so far (said in Limitations), but the save's character byte, sent in play only, can't hold a
    character the game hasn't opened and doesn't change within a save: Henry, Reinhardt and Carrie
    each open on `{ counter: 'character', gte: id, lte: id }`, shown at every later read in play of
    that save and unknown off play. Claim only that: the first comment said "once shown stays
    shown", which game over and a load disprove. Test the ids as literals with one past the last,
    every off-play screen read through memory with the byte set to each gated id (boot and a
    pending load too), play with every item and flag set, and a save's run through file select,
    a scene, game over and a load. Match gated names as whole words in their own case ("Carrie"
    hit "carried") and twist words as stems in any case, proper names in theirs ("Death" hit
    "Back from death"). Pin How to Play and the gated entries word for word as well: a twist
    reworded past the stem list ("Ortega turns on Cornell") passed until they were, and so did a
    deleted row. The data-licensing lens found the first Backstory one labelled row per prologue
    sentence in its order ("Where he had been / What he finds / How he follows") and the
    sub-weapon rows in the booklet's "X; powered up, Y" frame, at 0 `overlap` runs: regroup
    across items (a path row each, one Levels row, one Higher levels row for all four) rather than
    one row per blurb (mabelguide-n64 `castlevania-legacy-of-darkness/manual.ts`, CVLODREF-02,
    CVLODREF-04). `yarn release-plugins --summary` takes only the note the pin commit
    puts in brackets ("Legacy of Darkness's Ref reads like the game's manual"): a summary written
    as "pin n64 0.159.23 (…)" doubled the subject and had to be amended before the push.
  - **A pack that serves renamed games names each thing both ways, from its own table.** Doom's
    pack serves id's IWADs and Freedoom's, which renames nearly every weapon, pickup, key form and
    skill level. How to Play is written once per game, from one function fed by the pack's names
    table, each entry with its `when` (`minSdk` 0.34.0) and a title of its own, so a player reads
    only their game's names; the test finds no other game's name in what each one draws. (Until
    0.34.0 each thing was named both ways, "Pistol (Freedoom: Handgun)": mabelguide-idtech1 0.10.20
    replaced it.) Give the name check a plural (`(e?s)?`) and no hyphen in its edges: without
    them "Imps", "Stimpacks" and "spider-like" passed. Run the turn stems over each entry read
    whole, not string by string: a row's "it" ("Contact: you later teleport across to it") takes
    its title's place, and the per-string sweep passed it. A source port's own default keys
    (dsda-doom's `input_defs`) can differ from the manual's: give only the keys both share and
    send the player to the port's options for the rest. A port can keep the lasting progress the
    pack doesn't read (dsda-doom's `wad_stats`, exits per map): name it in Limitations as the gate
    a later read could give. Read each rule's scope in both sources: "each skill up places more
    monsters" (skills 1 and 2, and 4 and 5, place the same) and "two of a kind never infight"
    (projectiles only) passed the writer and both `overlap` modes, and the correctness lens caught
    them. The first rewrite into attribute rows still kept each pair of facts in the manual's
    order; the data-licensing lens's second pass cleared it once each pair was swapped
    (mabelguide-idtech1 `manual.test.ts`, DOOMREF-02, DOOMREF-04, DOOMREF-05).
    Keep each `summary` to one short line and put the rest in `notes` or `rows`: the Ref head
    centres the entry's picture on its title and summary, so a summary of three or more lines at
    phone width wraps under the picture, and the core's `ui:demo` (QUEST-08, which gives every
    entry a picture) failed `release-plugins` on 0.10.9's three long ones. The manual test caps a
    summary's length (DOOMREF-01).
  - **A booklet's cast blurb can tell a mid-game turn.** A film tie-in's booklet follows the
    film's order: GoldenEye 007's called Natalya Severnaya's survivor, an event of the game's
    ninth mission, in a Characters line shown from the start. Give each turn its own `TURNS`
    row tied to the names it concerns (a bare "survived" in another turn's pattern caught it
    under the wrong name), and read each always-shown line against the turn list.
  - **A person titled by their role is named by the bare name too.** A gated "Sage Freke" was
    named as "like Freke" in an earlier person's entry, and both the playthrough test by title and
    `spoilerProblems` passed it. Test each gated person's bare name as well ("Freke", "Urbain",
    "Ed"), from a literal map with a test that it lists every gated person (mabelguide-ps3 DES-12).
  - **A wiki's lore is often the game's own text.** Demon's Souls' wiki carries each world's
    archstone descriptions and the Monumental's spoken history; the first manual's world parts
    and Backstory retold them beat for beat with words swapped, and `overlap` saw nothing. Before
    briefing a writer, mark which saved passages are game text (archstone, loading-screen and item
    descriptions, an NPC's spoken story) and give the writer facts, not those passages; the
    data-licensing lens reads the text against them (mabelguide-ps3, 2026-12-22).
    A strategy guide carries game text too: Nintendo Power's Perfect Dark guide prints the game's
    own Information Center profiles as its character blurbs (a Let's Play quotes Joanna's word for
    word as "her bio"), and its per-mission boxes retell the briefings; the Let's Play Archive
    transcribes every briefing. Mark those as well, and count a profile's facts, never its
    sentences. A story part that lists its mission's objectives re-verbed, in the briefing's
    order, is the objective labels again (game text the pack only numbers), and one that follows
    Wikipedia's plot clause by clause is CC BY-SA text: Perfect Dark's first draft passed
    `overlap` at 0 runs with both, and the data-licensing lens caught them. Brief the writer to
    tell what happens and why (who, what changes), read each part against its own mission's
    briefing and the plot summary, and rewrite before the commit (mabelguide-perfectdark,
    2026-12-22). To find such lines in a long text, pair each with the source sentence that
    shares the most of its content words, and read the closest pairs side by side: in Chrono
    Cross's manual, 19 lines kept the shape of a Wikipedia, booklet or guide sentence, among them
    character blurbs that followed the booklet's own order (mabelguide-ps1 CC-01).
  - **Sweep the manual over every order the worlds open in.** One playthrough order passed a
    later world's demon named in an earlier world's text (Freke's note naming Flamelurker, met
    later by a player who takes Latria first). Where worlds open in any order, run the
    playthrough once per world played first (mabelguide-ps3 DES-12).
  - **The rest of the pack can already tell what the manual holds back.** Chrono Trigger's older
    text told Crono's fate in an always-drawn walkthrough step ("…to Revive Crono"), a side
    quest's title, a hero's Where line, the Clone's summary and an era's note, and Magus's
    summary told who he was. Before gating a twist in the manual, grep the whole catalogue for
    it, and keep it out with a test over every string the pack draws outside the manual (its conditions
    and ids skipped) against the twist list, which also proves it reads the section headings and
    side quests (mabelguide-ps1 CT-05).
    The other direction too: a gated part's title can't be words the pack already draws open ("The
    floating kingdom" was in an act's note and an era's summary), or `spoilerProblems` fails the
    live test; title it by what only that part tells.
  - **A companion who leaves and comes back is gated on the return.** Frog fights in Chrono
    Trigger's cathedral and leaves; gated on joining, his entry would close again if his recruit
    bit went with him. Gate him on the return for good, then on the chapter alone, and test over
    the playthrough, with the bit cleared while he's away, that an entry once shown stays shown
    (mabelguide-ps1 CT-03).
  - **A save screen's chapter titles are game text, in comments too.** Gating Chrono Trigger's
    story on its chapter byte, the wiring's first comments named the disc's chapter titles; number
    them ("chapter 23") instead, and with the disc's env var set, test that no manual title equals
    one of the titles the extractor reads (mabelguide-ps1 CT-01). Test the prose as well as the
    titles: a disc title of three words or more can sit inside a plain sentence. Xenogears' first
    draft wrote "Billy, a young priest of the Ethos", and "A Young Priest" is the disc's chapter 33
    (mabelguide-ps1 XG-01: no title of three or more words appears in the manual's text).
    A plugin repo pinned to an older sdk may lack `overlap --paraphrase` (it fails "Unknown
    option"): run the core's own `node <core>/packages/sdk/bin/mabel-plugin.mjs overlap …
    --paraphrase` rather than skipping the read. `overlap` also misses a run the OCR splits
    across a line (Brady's "con¬ / trols of Seibzehn" passed it at 0): rejoin `¬` and
    end-of-line hyphens in the saved text before trusting a 0. The pack's own older strings
    count too: Xenogears' Gear summaries ("with System Id") told Disc 2's twist on the always-shown
    Ref, so grep the whole pack against the held-back list, not only the manual.
  - **A game whose chapter titles the pack can't read from the disc tests them from a git-ignored
    list.** Final Fantasy Tactics' four titles aren't in a format the pack decodes, so the guides'
    printings go in `private/<game>/chapter-titles.json` and the manual's title test reads it,
    skipped where it's absent (as a disc test is without its env var); no hash list instead: a
    title's words hash back from a dictionary. Check each title's own word too ("valiant"), not
    only runs of three (mabelguide-ps1 FFT-01).
  - **Labels and item lines can name the twist a story keeps back.** Final Fantasy Tactics' stones
    were labelled with their demons ("Scorpio (Queklain)"), and summaries named whose body each
    stone takes, all drawn from the start. Sweep every string outside the manual against a turn
    list (deaths as a name near a death verb, sides switched, a princess "not the real" one), and
    keep place names out of the playthrough's twist list: the pack's gazetteer draws every place
    from the start, so a twist is a turn of words, not "Riovanes" (mabelguide-ps1 FFT-05).
  - **A fact list laid out in one source's order carries that order into the prose.** The first
    Backstory was written from a facts file whose setting section followed the Japanese
    Wikipedia's paragraphs, and came out as a reordered translation of them, `overlap` at 0.
    Group the facts by what the player meets first (the opening battle, the cadets' class), and
    give the Backstory only what the US manual's own introduction tells, as the player's
    situation, not an encyclopedia's setting; drop what the manual doesn't name (FFT's church
    and the Zodiac Braves) rather than retell it (mabelguide-ps1 FFT-01).
  - **A decomp's map names can be its bosses', and the Ref and mission titles draw them.** Quest
    64's `map_ids.h` names two maps `MAP_NEPTY` and `MAP_MAMMON`, so Places and the boss missions
    ("Beat the boss of Mammon") named the final villain from a new game. Name such maps by place in
    the generator (`BY_PLACE` in mabelguide-n64's `tools/gen-q64-maps.mjs`), and pick a name that
    doesn't tell where the endgame goes either: "Beyond Celtland" told the last realm leaves the
    island, a reveal of its own, and rested on one source. A part that opens on the last gate
    before the final area ("what follows the castle") tells only what happens before the player
    goes in, not the area's inside (its last rest stop). In the test, take each part's opening
    boss count from a literal table of its own, not the code's part-to-boss map: a test that reads
    the code's map moved with it, and a gate moved a boss early passed 62 tests. Test the unread
    states (the title, the Controller Pak menu, a map loading) with every progress bit set, so a
    decode that leaks there opens everything and fails; sweep the chips and `describeState` at
    every playthrough step with the turns and names; and pin the always-shown lines word for word,
    not by count, so an edited line is read again (mabelguide-n64 `quest-64/manual.test.ts`,
    Q64REF-02, Q64REF-05). Its prose took four data-licensing passes: most of what a fact list
    carries in a story game is some character's line (the guard's letter, Leila's stopped wind,
    Colleen's thief stirring the waves, Shannon on Greenoch), so a part told as events retold the
    dialogue, and the lens reads the Let's Play's quoted lines beside it. What passed was each part
    as attribute lines ("Brian's road: …", "Holding it: …", "Missing from …: …"), motives and
    who-said-what dropped, and each person as a role. Attribute lines still fail when they keep
    a scene's spoken beats in order: "Shannon holds Bartholomy, and it is a trap. Beigis fights
    Brian there." was three lines of the throne-room dialogue in sequence, and "trap" was known
    only from the father's line; keep who is there and who is fought ("Waiting in the throne
    room: …", "Fought there: …"), and put a role a character announces about themselves ("a
    servant of Mammon") in the people rows, not as the part's turn. The last pass also read the
    facts: "Dondoran is the first town" passed every earlier lens (Melrode comes first), so check
    a "first", "only" or "last" against the map, not the fact list.
  - **A New Game+ save starts its chapter over.** Where the story value resets on New Game+
    (Chrono Cross's SCENARIO), gate each part, person and boss on `any` of its chapter and the
    New Game+ flag, or a second playthrough hides what the first one told. A part the sources
    place in different chapters (the tower's top, the last fight) opens on New Game+ alone: a
    gate placed too late only waits, one too early tells. A turn only two sources tell is told
    nowhere: an official guide that keeps the story back leaves every late twist at two
    (mabelguide-ps1 CC-02).
  - **Sweep names across sections, not only the cast's own.** A person's or boss's note that
    names someone else (a father, a fiancé, a ship) can open before any part tells of them, and
    a boss gated a chapter before the part that tells its fight names its own allies early. List
    the side cast the sources name, and at every step of the playthrough check that a shown
    person or boss names one only once a shown part of the story has (mabelguide-ps1 CC-03).
  - **A gated title can hide inside a word the pack draws open, and a chapter title survives one
    word changed.** `spoilerProblems` found a boss titled "FATE" inside How to Play's "Record of
    Fate", so title it by what it is and name it in the summary. A part titled "Inside the …" was
    the disc's "To the …" with one word swapped: the disc-gated test compares runs of three
    words, not whole titles (mabelguide-ps1 CC-01, CC-05).
  - **Read a scanned manual's button signs from the page image.** archive.org serves a page at
    `https://<server>/BookReader/BookReaderImages.php?zip=/<dir>/<id>_jp2.zip&file=<id>_jp2/<id>_<NNNN>.jp2&id=<id>&scale=1`
    (`server` and `dir` from `/metadata/<id>`; the page's index is its `<OBJECT>` order in
    `<id>_djvu.xml`); crop it with `ffmpeg -vf crop=…` and read the signs by eye where the OCR
    made them all one. A manual's code-entry chart (SNES letters to PlayStation buttons) is not
    the button layout: Chrono Trigger's US PlayStation manual maps the SNES A to Circle there, and
    confirms with Cross on its controls page (mabelguide-ps1 CT-04).
  - **A game with no story still gets a manual, ungated.** Mario Kart 64's Ref became How to
    Play, Drivers, Cups and courses, and Classes and modes (mabelguide-n64 `mario-kart-64/manual.ts`,
    MK64REF-01 to 05). A driver's entry takes `icon`, not `item`: the save holds only the driver
    in use, so an `item` row would mark the other seven missing. A wiki's course page quotes the
    booklet's or the game's own blurb (the Super Mario Wiki's infobox `Eng=` lines; a first
    Luigi Raceway line followed one), so mark those as source text before writing. The
    data-licensing lens found How to Play following the booklet's "Item Techniques" parts in
    order, and the weights' notes its pros-then-cons bullets, at 0 `overlap` runs: group tips by
    what the player wants (defend, attack, recover), write the weights as a comparison, and fold
    button facts (aiming a throw, the pivot) into the controller's rows. A test that checks a
    weight's notes against the constant the code copies them from can't fail (swapping light and
    heavy passed all 23 tests): pin a plain fact per weight as a literal pattern. Where sources
    split (which weight is slowest off the line: the booklet and ONM say heavy, Nintendo Power
    and the wiki middle), say only what they share. A changed Ref section list changes the
    plugin README's support table (`ref (N)`): `yarn build`, then `mabel-plugin support
    plugin --built dist/<id> --write`, or `yarn run check` fails; `support` reads the built pack,
    so a stale `dist/` refuses the new list.
  - **A life sim's story so far is the player's own life, gated on the bits its missions read.**
    Harvest Moon 64 has no plot past the opening, but its pack reads the life event bits behind
    "Get married" and "Have a baby", set once and cleared only by a new game: each part opens on
    its milestone's own flag (read in the game only, so unknown at the title and its demos), and
    names no wife while the pack doesn't read whom the player married (mabelguide-n64
    `harvest-moon-64/manual.ts`, HM64REF-02). Give every cast member one row in the facts list's
    People table (role, what they do for you, place, family) before writing: the first People,
    written with no such table, came out as the Japanese Wikipedia's character entries translated
    point by point, adjectives and all ("gruff, few words", "away travelling in winter"), at 0
    `overlap` runs; one shape for everyone, no traits, grouped by where they live, passed. The
    map's NPC dot labels are drawn text too: the decomp's names included "Ann Cliff Baby", a
    rival couple's child, so sweep the labels and pin the few exempt ones as a literal. Write the
    outcome list as whole words in any case, not stems with a trailing space ("won " passed
    "Gray won."), and check the list against the manual's own text (it caught "Unpicked crops are
    lost"). Check a premise's numbers in the decomp: the brief's "two and a half years" was in no
    source; the decomp gives the start (Spring 3, year 1) and the father's visit (Summer 1, year
    3), so the Backstory gives the dates. And an uncited Wikipedia rule ("every shop is closed"
    on festivals) can be wrong: the decomp shuts the shops on the daytime festivals only.
  - **A fighting game's secret is who joins: gate each secret fighter on their own unlock bit,
    and sweep the rest of the pack for their names.** Super Smash Bros.'s Fighters open the four
    secret fighters on the save's `unlock_mask` bits the pack already read (mabelguide-n64
    `smash-bros-64/manual.ts`, SSBREF-02), but the older pack named them at every level in four
    other places: unlock missions titled by the fighter ("Luigi", "then defeat Luigi"), the
    per-fighter 1P-record missions and counter labels, and the 1P Game's polygon team, which
    fights a polygon of all twelve fighters, unlocked or not (`sc1pgame.c`), labelled "Polygon
    Ness". Title an unlock mission by what to do ("A secret fighter: the 1P Game cleared"), give
    the fighter's records and counters the same `revealWhen`, and name a locked fighter's
    polygon plainly. `spoilerProblems` reads none of a mission's `detail`, a counter's label or
    its `display` names, so test with a sweep of every catalogue and registry string outside a
    `revealWhen` subtree (ids and conditions skipped) against the secret names, every word of
    them, their series and their moves, and prove the sweep reaches a detail, a counter label
    and a chip (SSBREF-04). Take the moves to sweep from the secret fighters' own Ref rows, less
    those a starter shares (a typed list missed all three of Jigglypuff's), and test unread saves
    with signatures above the loaded value too (667, 0xFFFF), not only below. A map's floor names
    take no reveal, and the chat prompt reads no counter's `revealWhen`: say so in Limitations.
    Rows don't escape a source's frame by themselves: rows that kept a guide paragraph's order
    (shield, shrinks, breaks, roll) and special moves written as a wiki move table's lead
    clauses cut down ("inhale a foe, then copy or spit") both read as copying. Put each move as
    its name and one role the player uses it for ("Super Jump Punch: recovery, straight up"),
    and each rule table as button → result in an order of your own. Read the unlock checks in
    the decomp per region: the guides gave Captain Falcon's time as 15 or 20 minutes, and the US
    build's `sc1PManagerTrySetChallengers` checks 12 minutes of battle time under `REGION_US`,
    with no continue rule; and one of the four (Luigi) comes from Bonus Practice, not the 1P Game.
  - **A guide's animal or unit roster is the game's own data: describe each from the decomp's
    table instead.** Prima's Space Station Silicon Valley "Barnyard" prints each animal's
    Skill A, Skill B and stat rows as the station's terminals show them, and the first People and
    Creatures wrote every animal as its two skills re-verbed in that order ("Floaty Hop / Baa!"
    as "floats far on a hop; bleats"), at 0 `overlap` runs; the data-licensing lens found it high.
    The decomp's per-kind table (`animals/stats.c`: movement class, water class, biome) gave
    facts of our own that a player sees in play ("rolls or slides rather than walks", "floats,
    but the water harms it"), the region to gate each on, and a second source for it; leave the
    numeric columns (mass, speed, armour) out, and no ratio read off the flags. Where a region
    opens by "three zones of the one before", gate its animals on its first zone's open byte and
    test it seeded apart from the completed bits (the byte alone opens them, thirty completed
    zones with the byte shut don't). A story part that opens late reads every always-shown line
    beside it: "Evo now: a microchip" contradicted the last part's "the suit is whole", so write
    the start part as a moment past ("Evo, landed"). Sweep the sections' titles and intros too,
    not only their entries, and match the reveal (here which suit piece a region gives) on the
    bare nouns ("torso", "legs", "pieces"), not only near "back" or "suit" (mabelguide-n64
    `space-station-silicon-valley/manual.ts`, SSVREF-03, SSVREF-05).
  - **A shooter's manual from the start holds back the weapon its booklet doesn't name.** Doom
    64's booklet has an "Artifacts" page, but it means the Doom pickups (the blur and
    invulnerability spheres); the weapon the game adds, its three keys and the last monster are
    in no booklet page, only in guides and the plot. The pack reads them only as held in the
    current game, so the manual leaves them out and the README says why (mabelguide-n64
    `doom-64/manual.ts`, D64REF-03). The pack already draws their names (a weapon slot, its pin,
    the monster's live dot), and the core holds an unheld item's name back (SPOILERS-05, 07): in
    the sweep of every string the pack draws, exempt each such name only where it is drawn by
    its own kind (slot labels, pin labels, dots), never by the bare string anywhere, or the same
    name in a Levels note passes. The sweep reaches the asset build's labels and notes and the
    plugin manifest's game entry too: both are drawn, and a twist there passed the first sweep.
    Take the place and booklet-monster names out whole before the patterns run ("Final
    Outpost", "Baron of Hell" are no turns), and title the manual's own text clear of the stems
    ("your last fight" and "Ending a level" tripped "last fight" and "ending"). The test-quality
    lens found the turn stems missing plain retellings ("artefacts", "their realm", "the marine
    never returns", "their leader"): prove each turn on sentences that use none of its stems'
    obvious words. The first Backstory, written from a fact list in the booklet's story-page
    order (satellite, a creature hidden by radiation, the dead remade, stronger than before),
    was those pages sentence by sentence; three bare rows (You, Where, Why now), the satellite
    and the mechanism dropped, passed. One archive.org copy of the booklet had its OCR in
    Cyrillic look-alike letters: search for a second scan before transliterating.
- **A section's intro line can give away what its entries hide** (Sonic Unleashed, 2026-12-23).
- **Text for one version of the game takes `when`, not a gate** (`minSdk` 0.34.0): a Ref section, entry
  or item guide with a `when` is drawn only while it holds, at every spoiler setting ("Pistol" in Doom,
  "Handgun" in Freedoom). It says which game the text belongs to; `revealWhen` says how safe it is.
- **Text used again on a new page is gated for that page.** The Wind Waker's Items page took the slots' own words,
  and four of them named someone not yet met: `spoilerProblems` reads no item guide. Run the test that nothing
  shown names anyone unmet over every text a page draws, at every save of the playthrough (2026-12-27).
- **A chapter titled like a world, or two steps with one title, hide or give away a name.** The held-back title
  blanks the place everywhere, and the step already reached names the later one. Give each its own words
  (Demon's Souls, 2026-12-27).
- **Chapters the player may take in any order each need a `revealWhen`:** steps before Next count as reached, so
  playing the third opens the first two (2026-12-27).
- **A key item's own words can name someone unmet.** An entry that names a gated thing needs that thing's
  `revealWhen`, even where its `when` hides it today (2026-12-27).
- **What a tool adds to a tip goes in a row of its own, gated on holding it;** the tip itself says what works without it (Twilight Princess,
  2026-12-30).
- **A page that waits for the story keeps its title back everywhere,** so an Inventory group or quest whose title holds that name turns into
  "Not seen yet": pages called "Edea" and "Irvine" hid the party's own lines. Give people their full name, and never get
  `spoilerProblems` green through `allowedNames`: it had warned of this 521 times (Final Fantasy VIII, 2026-12-31).
- **What can be missed is a side quest with `failed`, not a Reference card:** as cards, two stood on "Not seen yet" for good (2026-12-31).
- **A line that says where a thing is has an end as well as a beginning:** try it at every story number, with the fights won and not. One that
  names two places needs two gates (Breath of Fire IV, Final Fantasy VII, 2026-12-31).
- **A place opens when its own map can be entered,** not when its mark shows or its part of the world opens. Ask it of each enemy on a page.
- **What can be lost, and from when, is read from the scripts that shut its place,** every copy of the field and the World Map's included: a
  guide's list of it holds only what its writer knew.
- **In a list of things to hunt whose names give nothing away, hold back the place, not the name:** with "Titan" held back, the bag would not
  name the Titan Bangle (Final Fantasy VII, 2026-12-31).
- **A hint or a need names only what can still be had whenever it shows.** For each ask from which count to which the thing can be had, and say so while it can.
  The end isn't where a door shuts but where the way to it does: a lift gave no ride long before its door was locked. Five of Final Fantasy VIII's
  side quests sent the player for what was over, or didn't say that it would be (2027-01-01).
- **A new rule is asked of the old lines too:** eight ways out were marked before their script lets anybody through (Final Fantasy VIII, 2027-01-01).
- **When something may be told is tried on every text a pack can show,** the hints and the lists built on the player's PC too, and not on the page where it was
  found. What a person's page says is read beside when it is shown: "comes along" stood there before they do (Breath of Fire IV, 2026-12-31).
- **A question or hint for a scene is tied to the scene, not to the step.** Read the script from the first choice to the end: the mark that ended the
  opera's step is set before its first line is asked, and a clock started long after its step began. Test with the marks as they stand inside the
  scene, and name only the enemy who is there by then (Final Fantasy VI, 2027-01-01).
