# Reading the state right

Read before you write the decoder: phases, menus, stale values, saves and what the HUD shows.

- **A save slot may move.** DK64 keeps its four files in sectors it swaps on every save
  (`gEepromSectorSlot`), sized at boot from a model count: read the indirection each poll, compute
  the size the way the game does, and check across snapshots that the set flags stay put whichever
  sector holds the file.

## Pitfalls seen in real plugins: Reading the state right

- **Count the calls out of the sandbox, and time a poll while maps are being built.** Doom walked its 500 to
  1,000 map objects one small read at a time: 2,700 calls a poll. That took 31 ms on an idle machine and up
  to 321 ms during a build, past the sandbox's 250 ms, and after a few such polls the page went dead for half
  a minute. A sample longer than the game's own step is also found torn and taken again, up to three times.
  Read a list's objects by 4 KB page with one `readMany`: the pages the last sample needed first (remember
  their places, never what they held), then any new ones. An unreadable page drops the sample, and a walk
  has a bound and ends on a loop. A test holds the number of calls for a made-up level at the size the game
  allows (mabelguide-idtech1 `src/pages.ts`, DOOM-41, 2026-12-29).
- **Few calls can still be a slow poll: take only the bytes you need out of a big read.** Sonic Unleashed made
  27 calls a poll and took 84 ms: it read its flags in a few long stretches, then took out all 34,441 bytes one
  by one to use 547. Now it takes the 547, in 3 ms. A test counts the bytes taken, not the time
  (mabelguide-xbox360, SU-45, 2026-12-29).
- **"None yet" needs its own evidence.** A counter the save doesn't hold reads "unknown", so show
  a zero only on a flag that says the save has loaded. A counter whose label names an item the
  player doesn't hold is masked at the lower spoiler levels: name the ammo, not the gun. Before
  gating a row, check whether Missions or Ref already names it (`spoilerProblems` refuses the
  pack). A row that reuses its pin's `collectedBy` gets its Wayfind for nothing, and a row headed
  by its chapter leaves out `locationId` (mabelguide-n64 0.159.30, mabelguide-perfectdark 0.5.7).
- **Read the game's own display code before showing a save field as a record.** A record field
  can hold markers as well as values: GoldenEye 007's best-time field uses 0x3FF for "completed,
  no time kept" (written to an easier difficulty when a harder one is finished, by the
  all-missions cheat, and as the clamp for 1023 s or more), and the debrief hides it. Reading
  only the getter would have shown a 17'03" best time on every mission finished only on a
  harder difficulty. And seed a list's test records so that the order asked for and the other
  obvious order (by difficulty, not by mission) give different lists, or the order test passes
  on the wrong layout (mabelguide-n64#3, 2026-12-23).
- **Show a hacked save's numbers; never blank the state over one.** Decided (the maintainer,
  2026-12-17): "If someone has hacked the game, we should be as authentic to the game memory data
  as we can, if they have stats above 999 show it, if they have explored 9000 rooms, just show
  it." A stat, count, sum of money, room total, time or percent is shown as the game holds it,
  past normal play's limits too (a percent past 100%, or SotN's 200.6%). A range check on it
  never throws or returns `null` for the state: the pinned build id is what rules out wrong
  memory. A value used as an index, pointer or table key can't render past its table: show the
  raw value for that one field ("item #312") and keep the rest. Test it with a hand-made state
  holding the hacked values, proved to fail with the old check. Why: mabelguide-ps1's SotN
  refused all state past 1,890 rooms (SOTN-06), so a shared hacked save (stats over 999, 1,960
  rooms, 208%) showed nothing (`fail-loud.md`, "The game's own value").
  A slot holding another container's item (a hacked save's Father's Letter among the spoils)
  lists that item as unread, unless its own container holds it: dropped, it reads as not held.
  A number no item has names nothing and adds nothing (mabelguide-gamecube `readBags`, 2026-12-17).
  "Raw" means shown, not dropped: a key past its table streams as its number (an inventory id
  like `driver-8` that no slot lights, or the counter itself, whose `display` falls back to the
  number) and the AI is told "driver #8"; leaving the field out hides the hacked value as surely
  as a throw (mabelguide-n64 issue #1: ten packs dropped it). Work a value out as the game does:
  a flag the game tests as C truth (`if (player->cards[i])`) is held at any non-zero, and maths
  the game does in u32 wraps as it wraps (Mario Golf's wind). A completion the game tests with
  `==` (a puzzle's pieces) isn't done past it. Before calling one of these a guess, read the code
  that consumes it.
- **A stage change writes the new stage's name frames before the new player.** In Wind Waker
  (`d_s_play.cpp`) the stage name changes first; Link's actor pointer and the room stay the old
  stage's while the disc loads. Read play only once the player actor's own room equals the
  stage's, and name a loading sea by the sea alone: run ww12's load read Outset (the title's
  room) for a moment before Windfall (2026-12-14). Look for the same order in any decomp.
- **A mode bit set on entering a mode may outlive it.** Mario Party 3's Story bit is kept by the
  hub's duel path (`(playMode & 4) | 2`), so in play the Story panel also needs the stage's own
  map and kind (msetup's stage tables). Gate on the bit plus something the mode fixes.
- **Counters reset by a stage's init are stale before it.** Mario Party 3's `boardcall` shows the
  last game's turn until the board's init runs. Track in the session whether the stage's own
  overlay (or the intro that runs its init: `opduel` for duels) has run since the last menu, leave
  the counters out until it has, and on attaching mid-game too. Check each start path's first
  snapshot against the previous game's values.
- **Check every number against the HUD in every mode.** Against an opponent, Puzzle League's
  well `currLevel` read 18 while the HUD drew level 5: the same field means something else once
  there is an opponent. Leave a value out of the modes where the screen hasn't confirmed it.
- **In a sports game, P1 is a player, not an end.** Players change ends between games (Mario
  Tennis), so a score labelled "near" and "far" is wrong half the match: label players, and tell
  the AI which end P1 is playing.
- **Slots keep stale values between rounds of play.** Mario Tennis's ball slot keeps the last
  point's ball between points, and the player structs hold the replayed point during a replay:
  find a flag for each state (`drive find` over frames sorted by what the screen shows) and leave
  the value out while it's stale.
- **A 0 byte isn't "empty" until every run says so.** Mario Tennis's P2 character byte reads 0
  for a player placed on court in its third attract demo: 0 is a character. Survey every kept
  snapshot run for the byte beside a placed player before refusing it.
- **A pointer slot can outlive its objects across a stage's re-entry.** Mario Party's player-object
  slots point at the last board's freed objects until the board's set-up clears them (a run read z =
  1.9e26 as a board came back from a call). Gate the reads on a flag the set-up sets, read the flag
  again after the objects (the exit closes the models before clearing it), say which window the flag
  can't close (inside the set-up, between setting it and clearing the slots), and test the stale case
  and the flag flipping mid-poll. Then ask what the gate depends on: a ROM-gated scan of every `jal`
  to the set-up routine showed all ten boards pass it a real file, so none skips the flag (2026-12-08).
- **Name a save byte by its writers, all of them, with the state each runs in.** Wave Race 64's
  Championship wins byte (`D_801CB280`, an `s8` in a save struct of `unk` fields) is named by the
  code that ORs `1 << gDifficulty` into it; a second writer (`func_i1_802C7608`) runs in
  `GAME_STATE_2D`, still a race state, so a win can tick before the results screen. Grep the asm
  for every store through the global's `%hi`/`%lo` across all overlays and list each writer in
  the comment.
- **Boot state 0 can come before the save loads.** Wave Race 64 clears the wins byte, sets
  `gGameState = 0`, then loads the save, all before the main loop: leave save-derived fields
  untracked in state 0 as well as in the named boot state.
- **An enum value goes out as a counter with `display`,** so the panel and the AI read "Lie:
  Deep rough", not "Lie: 2" (Paper Mario's boots do the same).
- **A save table copied at boot can be read half-copied.** The daemon reads memory between the
  game's own steps, so a poll can land in the middle of a loop like F-Zero X's `Save_Load`. If
  the copy runs in order, read "copied, then not yet" as still loading. Throw only on a shape no
  copy leaves, such as a loaded entry after an unloaded one (2026-12-04 review).
- **Read a round's fields only once the round is up.** Mario Golf's course select runs
  `holeIndex--` and wraps the hole only at the end of the function, so a poll in the menus can see
  hole -1. Its first cut range-checked the hole on every poll, so it could throw in a menu that
  never shows one. Read the scene first, and read and check the round's fields only in a round
  scene (2026-12-04 review).
- **Follow the game's own lookup, not the field's name.** Mario Golf's Ring Shot reuses
  `GameState.holeIndex` as a stage number. The game maps the stage through `f_RingShotHoles` in
  `GetHoleRecordIndex`, and the driving range always uses hole 0. Before indexing a table by a
  field, grep for the functions that read that field, and mirror their branches. Read the game's
  tables from RAM rather than copying them. A file-static goes under the spec's `statics`; when
  the decomp also builds with GCC, `nm` on its ELF confirms the offset.
- **Tell cleared memory from play by the game's mode, not a player's value.** With no title byte
  found, Bomberman Hero's all-zero RAM read as play with health 0 of 0, and the "one hit left"
  chip fired. Find the byte the game itself tests for play; a bound on a player's value (a bar
  under 4) also refuses a hacked save, which is shown as it is (decided 2026-12-17). A chip for
  "one left" says `gte: 1, lte: 1`, since 0 is not one left.
- **One save, two bit orders; and a C shift past 31 wraps.** Banjo-Kazooie's jiggies sit at
  byte `(id - 1) / 8`, bit `id & 7`, but its progress bits at byte `index / 8`, bit `index & 7`:
  take each array's indexing from its own accessor, and test a bit that only the right one
  passes. Multi-bit fields in a bit array (`getNBits`) can straddle bytes: test one that does.
  And `1 << (marker->id + 6)` for a Jinjo is a shift by 96..100, which MIPS `sllv` takes mod 32
  (C calls it undefined): read the compiled shift with `objdump -dr` before mapping a value to a
  bit (BK, 2026-12-06).
- **A switch's bit is not its effect's, and not every progress bit stays set.** Banjo-Kazooie's
  lair water switch sets its "pressed" bit when hit, but the water level's bit only at the map
  change that ends its cutscene (`func_802D6114`), and the third level's bit is cleared again
  after 30 seconds or on leaving its rooms; a world's entrance bit is set when its lobby next
  loads, after an unnamed bit (0x28 + world) its opening cutscene sets. Show the effect's bit,
  grep every writer of it (clears included) before calling it progress, and check the order
  across a TAS replay's snapshots (BK, 2026-12-06).
- **A counter declared only for `describeState` also reaches the AI.** Shared code puts every
  declared counter the state carries into LIVE_STATE (`readableCountersFor`): DK64's world counter
  told the model the main menu was "a shop". Send such a counter only where its value means
  something to the model, and throw in `describeState` where it must be present.
- **A chapter or scene menu is not one file's progress.** Conker's Chapters menu lists the best
  save the EEPROM scan found, and outside a slot the task bits belong to the chosen scene: gate
  progress on the save slot in use (mabelguide-n64, 2026-12-06).
- **An array behind a pointer that moves:** read the pointer on each side of the bytes and read
  again if it moved (Conker's `script_reallocTaskDoneBits`).
- **Dump the real "empty" record before you write the empty check.** A review asked for Wave Race
  64's "no ground" to be "all eight header words zero"; Port Blue's header has zero extents but
  still names an 8 x 6 grid, so that check would have thrown on a real course. Match the empty
  case to what the game's own empty data holds, and test it on the ROM.
- **"Racing" is more than one state.** Wave Race 64 runs the race in its race state, then in five
  more after the finish line, a retire or a quit, until the results (0x29-0x2D): reading only the
  named race state dropped the final place as it was decided. Find the function that dispatches
  on the game state and list every state it runs as the race.
  A stage's phase can live in another variable than its mode: GoldenEye keeps `current_menu` at
  RUN_STAGE for the whole stage, and `g_CameraMode` says what the player sees (intro, fade,
  swirl, first person, the AI's cuts and exit cinemas, two death cameras that alternate, a
  one-frame return to Bond). Map every value the stage runs under, and keep the mission as the
  location through the debrief that follows it.
- **Player arrays hold more than players.** Mario Kart 64's time-trial ghosts are human-flagged
  karts with one extra bit (`PLAYER_INVISIBLE_OR_BOMB`), and a replay puts a ghost in slot 0.
  Read every function that spawns into the array before deciding which slots are rivals, ghosts
  or people.
- **A HUD slot can change meaning.** Before calling a read wrong because the HUD disagrees, read
  the draw code. Puzzle League draws the stop timer where the speed level goes while "STOP"
  shows (`text.c`), so a HUD "01" against a `currLevel` of 2 was right.
- **A menu's type can name the mode through play.** Puzzle League's `geTypeMenu` keeps the
  mode's own range of `enum_TypeMenu` while the round runs. Map ranges, not single values, and
  play each mode you can to confirm it.
- **The game's own mode variable can mislead.** Smash's 1P battle runs with the scene still
  reading Title (the 1P intro sets it as its exit, and the battle starts without changing it).
  Check each phase against the screen live, and combine signals (previous scene, which state a
  pointer aims at) when one variable isn't enough.
- **Attract demos** run the real game loop with the demo's own data (Paper Mario's demo story,
  Dr. Mario's demo bottles, Smash's auto-demo and openings): find the flag or scene that marks
  them before trusting any value, and make them read as the title. Credits that fly through real
  levels are the same trap (Super Mario 64: `gCurrDemoInput` marks the demos, which play real
  courses on file 1; `gCurrCreditsEntry` marks the credits flythrough). Grep the decomp for the
  checks the game itself makes before it saves or counts (`save_file.c` skips both).
  Donkey Kong 64's demo runs under `GAME_MODE_PLAY` on real maps with a real kong actor; only
  `gMenuCurrentMode == MENU_MODE_DEMO` marks it, and the live run caught it reading `in_stage`.
  When the enum lives in a `.c` file the header probe can't reach, name the value in the source
  with that citation.
  Reading as the title covers `locationId` and `difficulty` too: `locationId` is required, so
  give the title a place id of its own (`title`, one that can't name a level), drop the demo's
  skill, and give any chip with no `when` a `{ not: { at: 'title' } }` so it doesn't ask about
  "the exit of title" (Doom, mabelguide-idtech1, 2026-12-07).
  A demo the app should follow may keep its level, position, actors and its own run (vitals,
  ammo, held items, counters, guide flags: mabelguide-idtech1 0.10.1, so Inventory and Missions
  follow the demo as it plays; and a co-op demo's other players as `partners`, mabelguide-idtech1
  0.10.2) in the `title` phase, marked by the pack's demo flag:
  since sdk 0.16.1 the core keeps nothing from a `title` state (no last session, no "entered"
  event, no area visited, no item or objective; core #86), and playing on from that level enters
  it. Its chips then need the pack's own demo flag in their `when` (`attract_demo`), as
  `at: 'title'` no longer matches.
  Since sdk 0.17.0 the same holds for everything before a run's first `in_stage` state: a boot
  screen, an intro movie (`cutscene`), the file select or the load into the first stage is kept
  from, and a `loading`, `menu`, `paused` or `cutscene` state after play is the player's (core
  #111: SotN's boot, `loading` in `menus`, had replaced the player's last session). So a phase
  read as `in_stage` before a save is loaded makes the core keep it: read boot and menus as
  anything else. An emulator reset reaches the boot again without the game stopping, after play,
  where a `loading` or `cutscene` boot screen is kept as the player's: read a boot, logo or intro
  you can tell apart (the BIOS before the game's code is up, a movie before any save is loaded)
  as `title`. How SotN tells them apart (mabelguide-ps1#2, 2026-12-20): the BIOS is a word the
  game's own code sets once at start-up (`g_api.equipDefs`, copied from `g_ApiInit` just before
  `Game_Init`) not holding its value yet, never the game-state word: a PS1 BIOS loads its shell
  over the game's globals (the TAS's BIOS frame reads garbage there), and the boot executable
  then holds a sector count in `g_GameState` while it loads the engine, which can read as any
  state, and still holds the last one (`F_MAP.BIN`'s 16) after that start-up word is set, until
  the engine sets its first state: a value that is none of the game's states is the boot's too,
  and a negative one, which nothing writes, refuses the sample. An emulator that keeps RAM over a
  reset reads the last frame played for that moment.
  The intro movie is the state machine's start-up state (`Game_Init`, whose title overlay plays
  stream 0 before setting `Game_Title`), not the "movie playing" word, which a new game's opening
  (`Game_VideoPlayback`, after the file select) and in-stage scenes set too: those stay
  `cutscene`. Test each row from a console left in play, as RAM is after a reset, changing only
  the words the boot writes, so a row that reads the stale play state fails.
  Reading as the title covers `difficulty` and `variant` too: a quest id, clock or save type read
  from a save context that isn't the player's file is the demo's, so leave both fields out there
  (an absent one evaluates unknown), and make the views that take a day or phase from them (a
  timeline, `describeState`) skip it rather than default to day 1 (SoH's quest id, 2S2H's clock,
  2026-12-07).
- **An attract loop leaves title flags in states a TAS never shows.** A TAS presses Start at the
  first title, so it sees each title flag set once and cleared once. Castlevania: Legacy of
  Darkness's title byte held from boot to the TAS's player select, but run idle it cleared
  partway through the first opening and never set again: the skeleton cinematic, the second
  opening's stages (with frozen models, one under the floor) and the demo all read as play.
  Run the ROM idle through two attract cycles (`mabel drive attract`, with `--press` past any
  boot prompt) before trusting a phase signal, and prefer the
  game's own state machine: find the function that changes state (a recomp's or decomp's
  `gamestate_change`) and read what it writes. LoD keeps its state id in the state manager
  object (pointer at `0x800C1520`, s32 at +0x24), negated while a change is pending, which is the
  game's own "loading" for the opening's map changes. A gameplay state can still hold cutscenes
  (LoD's ending runs in it), so say which ones it doesn't cover (2026-12-07).
- **A map loads over several frames: find the game's "hold the screen" test.** Donkey Kong 64 sets
  the new map, then spends 30 or more frames loading behind a black screen with the player at a
  placeholder (700, 0, 70) and the game mode already back to play. Only the main loop's own test,
  `gScreenRenderFlags & 1` with `gScreenFadeProgress == 31.0f`, marks them. A TAS replay caught
  it: snapshots a few frames after each map change read `in_stage` over a black screen. Read the
  main loop for the condition under which it skips drawing, and send those frames to `loading`.
- **One "loading" state can serve doors and saved games alike:** sample a real door, tell them apart by the state before, and keep the bag and story through a door (Silent Hill, 2026-12-29).
- **Read the game's own lookup tables live, don't copy them.** A per-map table in `.data` (Donkey
  Kong 64's map → world `gMapHubWorldIndex`, 221 bytes) is in RAM from boot: read the one byte
  for the current map each poll instead of committing a copy (it is game data, and a copy can
  drift). Bound the index first: a value past the table's range leaves that one field out or raw, never
  the whole state.
- **"No player" is not always "a menu".** Super Mario 64's cake ending spawns no Mario, so a
  phase that tested "Mario exists" first sent the ending to the title screen; the unit test fed
  the ending with Mario present, a state the game never makes. Read the level script of every
  screen you name, and test each row with the values the game really holds there.
- **A mode without a file can still fill the save.** Diddy Kong Racing's Tracks mode merges every
  save into the settings the adventure reads (`menu.c`), so tracks unlocked anywhere looked like
  this file's progress. Find each mode that plays without a file and leave the save out there.
- **Some "menus" are films.** Diddy Kong Racing runs the new adventure's opening and the credits
  as menus (`MENU_NEWGAME_CINEMATIC`, `MENU_CREDITS`) under the same game mode as file select;
  the live run caught the opening reading `menu`. Read the menu id too, and send films to
  `cutscene`.
- **A zero is a value too: check what BSS reads as before boot sets it.** Diddy Kong Racing's
  `gGameMode` is 0 (`GAMEMODE_INGAME`) and `gMapId` 0 (Central Area) from the settings'
  allocation until `thread3_main` sets the intro, so a "settings allocated" guard alone reported
  the player in the hub during boot. For each mode or map variable, find where it is first set
  and what its zero means. When the variable has no "not yet" value, gate on a neighbour that
  does: Mario Party's current overlay is BSS (0 is Memory Match), but `omovlhisidx` is `.data`
  initialised to -1 until boot's first `omOvlCallEx`, so a negative index is "no state".
- **Show the number the HUD shows, by its draw call.** A stored count and the HUD's can differ:
  Conker's US HUD draws the lives less the one in use, and draws a cash score of 0x7D00 as 1000000
  (`hud_drawMain`); its cash is scaled in the lava race and offset in cutscenes. Find where the HUD
  draws each counter and apply the same transform, citing it, so the phone agrees with the TV.
- **A count is often set before its list is filled.** Diddy Kong Racing's `spawn_racers` sets
  `gNumRacers` and only then fills `gRacersByPort` (an unzeroed pool), so a poll mid-load sees
  NULL or stale slots. Read such lists only in the state that owns them (a loaded level), treat a
  NULL slot as not ready, and keep throwing on a non-NULL pointer outside RAM.
- **Before a file is chosen, the save index is stale.** Super Mario 64's `gCurrSaveFileNum` starts
  at 1 and keeps the last file after Save & Quit, so file select showed file 1's stars as fact.
  Leave save-derived flags and counters out until a file is entered (an absent flag reads as
  untracked), and keep them where a file is known (in play, the ending), loads and cutscenes
  included: gating items on "the player is placed" empties a slot grid on every map load (DK64
  review, 2026-12-05); where the list can't be read, leave `inventory` out so the grid shows "Not
  tracked" (sdk >= 0.3.35).
- **A linked list in guest RAM changes while you walk it.** The emulator keeps running between
  reads, so a thing freed mid-walk (Doom 64's `mobjhead` ring) can leave a `next` outside RAM or
  a loop. Treat a broken link as a race: walk again once from the head, and throw only if the
  second walk breaks too. Test both with a memory whose link is broken on the first walk only,
  and on both.
- **A walk cap is a broken list, not the list.** A circular list that hasn't come back to its
  head by the cap (or links to null, or loops past the head) is unread: return unknown and log
  why with `GameMemory.log`, never the items walked so far. Read the cap live from the count the
  game allocates the nodes by (Perfect Dark's `player->equipmaxitems`, `invInit`, offset probed
  with `offsetof`) rather than a literal, refuse a count the game can't set, walk a broken list
  once more before giving up (the previous pitfall), and test a full list that closes on the
  cap's last item beside one item longer (mabelguide-perfectdark, 2026-12-07).
- **A kept slot index is often the next one.** When a game picks one of N slots in a loop (step
  past the empty ones, keep the index), the field it keeps may point past the slot it used: Mario
  Golf's `nextCupIndex` holds the slot after the cup in play, which is `(next + 3) % 4`. Read the
  loop before calling a field "current", and check it against a snapshot (2026-12-05).
- **A "level" byte can be the destination.** A cheat-code "level modifier" byte may change at the
  start of a transition while the old room is still drawn. Find the byte holding the previous id
  at each change snapshot, and send no position while the two differ (Castlevania LoD). Gate on
  "level loaded and ready", not on the level byte alone (SSSV) (2026-12-05).
- **Cross-check a position without a screen value.** The game's own position trail, the model's
  matrix (translation row = position, row 0 = (cos θ, 0, −sin θ) × scale) and the floor height
  under a grounded player each confirm a position and heading the screen never prints. A height
  grid makes the strongest test: a grounded player's height must match the cell the drawing puts
  them on, which catches swapped or mirrored axes that "inside the drawing" can't (2026-12-05).
- **A start-up guard decides from the bytes it needs first, and reads nothing else.** Bomberman
  Hero's start-up screens are told by the health bar's length 0, but the first cut read the map
  index and its record pointer before looking at the bar, so a boot frame whose pointer wasn't set
  yet threw instead of reporting the title. Read the deciding bytes, return the start-up state,
  and only then read the pointers. Cross-check the start-up state against every value the
  power-on frames show cleared (HUD counts, score) and throw on any other, a test row each, so a
  cleared bar on a wrong address can't pass as the title; test the poll on synthetic memory with
  the pointers 0 (mabelguide-n64, 2026-12-07).
- **A camera that follows an object, not the player, marks a scripted level.** SSSV's camera
  follows the player (`followType` 1) everywhere but Evo's Escape, where it follows a rig object
  and the script drives the animals from the controller: no variable names the animal steered,
  so its position is a blocker, not a search (mabelguide-n64, 2026-12-06).
- **A save byte means something only in one state.** Castlevania: Legacy of Darkness's character
  byte holds the loaded file's value at file select, changes at the player select, and reads 0
  through the attract demo while Cornell plays (the demo never passes the player select). Read such
  a byte in play only, and test that it isn't sent in the other states. A shared save run (`drive
  attract --save` with a boot recipe) that picks each option in turn settles what each value means
  where one TAS, holding one value from boot to end, can't (mabelguide-n64, 2026-12-07).
- **A state id alone isn't proof of play.** The same game runs a scripted fly-through of other
  stages inside its gameplay state after one character's pick: no HUD, the clock at 0:00, the
  model fixed in place, on maps the opening also uses. Before trusting a play state, check the HUD
  and that the model moves across the run (mabelguide-n64, 2026-12-07).
- **A front end may not count as a game.** Bomberman Hero's title, file and score screens read as
  start-up, so a save's progress shows only once a game starts. A save run can still check the RAM
  tables directly by their layout, against the game's own score pages (mabelguide-n64, 2026-12-07).
- **Prefer a state the game's memory holds now to one remembered between polls.** Doom clears a
  one-time switch's line type as it is used, so the line answers after a restart or a loaded save.
  A first version that remembered what had changed since the level began kept stale ticks when a
  save from later in the same level was loaded (mabelguide-idtech1 `switches-live.ts`, 2026-12-23).
- **Compare a whole list with the game's own inventory screen:** a "time held" array is not an
  inventory, and mission items can be objects rather than weapons. A counter shows nowhere unless a
  layout lists it (Perfect Dark, 2026-12-23).
- **Load a finished save early:** it finds bugs a blank one can't. "Not loaded" must never be a value
  a save can hold: F-Zero X's stored 0 blanked the whole state (2026-12-23).
- **Don't read the world's lists when the player's character is gone:** a half-made list in a load
  throws away the whole state. A bad number in one character leaves out that one only.
- **A battle can borrow the field's memory.** Chrono Trigger's writes over the field's object table and
  gives it back from a copy a moment after the field returns: read places from the copy until then. In
  Legend of Mana a slot holds the last monster's health while the next battle loads: wait for the
  game's own "set up" word (mabelguide-ps1 CT-12, LOM-12, 2026-12-25).
- **As the place changes, its new number can come first while the player's old spot stays a second or two.** Look for the number the ground was loaded
  for, and keep the last place until the two agree (Final Fantasy IX, Chrono Trigger, Super Mario RPG, 2026-12-31).
- **A record's number is not a person.** Guests are lent a later person's record, or stand in a regular's slot, so the page named somebody
  the player hadn't met. Before naming anyone by where their record is, look for the flag that says who holds it, and test each slot with a guest
  in it: a late save has none (Final Fantasy VIII and IX, 2026-12-30).
- **For each address, list who writes it, not only who reads it.** A save's or a menu's copy agrees with every save and test and stands still in play: health
  written back only when the fight is won (Final Fantasy IX and VI, Paper Mario), the hero's spot only as he changes places (Suikoden II), who is
  played only at a save (Resident Evil). A part's first spot is overwritten when its area loads again (Pikmin). Before a run, compare every health
  and magic value with the screen in each part of the game that shows it, a fight included, and load one place twice. A list the game packs for a while (a fight's units) has no
  entry for an empty place: match by the pointer or id inside it, never by its index, and test a gap in the middle and in the first place (2026-12-31).
- **Tell the title by what is loaded** (the first word of the program's overlay), not by where the last journey was: the place, the party and the program's
  number stay after a Game Over. A game may play real rooms by itself before its title, with a party and a spot (Super Mario RPG); what every begun game
  has in its bag can tell the two apart (Final Fantasy IV). Test it with each old number still there. The list of saves may load each save in turn, and read as play
  (Final Fantasy VIII, EarthBound, 2026-12-31).
- **A save can hold the party twice,** in the order they joined and in the menu's, and a game may cut the list while one person's page is open. Being in the
  party's bytes isn't having been met (Final Fantasy VIII, Breath of Fire IV, 2026-12-31). A party of one proves no order: Mario's HP vanished when a
  fight put the second fighter first. See each list once with two or more in it, out of a fight and in one.
- **As the place changes, the new number comes before the player's new spot,** for a second or two, and a fight keeps the last field's number wherever
  it began. Look for the number the scripts or the ground were loaded for (Final Fantasy IX, 2026-12-30).
- **A bit named "menu" may also be set as a fight begins.** Check a flag's meaning there too, not only with the menu open and shut.
- **Give every number of what the game is doing a real picture, one from the middle of a load too.** One named "arrival" was a flight between two places, and put the player in the
  Map's corner for some seconds (Spyro 2). A shared save has the same gap: parts named only as an area loads read 0 of 30 on the screen before it (Pikmin, 2026-12-31).
- **Two ids alike prove nothing about their order, nor one save a list:** a weapon and an armour were both 32, and a list of names had grown in the next save. Compare records and
  saves whose bytes differ (Breath of Fire IV, 2026-12-31).
- **In the first run with control, compare HP in the middle of a fight, look at the place on the winnings page and open the menu:** a fight can keep
  its own copy, and no source named the menu's mode (Breath of Fire IV, 2026-12-31).
