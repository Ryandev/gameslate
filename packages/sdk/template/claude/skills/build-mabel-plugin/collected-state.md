# Collected marks and save bits

Read before you decide from a save bit, a spawn mark or a freed object that something is collected or done.

## Pitfalls seen in real plugins: Collected marks and save bits

- **The end of a stage frees every object, so every pickup looks taken.** Tell it by all of the
  stage's fixtures being gone, never by one: Perfect Dark's Skedar Ruins frees its entrance door
  when it is blown open, and every tick would have gone with it. And read many records as one
  block: one read per record let the frame change under about 4% of the samples
  (mabelguide-perfectdark 0.5.8, 2026-12-23).
- **A collected state that lasts one visit lives in the spawn list, not the save.** SM64 keeps
  no save bit for a red coin or a secret: collecting one deactivates it, and the unload marks
  its macro list entry in RAM (`RESPAWN_INFO_DONT_RESPAWN` in the params word's high byte) until
  the area reloads. Read it through the game's pointer to the *current* area's list (check the
  area's own index against the one the reader reports, else untracked), name the flag by room
  and position (the same point in another area is another coin), test the whole byte, not a
  bit of it, and tie the preset ids the reader keeps to the extractor's behaviours in a ROM
  test. Leave a pin with no such record uncollected and say so (mabelguide-n64, 2026-12-06).
- **A "gone this visit" mark is "collected" only for objects that leave no other way.** SM64
  marks any deactivated object's spawn entry the same, whatever deactivated it: a sliding or
  hidden 1-up that flickers away uncollected, a spawner that goes once the player is near, an
  init that deletes a 1-up before a key is held. Before giving a pin `collectedBy` from such a
  mark, read every place the object's behaviour deactivates it; keep one table of the kinds that
  count, shared by the reader and the pins, and add what else must hold (`{ all: [taken,
  keyFlag] }`, from save flags that are absent before a file is chosen, never from an inventory
  that reads empty there). A person's or boss's "dead" can mean only "gone" too: find what else sets it before
  a row says so (Demon's Souls, 2026-12-27). Objects placed by level-script commands keep their mark too, in another list (SM64's
  `SpawnInfo.behaviorArg`): read every list the area spawns from (mabelguide-n64, 2026-12-06).
- **Follow an opened object's actions to their end before trusting its mark.** One behaviour can
  end two ways by its parameter: SM64's `!` box deletes itself once opened for coins, a shell or
  a 1-up, but a cap box only hides and comes back 300 frames later (`exclamation_box_act_5` back
  to `exclamation_box_act_2`), so it never deactivates and leaves no mark. And a deactivated
  object can opt out of the mark: a star box sets `OBJ_FLAG_PERSISTENT_RESPAWN` as it opens, which
  the unload checks first. Table-test every parameter value of the behaviour, tracked and not, and
  count each kind against the ROM, so one added to the wrong side fails (mabelguide-n64, 2026-12-07).
- **A place's save bit can sit in a neighbour's byte.** SM64 keeps course c's cannon in bit 7
  of `courseStars[c]`, the byte after course c's own stars (`save_file_is_cannon_unlocked`), so
  indexing it like the stars reads the course before's cannon. Copy the game's own getter's
  index, and table-test the neighbour's bit reading "closed" (mabelguide-n64, 2026-12-06).
- **Save bits that run across maps need a game-wide index.** DK64 numbers a coloured banana's
  bit as 0x320 plus every counted model of the worlds before its own, of the maps before its own
  in that world and of its setup before it (a lobby counts as DK Isles); balloons count from
  0x26B across every map's actor list. Read every map's setup once per extractor, pass the index
  in (a hand-made ROM test passes an empty one), and census it on the ROM: the bits must run
  unbroken up to the game's own total (`gModelCountTotal`, 1700). It costs: the sandbox build
  went from 13 s to 60 s, one index per builder thread (mabelguide-n64, 2026-12-06).
- **Bits a game reads as words aren't byte-addressed flags.** DK64's model bits go through
  `eepromReadBitfield` as big-endian u32s, so bit *n* is byte `(n >> 5) * 4 + 3 - ((n & 31) >> 3)`
  of the slot, while its file flags are byte `n >> 3`. Give each its own helper and test a bit in
  each byte of a word, in a buffer built the way that function reads it, not by the formula.
- **A save item as a mission step is its slot bit, or `has` on an inventory left out off a
  file.** An inventory sent as `[]` off a file makes `{ has }` read "to do" where the truth is
  unknown; leave `inventory` out there (sdk >= 0.3.35), or use a `{ bit }` on the streamed slot,
  unknown until a file is loaded. And a pin helper must spread its spec into the landmark: a
  `category: spec.category` fails the pin-categories scan, which accepts only a literal or
  `PIN_CATEGORIES.<key>`.
- **A reward a boss or NPC gives still has a place: read the spawn call.** SM64's 31 boss, race,
  NPC and puzzle stars aren't placed, but each giver's code calls `spawn_default_star(x, y, z)`
  with a fixed home and copies the giver's own parameters into the star, so the pin goes at that
  home, on the save bit of the giver's placed parameter, in the giver's acts. Gate on the
  parameters the giver's code tests before giving (SM64's eel, Mr. I, Klepto and Koopa read their
  2nd byte), take your build's side of a `#ifdef VERSION_JP` (the penguin's home differs), give
  several givers of one reward one pin only when they're placed in the same acts (five piranha
  plants, one star) and refuse otherwise, and pin a ROM census that the placed and given rewards
  cover each save bit exactly once. Number the pins a change adds after the existing ones, so
  their ids don't move. One spawned on the player (the 100-coin star) or on an NPC who runs (MIPS)
  has no fixed place: leave it unpinned, or pin the NPC's start and say so in the pin's text and
  Limitations. A `push(...tuple)` spread fails the sandbox build: pass an object (SM64,
  2026-12-07).
- **Stream a game's bitset word as `flagSets` bytes, low byte first, and check its numbering in a
  replay.** Body Harvest tests mission m as `word & (1 << m)` (the decomp's three-line bit helper
  says the order; read it, don't assume). Streamed as the word's bytes from its low end, mission
  m is `{ bit: { set, index: m >> 3, mask: 1 << (m & 7) } }`, and one helper builds both the
  stream and the pins' conditions. Then read the word across a TAS replay's snapshots: no bit
  should ever be set at or past the level's count (Greece's 23 missions never set bit 23), which
  shows the bits number the same things the pins do. Read the word only in modes where it's the
  current level's (each level clears it before loading; the frontend keeps the last one's). In
  loading and cutscenes, hold the last word read in play, and drop it when the level changes or the
  frontend shows. Otherwise a finished target comes back on every load screen. With nothing held,
  a `hiddenWhen` reads unknown and the pin shows. Build an expected bitset in a test from a list
  of bits, not from `toString(2)`: that string puts the highest bit first, and a README
  misnumbered two bits this way (mabelguide-n64, 2026-12-06).
- **A per-level mission word makes a per-level Missions panel.** Give each level's missions
  their own ids (`greece.mission-4`), `section` the level's name, `done` the completion bit, and
  `availableWhen: { all: [{ at: level }, { any: [active bit, completed bit] }] }`: the words are the
  current level's alone, so `at` keeps other levels' missions off the list (their bits are another
  level's missions), and a mission not yet started stays hidden instead of reading Active. A
  mission the game failed gets `failed: <the condition the game records>` (sdk 0.3.37; the plugin
  then requires `@mabelguide/sdk` ^0.3.37, since an older core rejects all its packs): the panel
  tags it Failed while `done` is unmet, and a done mission stays done. Before it, Body Harvest's
  failed missions dropped out of the list (`availableWhen` needed the active bit), so key
  `availableWhen` on started, completed or failed, and set `failed`. Count each level's missions
  from the ROM's stream into one committed table that a ROM-gated census checks, and bound the
  AI's bit reader by it: Body Harvest's level end sets all 32 completion bits. Before planning a `labels` asset, check the game has titles at all: Body
  Harvest's US mission streams hold no text but three slots of the game's empty-description
  placeholder (a slot starting 0x6E), so its
  missions stay "Mission N", with a gated test that finds no text (2026-12-06).
- **Find when a save bit is written before you document a "saved at stage end" gap.** Kirby 64's
  README said a shard showed only once the stage saved on exit; the pickup routine calls the save
  helper (`func_800B9CB4`) at once, so the bits are live mid-visit. When the decomp leaves the
  helper as asm, disassemble it from the ROM (`llvm-objcopy-18 -I binary -O elf32-tradbigmips` on
  the slice, then `llvm-objdump-18 -d --adjust-vma=<vram>`), find its callers by searching the ROM
  for its `jal` word (`0x0C000000 | (addr & 0x0FFFFFFF) >> 2`, word-aligned), and watch the bytes
  change mid-stage across a TAS replay's snapshots. The routine is the publisher's code: keep the
  listing in your scratchpad, never in a repo or worktree, and take from it only addresses, offsets
  and bit numbering, as from an unlicensed decomp (data-licensing.md). A spawn's save index can name the bit as well
  as the stage (Kirby's `saveToEeprom` is stage ordinal × 3 + bit): census it on the ROM so a pin
  never guesses a bit (mabelguide-n64, 2026-12-06).
- **When placed spawns fall short of the game's count, the code spawns the rest.** Kirby 64's
  entity lists place 49 of its 66 shards; the other 17 come from code. Search the ROM for `jal`s
  to the spawn routine (Kirby's `func_800FCD14`: 11 callers) and to the save helper, and read
  each caller's save-index argument: an instruction immediate (Adeleine, the minibosses' drop) or
  a table row the routine indexes (the enemy-wave rooms' ovl18 table, row = the room entity's
  id). Read those values from the ROM in the extractor, checking each instruction word's top
  half, and census the total: every index once (mabelguide-n64, 2026-12-06).
- **A spawn-list mark can mean "out", not "gone".** Yoshi's Story writes -1 over a placed
  entry's word when its actor spawns and writes the word back when the actor leaves the screen,
  so -1 covers a live actor as well as an eaten fruit. Eaten is -1 with no live, unkilled actor
  pointing back at the entry (`Actor + 0x1D8`). The game spawns before it writes -1 and writes
  the word back before it kills, so read the list, then the pool, then the list again, and call
  an entry gone only when both lists say -1: read once, a melon coming on or going off screen
  flickers eaten. Count an actor that is spawned but not yet listed as holding its entry. When the
  object's behaviour is an overlay the decomp leaves unsplit, take its ROM range from the unit
  header and scan it for `jal`s into main. That lists every way out: Yoshi's fruit overlay has
  one of its own, which writes the word back, and eating it is Yoshi's code (mabelguide-n64,
  2026-12-06).
- **An entry's holder can be another object's child, in another pool.** Yoshi's Story's Shy Guys
  and bubbles spawn the melon they hold and share their entry with it, or hand it over when the
  melon is taken, and that melon lives in one of the actor manager's sub-pools, not the main
  actor pool. A reader that scans only the main pool calls the entry eaten while the melon is
  still out. Scan every pool an actor can live in, and stream nothing when one can't be read. A
  holder that spawns its prize with no entry leaves no record at all: pin it with no collected
  state and say so in Limitations. And a prize still attached as its holder's child dies with it:
  a kill that takes the children and puts no entry back leaves "out, no actor" for a prize
  nobody took. Track a holder only when every way it ends (its overlay's kills and the main
  code's) leaves its prize free or puts the entry back; Yoshi's Shy Guys didn't pass, the
  objects that spawn a free melon and then kill themselves did (mabelguide-n64, 2026-12-06).
- **"Freed" is "taken" only when every other way to free the object leaves a mark.** GoldenEye
  frees body armour and an untagged gun when Bond takes it (`objFree` sets `obj->prop` to NULL),
  and frees a destroyed object, a detonated mine and a recycled projectile the same way. Those go
  through `RUNTIMEBITFLAG_REMOVE`, which `objFree` never clears, so taken is "prop NULL without
  REMOVE", or "prop parented to Bond's" for what the game hands him (keys, tagged objects). List
  every caller of the free routine and of the flag's setters before trusting the split, and say
  in Limitations which frees leave no mark (a crate freed with its gun inside). "No object" is
  also "never set up": find a field the setup writes with the object and the free leaves alone
  (GoldenEye's `obj->model`) and give no flag without it. And list who reuses a freed record:
  GoldenEye's `weaponCreate`, out of slots, writes a new weapon over a setup record, so tell a
  reused record by the fields the setup gave it (model number, pad), keep taken taken for the
  visit, and forget it when the stage unloads. Pin only what the
  pickup routine accepts: GoldenEye's map pinned 44 `PROPFLAG_UNCOLLECTABLE` grenades, the
  stages' scripted explosions, as Hand Grenades. Offsets the probe gives for a struct that
  `inherits` another are short by the parent's size (clang drops the member): add it, and check
  the result in the compiled code (mabelguide-n64, 2026-12-06).
- **Find a progress table through the code that saves it, and take its meaning from the code
  that reads it.** Bomberman Hero has no decomp; capstone over a snapshot's `rdram.bin` (the code
  is in RAM: search for `lui`/`addiu` pairs that form the address, then disassemble around them)
  found the save slot's packer, the per-stage table it packs (0x80134808) and the stage-select
  check that reads 0 as locked, 6 as open and every other value as cleared. Value-watching alone
  had a stage read 1 mid-stage and looked like a bug; the reader says the game counts it cleared.
  Read the same code for the table's stride (planet × 21 + area × 7) and for the game's own list
  of which slots exist (an area table of stage counts), and commit that list as ids with a ROM
  check (mabelguide-n64, 2026-12-06).
- **Tie a spawned thing to a save bit by tracing the scripts that spawn it.** Conker's cash
  records are all `removed` at load: a task's script brings each out (`start`, by unique id), and
  a done task never runs again, so "the task's bit is set" is "this wad is taken for good". An
  abstract interpreter over the task scripts (values a number or unknown, both ways of an unknown
  branch, a visit cap per instruction) finds which task names which record, without running
  the game. Answer the queries the scripts branch on where you know the answer: a level query
  answered "unknown" tied the bees' task to cash in three levels it never runs in; answered with
  the level, it tied it to none. Check the table against the ROM in a gated test, commit only the
  ids (mabelguide-n64, 2026-12-06).
- **A done bit proves a pickup only where the task pays and sets its own bit.** Conker's barn and
  lava-race tasks bring cash out but pay nothing, so their bits can be set with the wad still lying
  there: require the score command and the set-done in the task's running entries before reading
  the bit as "taken" (review, 2026-12-06). In the interpreter itself:
  - model the stack exactly as the VM does: Conker's interpreter never pops a builtin's pushes
    (`ret` resets sp), so a tracer that left them pushed drifted sp each loop and never merged
    (out of memory);
  - put the return pcs in the merge key, or two call sites of one function join and lose where
    to return;
  - report each entry a path of which was cut (a step cap, an unknown jump), and let the readers
    refuse a cut entry rather than read a partial run as the whole.
- **A done task's DONE entry runs at every level load, on a fresh state.** Conker's
  `script_getTask` loads a done task without START, and `script_runTasks` runs only its DONE entry,
  on a zeroed BSS. So what DONE turns on (water, doors) is the level's lasting state once the task
  is done, and it's the DONE run on a zeroed BSS, not the one that follows RUN, that tells you.
  Trust only what DONE does on every path (no branch on an unknown value before it), and draw the
  thing where that entry puts it (mabelguide-n64, 2026-12-06).
- **Placed objects may sit in a slot the game can name.** SSSV spawns a level's n-th placed
  object into `objects[MAX_OBJECTS - n]` of a pool reset at load (the game's own lookup relies on
  it), so "is placement n still out" is one slot read, with no record of its own. Check the slot
  still holds that placement before trusting it: a freed slot is reused by script spawns. Stream a
  fingerprint of the slot's start position (1..255, 0 for empty) per placement, and let the pin
  test equality with its own fingerprint as one `{ byte: { set, index, eq } }` condition (sdk
  0.3.36; before it, a fingerprint took up to 9 `bit` nodes, each set bit plus `not` of the
  clear ones) (mabelguide-n64, 2026-12-06).
- **A placed collectible can take its id from where it stands.** Banjo-Kazooie's jiggies, honeycomb
  pieces and Mumbo tokens carry no id in the setup file: at load each asks for the first "flag"
  node circle holding it (`func_80307164`), in the order the game filed them, and turns that
  node's number into its save id. That order isn't the file's: cubes go in memory order (z, then
  y, then x, while the file loops x outermost) and each cube's flag nodes are copied to its list
  from the end, so they come last to first. Port the filing step by step, then check it against
  the game's own list in RAM (the TAS snapshots held 35 places, every one matching), and take a
  census of the ids it gives: two Mumbo tokens share 61 (the decomp's enum name says so) and the
  one in front of the Eyrie stands in the thorn field's circle too, so it is 94 and no token is 93.
  Pin both to the one bit, as the game does. Port what the loader does to the records on the way
  in, not just the file's layout: the game files only cells inside a grid it builds from the level
  model and per-map offsets (not the file's own range), and clears z's low bits in one node list.
  Neither showed in the snapshots; a review against the decomp found both, so pin the grid against
  RAM too (mabelguide-n64, 2026-12-07).
- **An `at` in a collected condition is never unknown.** `at` compares the location, which is
  always streamed, so `{ all: [counter, { any: [at …] }] }` reads unmet, "missing", on the menus,
  while loading and in cutscenes, even though the counter isn't streamed there. Write the place
  test as "not in another place" (`{ not: { any: [at the other places] } }`): off the places it is
  met and the absent counter makes the pin unknown. Test the menus, loading and cutscene rows
  with the counter absent (Banjo-Kazooie's Jinjo pins, mabelguide-n64, 2026-12-07).
- **Name a save bit by the object that sets it, not by when it rose.** Bomberman Hero's gold bombs
  rose one bit at a time across the replay, but a 2500-frame step can't say which pickup it was.
  The pickup routine's case for that type passes the object's own parameter (+0xA6) as the bit;
  the spawner fills that field from the map's placement record; and the placement lists are a
  static table in the ROM (map → list, 16-byte records, an end record). Reading every list gave
  each bit exactly one stage, which a gated test pins as ids, and the replay agrees twice over:
  each gold bomb object it holds sits on its bit's map, and each bit rose on or leaving that
  stage. Read the spawner's skip tests before you pin a record: two duplicate bit-0 records sat at
  30000, 30000, 30000, a coordinate the spawner refuses to place, and showed up only as pins off
  the drawing (mabelguide-n64, 2026-12-07).
- **Read a spawn gate from the game's code, and check two gate bits don't read one flag.**
  Castlevania: Legacy of Darkness's spawn check (disassembled from the replay's RAM with `llvm-mc
  --triple=mips`) tests character, difficulty and event bits; its 0x20 and 0x80 bits read the same
  flag, so an entry with both never spawns. Pin the gate decoded (op and immediate, through
  `plugin/mips.ts`), and use the spawn list's runtime state in RAM (a spawned bit beside the ROM's
  bytes) as the evidence that an entry spawned: compare only the ROM's bytes with the ROM
  (mabelguide-n64, 2026-12-07).
- **A `collectedBy` says "finished with", so give it only to what is.** A ticked pin has no "Mark
  route", leaves the AI's list of pins and goes with "Hide completed markers", and until it ticks
  it is a find, not drawn at "Only what I've found". A switch that works once fits; a door that is
  gone through again doesn't, though the game says it has been opened: put its pins in a pin
  category with `stillAPlace: true` (with `doneWord` "Opened"), and a ticked pin keeps "Mark
  route", stays in the AI's list with its state said, stays drawn under "Hide completed markers"
  and is no find; a shut door's `context` shows at level 1, so give it a `contextRevealWhen` when
  it tells too much; an older core drops the field and treats the door as done (sdk 0.32.0, MAP-62; mabelguide-idtech1 DOOM-25, mabelguide/mabelguide#271,
  2026-12-23).
- **Name a save slot for what the code writes into it,** not for a table that lists it: Star Fox 64's
  two Venom slots made a list of 16 medals the game gives 15 of (2026-12-23).
- **Check that a "done" rule fails when swapped for "cleared":** tests that set every bit can't tell
  them apart.
- **Prove a packed bit in a run once for each half of its byte:** Final Fantasy Tactics' hidden items
  took one find on an even battlefield and one on an odd (2026-12-24).
- **A chest or a gift ticks on one bit of its own script, or never** (Xenogears, Chrono Cross,
  2026-12-24). The bit keeps the thing back once set, is set whenever it's given and never without
  it, and nothing else in the room touches it; none, or more than one, and the pin never ticks.
  - Know a chest by the shape of its talk script; the rest are gifts, named by what they give.
  - Find every way the scripts write a flag first (Xenogears has four).
  - Read the save's copy of the record: the field's own is junk while a room loads.
- **A mark that gets set isn't a mark that stays set.** Three pins of Paper Mario's ticked by marks that every side job clears and uses again
  (2026-12-31). Before one becomes a pin's `collectedBy`, search the source or the scripts for what clears it.
- **The question a script asks before it puts a thing down is part of where the thing is.** Gathered without it, 14 rewards were marked before they
  were there (Paper Mario), and a room the disc defines twice gave away a hidden way (Metal Gear Solid, 2026-12-31): keep it as the pin's
  `hiddenWhen`, or the cell's `drawnWhen`. Then count pins per mark in each room: a count of different marks can't see a pin too many.
- **Two things can set one flag:** a bookcase in each of Symphony of the Night's castles sets the same
  one, so the second's pin was named before the player had been near it. Ask for its own square of the
  map too, and test every pin whose flag another shares (SOTN-57, 2026-12-24).
- **Read each yes or no field in a brand-new save before it ticks anything:** one that is already set there
  ticks a thing the player has never seen (Hollow Knight, 2026-12-29). A list of things too: Secret of Mana's holds the sword from power-on.
- **Read what makes a thing appear before giving it a tick.** 21 of Secret of Mana's chests stand while a count is low, so opening one shuts another:
  they say until how many they stand, and never "missing" (2026-12-31).
- **Look for the game's own register before mapping flags by hand** (Twilight Princess, 2026-12-29). A fortune teller, a
  map seller or a 100% screen needs one bit a thing: its 45 Pieces of Heart, thought to be kept only as a count,
  have six bytes of their own. Where there is none, what stops a thing coming back is a bit too: a Poe's switch.
- **Hold rows against a count the save keeps itself, over every save you have,** and look into each that differs.
  Counting switches found one Poe that gives no soul, and two saves with a soul more than the Poes beaten.
- **A stage's rooms walked in are saved bits:** they prove a story step that raises no flag. An item the game hands on
  keeps its "got it" bit after the item is gone, so a step rests on the bit and Items on the slot.
- **Item numbers over 0x7f may be another table's bits less 0x80,** and one stage file may be several holes, told
  apart by layer: two chests at one spot there were two things.
- **When a later item takes a new slot, read its "get" function for the slot it empties:** the Double Clawshots clear the
  Clawshot's, so every row that needs one Clawshot went grey. The later one gives both ids (Twilight Princess, 2026-12-29).
- **"Been in the room" is not "won the fight":** a step whose tip helps in the fight rests on what the win raises, or its
  tip goes as the player walks in. The fighter's own code, and the door that opens after, name the switch (2026-12-29).
- **A row's "only at night" is a mark on the disc's actor, not a guide's word:** hold every row to it in the disc test. One
  of 56 Poes was wrong, and three a careful reader doubted were right (2026-12-29).
- **A game may write a room's flags to the save only as he leaves it:** join the live room's own words to the save's, only while the
  loaded room is the one he is in. Send "in no room" as a number no room has: a set left out makes a "not" unknown.
- **A tick worked out from a sign of its own also needs "and its room is drawn":** a door unlocked from beyond stood ticked in the empty.
  Sweep every pin over real saves, against the save's own taken marks: a tick too early is a fault, one too late is lag
  (Resident Evil 3, 2026-12-30).
- **A thing whose mark the save doesn't tell can tick on what came of it,** the lock it opened or the room behind it. A lock's number in a script
  isn't proof that the save ever keeps it: one never was, in any save past it (Resident Evil 3, 2026-12-30).
- **A list of things had reads the mark the game leaves as it gives the thing, never the bag:** a key used up or put away lost its tick in
  Resident Evil 3, then in Resident Evil 2 and Xenogears. Read every branch to the mark too: one of Xenogears' is set on the way where nothing
  was given. And send a plain true or false: a `has` or a counter left out is "not tracked" and draws no circle (2026-12-30).
- **"Held" means the bag and what is worn or in hand,** in every role-playing game: worn gear leaves the bag's list and read as not found
  (Final Fantasy IX, 2026-12-30).
- **A deed is ticked by the mark its own script sets, not by owning its prize:** the mark is set beside the give order.
- **Count a thing on the disc before a mark ticks with it.** Pikmin has three snagrets and one ship part, and all three marks ticked: the tick belongs to the
  one that held it (2026-12-31).
- **A list that reads "none" in every shared save is the reader's fault first:** Pikmin 2's table began one entry too late, and a place was missing from five
  late games. Hold the entries to the game's own order, and a file's list to the count the game reads: what follows it can be a test (2026-12-31).
- **What the story shuts is checked by walking the disc's own ways in,** and what is behind a shut way reads as missed, never as next
  (Final Fantasy IX, Metal Gear Solid, 2026-12-30).
