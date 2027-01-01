---
name: verify-mabel-plugin
description: Verify a Mabel plugin against the running game: load a known moment (an emulator save state), read what the plugin reports through a local Mabel daemon, cross-check memory through the emulator, and screenshot both. Use before calling a build verified, after changing offsets, or when promoting a first-pass (unverified) pack.
---

# Verifying a Mabel plugin

Tests prove the decoder does what you think. Verifying proves what you think is true of the game.
A plugin's build is **verified** when a known moment of the game reads correctly: the right
location, counters that match the screen, and, for an emulated console, memory values the
emulator itself agrees with.

## 1. Pick moments the screen can confirm

For each build, pick one to three moments with distinct, visible values: a town with an odd rupee
count, a dungeon with keys, a menu. For each, write down what the screen shows. Include at least
one moment that's **not** gameplay (title or file select), so "no save loaded" is checked too.

**A value no screen shows can still be checked against one that does.** Sonic Adventure's A
target times appear on no screen. But the save keeps each stage's best time, which the Trial stage
list draws, and the A emblem won.
- Read both from two shared saves' RAM dumps. Every A won had a best time inside the disc's
  target, and every A missing had one outside it. A table read at the wrong address or row can't
  split the stages that cleanly.
- Then match a run's stage-list screens to the same reads.
- Name every dump the README cites by its run id and save, never "a Station Square run": the
  evidence lens couldn't trace one (2026-12-21).

## 2. Get to the moment

**Get there in this order: a TAS replay here, the attract demos on the PC, then a short list for a
person.** Don't play a game by screenshot → input → screenshot. Instead:

1. **TAS replays in the emulator on the dev machine** (`drive tas`, below) reach deep moments
   frame-exactly. Use them for anything past the title. To check a pack on them, run its own
   source over each snapshot's `rdram.bin` in a scratch vitest file (an `rdramMemory` like Mario
   Golf's `source.test.ts`, the pack's build id) and project each state's `position`, `enemies`
   and `npcs` through the layer's affine onto the map `extract-assets` built; set the drawing
   beside `screen.png` for a few frames. `--watch` keeps snapshotting to the movie's end: once you
   have the frames you need, `Stop-Process` its BizHawk and the snapshots taken stay. If the
   command dies while BizHawk plays on (WSL under load: EIO on `/mnt/c`, a lost interop call),
   don't rerun: wait for `done.txt` in the run folder it printed, then rerun the same command with
   `--collect <run id>`. It prints the PID and `Stop-Process` to end that BizHawk instead.
   With no TAS, or for a moment a save reaches sooner, start from a save: `drive attract <rom>
   <frames> --save <file> --steps-file verify/<game>-load-save.steps`. The recipe (power-on to
   the loaded file: `wait 12s`, `Start`, …) is written before the run from an idle run's
   screenshots, followed blind, checked from the snapshots afterwards, and adjusted between runs.
   Keep the save out of the repo; the recipe holds the menu path only
   (`docs/emulator-driving.md` (in the core repo), "Starting from a save"; SM64's file select, 2026-12-07).
   On the gaming PC with the screen off (consoles with no TAS: GameCube, PS3), the same kind of
   recipe runs in a headless game: `gs-game recipe <name> <file.steps>` (`wait 30s`, `Cross 0.5s`,
   `shot <label>`), in the headless emulator profiles, never the player's; a PS3 save goes in with
   `gs-game save-import <folder>` (docs/emulator-driving.md (in the core repo), "Headless runs on
   the gaming PC"). Its screenshots land in a new
   `~/.local/share/mabel-dev/runs/headless/<stamp>-<app id>/`, which `recipe` prints first:
   keep that line (`| grep -o "runs/headless/[^ ]*"`) rather than `tail` its output, or you go
   looking in `~/.cache/mabel-dev/runs/`, where `drive` runs go (2026-12-21). For a picture
   that differs by character, one recipe per character (the select's Right pressed 1 to n times)
   gets every face in a few minutes each.
   A game's menu may remember the last slot picked, so a recipe moves from that slot, and the "loaded"
   picture is checked to be the right save before the rest is believed. A copy of a save filled in by hand
   with movement abilities, set at a bench, takes a blind recipe through many rooms and tests Items against
   the game's own pages; say in the report that it was filled in (Hollow Knight, 2026-12-29).
   Before writing a step that uses something, read in the game's files how it is used: a bell to be looked at was
   struck, and the try was lost. Measure the jump and the walking speed from the first run before planning a climb.
   **A fight isn't something a blind run can prove:** a recipe that waits for an enemy to come close is struck first, and the player died twice
   without landing a blow. Leave hits and kills to somebody playing, and say "not seen" until then.
   **A talk that opens by itself ends when the player's own routine in memory says so,** not after so many presses: in Resident Evil 4's radio
   call it is 5 until the call is over, so press A while it is 5, then B until he can turn, for A opens the file the call leaves behind.
   **Log the game's frame counter with every sample:** it alone tells a frozen emulator from a paused game. Keep a frozen start's dumps
   (Resident Evil 4, 2027-01-01).
   PS3 lessons (Demon's Souls, 2026-12-14): a shared save is often PFD-encrypted and from another
   region. Decrypt its data files with the game's secure file id (save editors list it), rename
   the folder to the pinned disc's title id with the `PARAM.SFO`'s directory name to match, and
   drop `PARAM.PFD`: RPCS3 keeps saves in plaintext and loads it. `save-import` refuses only
   while headless RPCS3 itself runs. The sticks are `Stick Up` … `Right Stick Right` in
   `gs-game press`. To snapshot memory beside the screen,
   a probe started as the game's parent (gamescope → probe → `mabel run` → rpcs3) may read it
   under `ptrace_scope=1`; keep its reads inside the guest's 4 GiB, past which lies RPCS3's own
   memory (mabelguide-ps3 `tools/ps3-headless/`). Start it with `gs-game headless <name> --under
   <program> [args]`, never a start script of your own, whose game the check runner takes for the
   player's and pauses every check for. In its trace, record "the pointer is 0" and "the page isn't
   mapped" as different values. Have the run tool refuse a reused run name and wait for a dump to
   finish before it stops the game, and keep the dumps until the reviews are in (Demon's Souls,
   2026-12-23). RPCS3's real process is `AppRun.wrapped`, not
   the AppImage. A paused emulator can't be screenshotted: read memory just before and just
   after the shot instead. Wait on a PID, never `pgrep -f '<pattern>'` in a loop: the loop's own
   command line matches and it never ends (twice on 2026-12-15).
   A save editor's layout is a lead for memory, never a map of it: in Demon's Souls the stats sit
   0x44 bytes before the save's offsets, the equipment 0xE4 before, and the inventory isn't
   inline at all (a count, its room and a pointer to the records, which keep the save's 32-byte
   shape). Find each block by scanning one snapshot for a run of a known save's values (its
   equipped ids in order, its first records) rather than carrying one shift over (2026-12-21).
   Open every menu screen once in a mapping run with a `shot` after each press, and write the
   real run from those shots: the equipment screen's cursor wraps between two rows, so the ring
   slots were six presses right of the helmet, not below it. Changes the game makes from a menu
   are blind-safe: using the quick item (one press in play) moves a record's count, and the
   equipment screen's unequip empties a slot, so an inventory or a worn slot needs no pickup.
   GameCube lessons (The Wind Waker, 2026-12-14): a headless game reports to the daemon at
   `MABEL_SOCK` with the plugins in `MABEL_PLUGINS_DIR`, so launch it (`gs-game headless`)
   with your scratch daemon's values; launched without them it reports to the PC's daemon, and
   yours logs only menus. To back a position read, put each screen's read position on the map
   the plugin built from the player's disc: the pin against the screen and the game's own
   mini-map, and each stick walk's direction against the heading read at its end
   (mabelguide-gamecube `verify/wind-waker-walk-*.steps`). Note the run, never the numbers.
   To walk a 3D game to a spot blind (Wind Waker's pot, 2026-12-15), steer with the camera: a
   held `Stick Up` runs the camera's way in a straight line, and `Right Stick Left 0.43s` at rest
   turns the camera (and so the next run) by about the same amount each replay (a few degrees apart
   across runs: aim a leg so that still ends on the target); a sideways push
   instead curves as the camera swings after Link. Measure each turn and leg from the state's
   position log, plan the next run's numbers from it, and end a leg by walking into the thing
   (a pot stops Link, facing it). In Demon's Souls a strafe swings the camera and bends the path,
   and R3 locks on when an enemy is near: check the route against the walkable floor before the
   run (2026-12-23), and its heights on the built map: a start swam under the dock (Super Mario Sunshine, 2027-01-01). Plan the route on the room's ground drawn from the player's own
   files, with the pot and the spawn from the room's actor list.
   To catch the memory behind a state change you can't time (a stage or place switching as a
   walk crosses a doorway), have the script that tails your scratch daemon's state log run
   `mabel drive ram <pid> <out>` the moment the read value first changes. The dump then holds the
   bytes the read came from, and the screenshot nearest it shows what the game showed
   (mabelguide-gamecube runs ww46 and ww47, 2026-12-15). Give the watcher the emulator's PID
   from the run, not a process name: ww45's dumps never happened because its watcher looked
   for the wrong name.
   A GameCube emulator's process is found with `pgrep -x "Video thread"` (the Dolphin core's
   thread name, matched exactly): `pgrep -f "Video thread"` matches command lines and finds
   nothing, so a busy check written that way never sees a running game. Before planning runs on
   a shared `.gci`, read its first four bytes: a `GZLJ` (Japanese) save can't load on the US
   disc, and `gs-game save-import` refuses it naming a missing `MemoryCardA.JAP.raw` (every
   CryZe casual and 100% save, 2026-12-15).
   To see a table of save bits on the game's own screen (Wind Waker's 134 gallery figurines,
   2026-12-15), edit a shared save rather than hunt for saves at each stage: set the quest log's
   return place to the room that shows the bits (its stage name, room and spawn point), write the
   bits in two patterns (even numbers only, then odd only), and fix the game's own checksums (Wind
   Waker sums each Quest Log's bytes, and their complements, into the 8 bytes after it). Record the
   tool, the byte ranges changed and the sha1 before and after, and keep the saves in the
   scratchpad. A game may ignore an edited position: compare the first position read with the
   edit. Edit only to a place the save's character could have reached: otherwise the game may move
   them or leave state unset (Demon's Souls, 2026-12-23). Compare one Quest Log edited two ways, never two Quest Logs: each loads Link facing
   its own way, so the same recipe frames another view, while the two edits of one Quest Log
   frame the same view and differ only in what the bits draw. Each spot is then filled in one
   frame and empty in the other; name the spots from the room's actor list drawn as a plan.
   To frame a room's spots without walking (walking that changes nothing falls outside a shared
   save's presses), look from where the game puts Link: Wind Waker's first-person view (the
   C-stick up, `Right Stick Up 0.3s`) holds Link still and each `Stick Left|Right 0.25s` pans
   it a step, so one recipe sweeps a hall in about eleven frames, the same on both edits. Read
   each frame's heading from the state log as the plateau after the pan stops, project every
   spot from the actor list (the focal length fitted once from two spots), and crop each spot from
   the frame where the fewest nearer spots cover it, the two edits side by side. Count a spot
   only when its own edit shows its subject (recognisably that one, as the game names it) and
   the other shows its stand empty: in Wind Waker's galleries the back rows crowd each other from
   the door, neighbouring stands of one parity can't be told apart, and visitors walk through
   the hall, so 73 of 134 passed from the door, and walking in and looking from the door with
   sparse sets passed the other 61 (mabelguide-gamecube#2). Check the state log read each edit's
   pattern in every run before reading a frame.
   For the stands the door can't see, set sparse groups (no two neighbouring stands in one save: a
   back-row figure then shows above the empty stands before it) and walk in. A room with one spawn
   point can't take a return place deeper in, so the recipe walks: a timed `Stick Up` from the
   spawn, then the same first-person sweep. Walk and door runs see different stands: the walk
   passes beside the front ones, so also look from the door, no step, on the same saves, and give a
   stand whose column the save fills behind it a save of its own. The stop lands differently each
   run (Link's start and the walk-in vary by tens of units), so read each frame's position as well
   as its heading from the state log, and pick the frames per stand afterwards, not per recipe
   step. In Wind Waker `L` is Z-targeting: pressed near a visitor it locks on and turns Link round,
   so press it once at the spawn, before anyone is near, and never mid-walk. The menus' timestamps
   lag the presses by about a second, so align a recipe's shots to its log on the first move after
   the spawn, not on the file select: the first change after Link has stood still three seconds or
   more (the game walks him in first, and its turn into the first-person view may not change the
   heading the state reads). Give each verified spot a committed sighting (run and shot, filled and
   empty) and a test, gated on the runs' state logs, that each run's save held the bit set or clear
   in every state it logged.
   A pickup made blind: from a spawn with the thing ahead, `L` puts the camera behind Link, a held
   `Stick Up` runs about 510 units a second (Wind Waker), so time the leg from the distance and
   end with a short sideways step across the spot; the state log's bit going 0 to 1 with the
   counter moving (rupees 820 to 840) is the change the game made (run take-1). Random battles ruin
   a blind walk: pick a save with a chest beside its save point (mabelguide-ps1, 2026-12-23). At sea, pick a
   sector with nothing that shoots: at Cyclops Reef by night Link was knocked out of the boat
   two seconds into the turn (run salvage-1), and the boat turns in place far faster than the
   tiller's numbers suggest (about 70 degrees a second at full stick).
   To check a table of names (an index to a subject) against the game, read the game's own
   message for each index from the player's disc in a gated test and assert only the list of
   mismatches: the text stays in the test's memory.
   For per-place save bits (chests opened, items taken, treasure salvaged; Wind Waker, 2026-12-15),
   find the spot from the player's own disc before editing: walk every room's actor list and
   spawn points (on the PC, niced, output in the scratchpad) and rank each collectible by its
   distance and bearing from a spawn's facing; a spawn with the thing straight ahead within ten
   metres or so frames it from the first screen. Set the return place's room and spawn point too,
   and anything the thing needs to show (a night-only light wants the save's time set to night).
   Compute a card offset from the game's own save routine: Wind Waker's card packs the save's
   parts (`memory_to_card`), so its stage tables sit 0xC before their place in RAM. Then add a
   run that makes the game set the bit itself (Link runs into the shut chest and opens it). Pick a
   room with no enemy over the spot: a Red Bubble burning on the Tower of the Gods' dais hid both
   chests in both frames. Two edited copies say which value goes with which screen, not that the
   bit follows play: a kind ships only once one side is the save's own value (a chest the player
   opened, edit only the return place) or a run where the game changes it; field items and
   salvage stayed not tracked for want of one. A small thing to one side of a spawn may sit out
   of the first frames (the camera starts close behind Link): before the run, check the recipe's
   turns bring its bearing into view, not only that it's near.
   A bit only a fight sets (a boss beaten; Wind Waker, 2026-12-15) needs no walk: put the return
   place on the boss room's plain spawn point (the room's mode-0 spawn, facing the arena) in an
   end-game save whose bit is its own, and copy it once more with the bit cleared. One look-round
   recipe then frames the empty arena with its warp beside the boss fighting, for every boss
   alike (six bosses, twelve runs, one recipe). Take each boss's table from its boss room's own
   stage file (STAG's save table, from the disc), not from the dungeon's name: rematch rooms
   use another table. Before calling a save the player's own, diff it with the shared saves:
   the Wind Waker "player's save" on the card was a shared one put there for them that morning.
   A wait loop over ssh must not `pgrep -f` a name its own command line holds: it never ends.
   To see whether an emulator runs on the PC before a run, ask `gs-game running` there
   (`player: … | agent: …`; start only when both say none), never by process name (Xenia's is cut
   to 15 letters, RetroArch renames itself), and never `pgrep -a` or `ps` with arguments: the
   emulator's command line names the player's disc or ROM, which then sits in the transcript (a 2026-12-21 check printed
   another agent's disc path that way).
   To back a live enemy and NPC list, pick a save whose creature stays on screen: a companion
   following Link (Wind Waker's Tetra in Hyrule Castle) or a boss arena; a town at night or in
   rain, or a sea sector, loads creatures thousands of units off camera. Walk a RAM dump's actor
   list with the pack's own reader and list the process ids the pack's table doesn't name: an
   actor table built from the decomp's file headings missed the headingless townsfolk, so
   Windfall read no characters until the dump showed them (mabelguide-gamecube runs pins-2 to
   pins-8).
   To confirm an address rather than only read it, **poke and watch** (the maintainer, 2026-12-08):
   `--poke <frame>:<u8|u16|u32|f32>@0x80xxxxxx=<value>[:hold]` or `--poke-file` on `drive tas` or
   `drive attract` writes the value at that frame (`:hold` until the next poke of the field) and
   snapshots just before and 30 and 120 frames on. Plan the pokes before the run, follow them
   blind, read the screenshots after. A poke the screen shows is screen evidence; one it doesn't
   show proves nothing either way (a HUD may redraw only on an event: poke just before one the
   movie has). Poked snapshots file apart and carry `poked.json`; `drive find` and `codes` refuse
   them without `--poked allow` (docs/emulator-driving.md (in the core repo), "Poke and watch").
   `--press <frame>:<button>[:<frames held>]` or `--steps "…" --steps-at <frame>` on `drive tas`
   presses on top of the movie (to open a menu that shows the poked value), planned and blind too;
   the recipe's span is quiet (the movie's pad at rest), so its cursor stays where the recipe puts it.
   To name a table of counts (an inventory) from a menu, poke every unnamed count in one run,
   each to its own byte's index (so the menu's ×N, in decimal, names the byte), then scroll the
   list with one `DPad D, wait 30f` per row: a press snapshots at its frame, so each row shows on
   a screenshot, and a count the list never shows is a byte it doesn't list. Castlevania: LoD's
   28 item names took two runs this way (2026-12-08); a first run of six counts 1 to 6 hid the
   sixth below a five-row panel. Steps name the D-pad `DPad U/D/L/R`, not `Right`.
   To name what each kind of pickup gives (map pins), find the pickup's table in code first
   (the row the actor's kind indexes, the routine that adds it), then hold the live actor's kind
   field from just before one of the movie's own pickups, a run per kind, resumed from the
   snapshot before it: the text box names the kind and the count, gold or jewels that rise
   confirm it. Castlevania: LoD's 17 unnamed kinds took 17 runs of about 15 s each on one
   pickup (2026-12-08). A pickup with a cap can show no text box at all when its count is full
   (LoD's power-up at 2): poke the count below its cap in the same file. Read a tie-in table
   (here kind → item id) from RAM rather than assuming a constant offset: LoD's rows put the
   gold between the cards and the keys and the knife after the axe, so no offset fits.
   To check a position the map reads, write it once (plain, not `:hold`) and read it 30 frames on:
   if it's back, the game copies it from elsewhere every frame. Search the snapshot for the same
   f32 (x, y) pair, then poke each candidate in a run of its own (about 20 s each): the source is
   the one the model follows, and he goes on from there. LoD's model was a copy of +0x1C of the
   struct 0x801CAC24 points to (2026-12-08). Resume where the normal camera is behind him: a
   boss camera hides the move, and a large step can push him out of shot, so the RAM is the
   evidence and the screen only a sanity check. A run that fails with curl's error 23 while
   "installing" BizHawk hit a passing I/O error on `/mnt/c`: check the folder lists, then rerun.
   For what breakables or chests drop, find the drop from the runtime side first: in a
   snapshot just before a known drop, find the live breakable objects (their id and update
   pointer), dump the structs they point to, then search RAM for the row of values you see
   there (two known drops in one room pin the stride). The match leads to the table, and a
   search for words pointing at it leads to the code that indexes it (LoD: a per-map pointer
   table, rows in the map's overlay, indexed by the entry's fourth variable, 2026-12-08). Then
   poke the table's row, not the live object's copy: the break code re-read the row. In a zsh
   heredoc write `${kind}:hold`, not `$kind:hold`: zsh reads `:h` as a path modifier and the
   pokes line came out `=.old`.
   When the code indexes a table with no bound, bound it by the row's shape: the range the code
   accepts (LoD's breakable sends the row's look through a 16-entry jump table) and the values
   every real row holds; then a ROM test checks the shaped run covers every index used and the
   row after it fails. To learn who sets a flag, read the engine's flag routines (LoD: test at
   0x800048A0, set at 0x800048C4), search the code for calls to the set with that flag, and check
   the spawn gate's own bits; a flag several entries and the overlay share is a room event, not
   the object's own (2026-12-08). `llvm-mc` (Ubuntu: `llvm-mc-18`) `--disassemble -triple=mips-unknown-linux -mcpu=mips3`,
   fed hex bytes, disassembles raw MIPS.
   Before counting on attract demos, check the decomp for what starts the demo state: Conker's
   never does, so its idle run sat on the file menu. A blind new-game recipe instead (the empty
   GAME 1 file, then no input; `verify/conkers-bad-fur-day-new-game.steps`) plays the game's own
   opening, which placed Conker in four levels over about 25000 frames (2026-12-07).
   An attract loop may never reach gameplay: Star Fox 64's is the logo, a cutscene, the title and
   the ranking, with no flight demo. Such a loop verifies the boot and title phases only; the
   in-flight fields (level, position, HUD, actors) need a TAS movie made on that build, and the
   README says they are unchecked until one runs (US 1.1, 2026-12-13).
   Before calling a replay desynced, count the RAM bytes that change between late snapshots: a
   hundred or two means the emulator hung (Pokémon Stadium's "desync in the castle's hall" was
   its first battle, frozen: BizHawk 2.9.1's mupen64plus stalls at the start of its battles with
   both GLideN64 and angrylion).
   A replay that ends without an error can still be shifted: before trusting a RetroArch TAS
   frame, check that the movie's first input lands on the frame the movie gives it. RetroArch
   1.22.2 read a power-on replay's frames 16 bytes late, so an idle opening put every input four
   frames early and nothing errored (`docs/emulator-driving.md` (in the core repo), 2026-12-07).
   With no movie at all, count a new game's menu presses from the decomp's menu `Update*`
   functions and watch the menu-screen global per snapshot (Mario Golf: Start, Start, seven A's
   at 4 s reached a tournament first time). A game's own limit can finish a record without good
   play: blind swings every 13 s hit Mario Golf's par × 3 stroke limit, which wrote the hole's
   card. The HUD can lag the struct (the card counted the hole at once, the HUD's to-par only on
   the next hole): pick evidence frames after the screen has caught up, and say so in the README.
   Check enemy dots by projecting each through the game's own view matrix (the field of view
   sits beside the 4/3 aspect in the perspective setup) and drawing the marks on the screenshots.
   Before calling a mark "off" a flyer or a boss, check the point moves with it: Castlevania:
   LoD's bats keep their model root still (the same x, y, z over 150 frames of a dive), so no
   camera fix helps; its bosses' child joints (each node's matrix translation) follow the body
   while the root stays at the base. To learn what an enemy-list state means, find who writes it:
   code in a TLB-mapped overlay reaches main-RAM routines through `lui`/`addiu` + `jalr`, not
   `jal`, so search for the routine's address halves, and read the argument from the `jalr`'s
   delay slot first (LoD's giant skeleton passes 2, 3, 0x12 and 0 to the list's add routine; a
   scan that took the nearest earlier `addiu a1` miscounted them). A type seen in two frames
   needs a third: an unpoked resumed run of a few frames between the TAS's snapshots takes under
   a minute. Poking an enemy list's
   state doesn't wake the creature when the list only mirrors the actor's own state (LoD's
   skeletons stayed under the floor), and a model's position may be a per-frame copy the game
   rewrites: LoD's player model (+0x50) is refreshed each frame from +0x1C of the struct the word
   after `playerModel` (0x801CAC24) points to, and poking that source moves him, who carries on
   from there. Check the poked field reads back changed a few frames on before reading the screen.
   Before spending runs on a sister decomp's lead, check which of your game's code files call
   the routine: LoD's time-of-day routine is called only by Castle Wall's dragons, so night runs
   couldn't wake its skeletons (2026-12-08). Find an overlay actor's code by matching its +0x10
   routine offset to a function start in each file. A creature that won't wake where you poked
   may wake elsewhere unpoked: LoD's skeleton was settled in Foggy Lake's hold, where its spawn
   variable differs. A state value can mean a different phase per creature (2 is "rising" for
   LoD's skeleton), an enemy's body can sit at a child joint rather than the model's root (check
   it against the lock-on reticle), and one actor id can be a generic spawner (check the spread
   of its spawn variables before treating it as one creature). A collision hit word the game
   rewrites every frame can't be poked to fake a hit. `drive --resume` needs a frame that's in
   the replay's snapshot folder; window runs file their own folders.
   A resumed run (`--resume <frame>`) names its log after the frame and overwrites an earlier one's.
   Every new recording goes in a folder of its own, never into a shared snapshots folder: tests
   sweep those, and one recording changed a passing test (2026-12-25). Window snapshots can land on
   the TAS folder's frames, so move them out right after the run.
   A cutscene can pose the player off the collision (Conker on the throne): in a projection
   check, require a drawn floor in play, and in a cutscene only where the screen shows the
   player standing.
   If an attract run sits on the title, read the title's state before blaming the movie:
   Pokémon Puzzle League waits on its boot HVQM video, which BizHawk 2.9.1 never plays (two
   30000-frame runs stayed black). `drive attract … --retroarch <exe> --core <mupen64plus_next
   .so>` got through (the title by frame 800, 2026-12-08); it takes `--every`, `--pak`, `--press`
   and recipes, not `--watch` or `--save`.
   For dense frames from a long attract run, make a short movie, take a sparse first pass
   (`--every 9600`), then resume at the demo with `--every 10 --resume <frame>`: Mario Tennis's
   rallies gave 901 snapshots in about 20 minutes.
   A known real-world geometry turns a screenshot into units: fitting an ITF court to each
   frame's lines gave Mario Tennis's 14.7 units a metre, and clamp values the ball never passes
   gave the arena's walls. Compare step-to-step motion with a heading to settle which way the
   angle runs.
   When a press seems dropped: a screen may take two (Castlevania LoD's Expansion Pak screen), a
   menu may read only the stick (`Stick Down`: Bomberman Hero's file screen), and a shared pak
   the game calls abnormal may only need its ID block's check words rewritten (the doc has the
   sum). Trace the game's state id per snapshot to see which press moved it on.
   **A PS1 disc with a TASVideos movie** replays like an N64 one: `drive tas <movie.bk2>
   <disc.cue> <frames> --emulator bizhawk`, on the BIOS dumped from the maintainer's own console
   (`PSX_BIOS` in `.env.local`; never download one, and never print its path or a disc's: name
   them by hash, build id or serial). The run refuses a disc whose BizHawk hash isn't the movie's
   header `SHA1` and a BIOS that isn't the movie's `PSX_Firmware_U`; `--other-bios allow` plays
   it on yours anyway, and then the run's own screens must show it in sync at every frame your
   evidence names (read them after the run). Its frames are exact, its snapshots are in the
   attract layout below, and `--poke` (MainRAM, little-endian) and `--press`/`--steps` (the pad:
   Cross, Circle, Start…) work as on the N64 (docs/emulator-driving.md (in the core repo), "PS1
   TAS replays"). Follow a pointer the pack reads (an actor, its stats) in `ram.bin` at a frame
   whose screen shows the value: Vagrant Story's HUD HP is the quickest check.
   **A PS1 disc without one**: `drive attract <disc.cue|.m3u> <frames> --every <n> --retroarch <AppImage>
   --core <pcsx_rearmed_libretro.so>` plays it in RetroArch on pcsx_rearmed's HLE BIOS with no
   input and, at each sample, pauses it, reads the 2 MB RAM through `/proc` (the daemon's own
   attach) and has RetroArch shoot that paused frame. Snapshots key on the build id
   (`snapshots/<SERIAL>.<exe crc32>/attract-…/`), RAM little-endian (`ram.json` says so), and
   `drive find`/`codes` read them as they are, PS1 GameShark lists included. Frames are counted
   by the clock (a few frames late, ~3% ahead of the game's own vsync count): pick snapshots by
   name, never read a frame number as exact. Never `--watch` a timer (the run refuses one that
   changes at every poll): `--every` it. Check a first run's RAM is the console's: the boot PS-X
   EXE's text at its load address (Vagrant Story: 91.8% equal at 0x80010000, 2026-12-11) and
   `screen.png` showing the game (docs/emulator-driving.md (in the core repo), "PS1"). Which run a PS1 address needs
   is the PS1 row in `memory-offsets.md`: a TAS replay where there's a movie (frame numbers in the
   evidence), an attract run where there isn't (snapshot folders); an attract run can't poke or
   press, a TAS replay can.
2. **Attract demos on the PC:** launch the game with `gs-game`, send no input, and sample the
   daemon's state and position while the demos play. SM64's demos alone covered seven courses.
   Packs report a demo as `menu` or `cutscene` with no position, so read the same addresses
   straight from RAM over RetroArch's command port (55355) with a small sampler on the PC, and
   project them onto the drawn map. The PC's RetroArch (1.20) answers `READ_CORE_RAM`
   (RetroAchievements addressing, little-endian words), not `READ_CORE_MEMORY` ("no memory map
   defined"); `SCREENSHOT` saves the screen into `screenshot_directory` a few seconds later, for
   comparing markers with the screen. Skip a slot whose floats read NaN (mid-write), and expect
   one stale sample at a change of level (DKR's map id moves a poll before its racers).
   Smash's How to Play and two VS demos, DKR's six attract races and three BK demos all
   sampled this way on 2026-12-06. Never `pkill -f` a pattern your own ssh command line
   contains: bracket a letter (`"gs-sampl[e]"`).
   A game the core's demo page runs in the browser (Freedoom, through mabelguide-idtech1's wasm
   reader) needs no PC for this: build the page with the last Pages run's `engine` and `plugin`
   artifacts (`gh run download <run> -n engine`, then `MABEL_ENGINE_DIR` and
   `MABEL_DEMO_PLUGIN_DIR` for `yarn build:demo`), serve `packages/web/dist-demo` and read
   the app in headless Chromium while the reels play. Read the panels, not the strip: Doom's
   strip says "Watching the game's demo" during a reel while the Inventory's "This level" cards
   still show the live counts. A check of what a reel does takes its baselines per run of a
   level at test time (`tools/ui-check-demo-pickups.mjs`, DEMO-42), and a reel proves only what
   its marine does: on 2026-12-21 Freedoom 1's four reels killed and picked up within seconds
   but found no secret, so the wasm build's secret read stayed unconfirmed.
3. **A person** proves the rest with a few quick sanity checks: panel, label as the UI writes it,
   expected value, and how to reach it in under a minute.

Scripted routes from boot to a menu or a first race (`verify/*-retroarch.json`) are still fine:
they are fixed inputs, not play. For an emulated console, the driving loop they use is
proven, and Mabel's `mabel drive` does each step (`docs/emulator-driving.md` (in the core repo)):

```sh
mabel drive press Return 120          # keys, with hold times
mabel drive peek <pid> 0x800dc50c:4   # guest values, read frozen
mabel drive frame <pid> screen.png    # the screen the game drew
```

The steps:

1. **Pause:** `SIGSTOP` the emulator process. `SIGCONT` resumes it. Memory stays readable while
   it's stopped.
2. **Read the plugin:** a local Mabel daemon with your build reports the state over its
   WebSocket (step 4 below).
3. **Read the screen from the game's own memory**, not the window: libultra's `__osViCurr`
   points at the video context, whose word at +4 is the framebuffer (RGBA5551, 320×240 for most
   games). Without symbols, find `__osViCurr` as two adjacent words in the first 4 MB pointing at
   two contexts 0x30 bytes apart that sit just before them, each holding a framebuffer pointer.
   Grabbing an emulator's window can come back black (WSLg, GPU surfaces).
4. **Press buttons:** XTEST key events into the emulator's window (Gopher64 maps Start to Return,
   A to Left Shift, B to Left Ctrl, Z to `z`, the stick to the arrows). Those need the window to
   have the keyboard, which an unattended WSLg run never gets. **RetroArch needs no focus:** its
   network RetroPad takes `pad:` keys (`mabel drive press pad:START 120 pad:B 6000`). Start it
   with an appended config holding `network_remote_enable = "true"`,
   `network_remote_enable_user_p1 = "true"` and `pause_nonactive = "false"`, and write the
   route's `press` steps as `pad:` keys. With mupen64plus-next, RetroPad **B is the N64's A**
   (confirms menus in Mario Kart 64 and F-Zero X, accelerates in F-Zero X) and RetroPad A is the
   N64's B. mabelguide-n64's `verify/mk64-gp-start-retroarch.json` (with
   `verify/retroarch-pad.cfg`) is the worked example: it passed `mabel-plugin verify` from
   boot to a Grand Prix race with nobody at the machine.
   The network RetroPad takes the **analog sticks** too: `pad:LSTICK:<x>,<y>` (and `RSTICK`,
   the C buttons under mupen64plus-next), each -1..1 with +x right and +y down, held for the
   hold time and then recentred. It moved Mario Kart 64's menu cursor live. Menus with an
   analog cursor (GoldenEye's folders, missions and difficulties) can now be steered; a route
   written before this, like `verify/ge-dam-start-retroarch.json`, may still pin whatever the
   cursor rested on.

Script the route per game as inputs plus checks, such as "Start until game state 4, hold A for
9 s, expect place and lap". Prefer moments a route reaches from boot.

- **Deeper moments:** TASVideos input recordings replay from boot to documented frames (check
  that the replay arrived; they can drift between emulator versions). Battery saves
  (`.eep`/`.sra`) work across emulators. A save state is the last resort: tied to one emulator
  version, and it needs a person to make it. Keep saves and states out of the repo: they're game
  data.
- **Replaying a TAS (N64, BizHawk `.bk2`)**: `mabel drive tas <movie.bk2> <rom> <frame>,…
  --retroarch <AppImage> --core <…_libretro.so>` replays it in RetroArch, unattended, and
  leaves a snapshot per frame in `~/.cache/mabel/snapshots/` (state, EEPROM, `rdram.bin`,
  `screen.png`); later runs start from the nearest one. Diff `rdram.bin` before and after an
  event the screen shows (a fruit eaten, a hit) for candidate addresses, then confirm each in the
  decomp. Before trusting a frame, prove the replay is in sync: check moments the run must hit
  (a menu choice, a random roll it stops on, a count) in memory and on the screen, and compare
  the game's own frame counter between cores. Limits: it stops before the movie's first reset;
  `mupen64plus_next` (resumable, screens via angrylion) clamps sticks past ±119, which the game
  can tell; `parallel_n64` sends −128..127 exactly (`--options <file>` sets its RSP/video) but
  only plays from power-on, and booted slower than the movie expects. Opposite C buttons held together
  (C Left with C Right) replay exactly on `mupen64plus_next`, which takes each C button as a
  RetroPad button; `parallel_n64` refuses such a movie unless `--opposite-c allow`, which
  sends them as neither. Neither kept Yoshi's
  Story's 100% movie in sync (`docs/emulator-driving.md` (in the core repo)), so use the snapshots for diffing real
  events, not "frame N is event X". Fetch the movie on demand and keep it, and the snapshots,
  out of every repo.
- **Replay a TAS in BizHawk** when you can: `drive tas … --emulator bizhawk` runs the movie in its
  own emulator (Windows BizHawk from WSL, version from the movie's header; an older movie needs
  the nearest release that runs: 2.2.1's N64 plugins heap-crash on Windows 11 24H2), so it
  should stay in sync where RetroArch's cores drift. Star Fox 64's glitchless 7190 played in
  sync on 2.9.1. From WSL, start Windows
  programs through `/init <exe>` (Mono's binfmt handler intercepts `.exe`s otherwise), never
  through a shell-built command line (a lost apostrophe in a ROM name gave an empty window),
  and run a Windows game on a hidden desktop from its first start (`drive` starts BizHawk on one, by
  `startWindowsProgram` in the core's `packages/drive`): minimized, it still takes the front. A modal box stalls an unattended run: find one with
  UI Automation or EnumWindows on the PID, and check the Application event log for APPCRASH.
  Prove sync as above before using a frame. Pick the movie in this order: glitchless/100%/standard
  categories that play the game as intended, the newest BizHawk, the default core and plugin;
  avoid ACE, wrong-warp and game-end-glitch runs, and read the submission (`tasvideos.org/<n>S`)
  for sync steps. Download the movie by hand from its submission page and keep it in the
  scratchpad. Its sha1's first 12 hex digits name the snapshot folder, so an
  earlier run's snapshots tell you which movie they came from. On Windows 11 24H2 old Mupen64Plus code fails (the dynarec,
  Glide64mk2): a movie that sits at frame 0 or crashes may run on `Core` 1 (interpreter):
  `drive tas … --cpu interpreter` replays such a copy, but it is a deviation: prove sync (menu
  picks, counts rising steadily, no lost health, level clears) before trusting any frame of it. A movie asking
  for Jabo (`VideoPlugin` 3, gone in 2.x) is refused; `drive tas … --video gliden64` replays a
  copy on another plugin (no hand-made zip needed): when GLideN64 (4) leaves BizHawk's
  screenshots stale and `screen.png` comes out as noise (a framebuffer it misreads), use
  `--video angrylion` (5), the software renderer: slower, but every screenshot is the frame
  (Mario Tennis, 2026-12-05).
- **Only a `.m64` (mupen64-rr)?** `drive m64 <movie.m64> <rom> --out movie.bk2` converts it with
  one BizHawk pass that hands each pad read the next sample. It syncs where the game reads the pad
  as it did under mupen64-rr: check the samples-per-VI first (Yoshi's Story 1982M, ~1 a VI,
  synced to its second reset; F-Zero X 2467M reads during BizHawk's boot logo and desyncs at the
  title). A reset timed to a save (to skip a cutscene) is where a conversion stops syncing: take
  frames before it. The ROM must match the movie's CRC1 and country: many SM64 and Smash `.m64`s
  are for the Japanese ROM. A frame that reads the pad twice for two different samples can't be
  held in a `.bk2`: the conversion refuses unless `--inexact allow`, and then sync must be proven
  past the first such frame it names.
- **Naming an enum's values from a TAS** (an ability, a character, a fruit): the decomp often
  proves the address and the numbering but not which value is which. Replay with `--watch
  <addr>:<size>` and "-" for frames to log every change, then replay to a few hundred frames
  after each value's first change and read the HUD (the change frame itself often predates the
  HUD update). On 2026-12-03 this settled Kirby 64's base abilities (1 Burning, 2 Stone, 3 Ice …)
  where the first table, written without it, had five of seven wrong. Never name values from
  memory or from a sibling game's order.
- **A sibling game's decomp gives candidate fields, not bit meanings.** Its struct layout can put
  you on the right byte, but the game may number the bits differently: Castlevania: Legacy of
  Darkness keeps the player status where Castlevania 64's decomp does, yet poison is 0x08 and
  vampirism 0x04, where Castlevania 64 has 0x10 and 0x08. Settle each bit on the HUD (poke and
  hold it in a TAS replay, `drive tas --poke-file`), and test the bits the HUD ignores too
  (mabelguide-n64, 2026-12-08).
- **A HUD clock's last digits may come from another field.** Wave Race 64's live HUD draws
  minutes, seconds and tenths from the rider's clock (`unk19C`, a tick behind) and the hundredths
  and thousandths from a tick counter (`unk16C`), so a running race always showed "…005"; only a
  finished time shows the clock's own thousandths. Find a timer by its step across snapshots
  (`drive find`; +2000 ms every 120 frames there), not by the digits on screen, then read the HUD's
  format routine for which field feeds which digit (mabelguide-n64, 2026-12-08).
- **Try RetroArch before calling a game's scenes unreadable.** Pokémon Stadium's battles, which
  BizHawk 2.9.1 froze at their first frame (5014S and the title demo), play through under `drive tas
  --retroarch` and `drive attract --retroarch` with mupen64plus-next. RetroArch's replay can leave
  the movie's route at a menu (5014S went to Battle Now, not the castle), and an attract demo can
  differ between emulators (Magnemite against Caterpie in BizHawk, Pidgey against Zubat in
  RetroArch): read the mode global on the first snapshots before trusting which mode you're in.
- **An animated HP box trails memory.** Stadium's box drained about 3 HP (some 6 frames) behind the
  party struct: compare on frames where the box has stopped, and write "one hit drains X through a,
  b, c", not "hits take X to a, b, c". When a demo shows no HP at all, a move's fixed cost
  (Substitute takes a quarter of max HP) confirms some reads; say which drops nothing confirms.
- **A snapshot test claims only what its frames show.** When a guard's reason comes from the decomp
  (stale pointers between battles), say so in the comment, and assert the frames that do show it
  (the gate's `[null, null]` at the next battle's set-up frame).
- **A blind recipe replays exactly; extend it from a known frame.** `--resume <frame> --every 15` on the same steps file gives dense frames of one moment in
  minutes (keep the movie length, or `--resume` refuses). Scout headless with a shot after each press, then record one run. Allow a press to close each
  message box, and time the way out of a pause menu that later presses would walk into (Mario Party, 2026-12-08; Final Fantasy Tactics, 2026-12-24).
- **Poke the way there, never the record under test** (Chrono Cross, Xenogears, 2026-12-24):
  - reach a far room by changing where the loaded room's door leads;
  - stand the player beside the thing (position, facing, walkmesh triangle and layer), again after
    each room load, and let the game open it;
  - a title menu's own entry can be the short way to a screen: Final Fantasy Tactics' World Map came
    from the Tutorial and one poke.
- **Find where the game puts something with no pointer to it.** When the screen shows a moment at a
  place (Toad showing where the star stands), count the x, z float pairs in RAM within about 100
  units of each candidate place, frame by frame: the real place's count jumps while the others stay
  flat. This settled Mario Party's star space where a 320×240 screenshot couldn't.
- **A word that matches the screen on every save can still be another field: write to it.** When
  values climb together through one playthrough (levels, counts), one field tracks another by
  chance. Set the candidate to a value no save holds (through the probe, in the headless profile's
  memory, never the save file) and read the screen: if it doesn't change, it isn't the value.
  Sonic Unleashed's save word 0x85BC matched the World Map's Sun "lv" on five saves and shipped as
  it; set to 12, the screen still read "lv7", and the game's own debug table named it the
  Werehog's Strength (2026-12-20).
- **No source names the chain to the player: find it back from the node, keep what survives
  another session, then poke it.** Sonic Unleashed (mabelguide-xbox360, 2026-12-20): four
  whole-memory dumps of a walk gave the moving float triples; the one that began at the stage's
  own start (its level file's spawn) and sat in the engine's transform node (rotation, position,
  then a matrix repeating the position) was the player. A reverse pointer search (the holders of
  each address within 0x300 bytes, level by level, to a static) gave about 1,000 chains; only one
  still reached a node of that vtable in a second session by day. Writing the position moved the
  character on screen, and the game kept it. Record the runs, not the positions they read
  (`data-licensing.md`): the README says "the stage's start", never its numbers.
- **A stick that does nothing headless may be snapping back: map the picker before you aim.**
  Sonic Unleashed's World Map globe ignored short pushes (the pick snaps back to its country)
  and spun past every country on a 4 s hold, so for a day only two countries were reached. One
  run of 1 s holds, a shot after each, showed a hold steps to the neighbour that way when one is
  near; another, that two short holds sent back to back (Left 0.5 s, Down 0.5 s, no wait) steer
  a diagonal before the snap. Three runs mapped it, and three countries were entered the same
  hour. Try the shoulder buttons too, and read each screenshot's offset to the target in pixels
  to size the next hold (mabelguide-xbox360 runs su7-globe*, 2026-12-21).
- **A place can keep its own time.** The same globe's countries were day or night each (a badge
  beside the flag), so a run that expected day in one country met the night town; read the
  badge in the last run's shots, and turn that one country (Pass Time on its panel) before
  entering, when the record under test belongs to the other form.
- **A count no word holds may be a sum of bits spread over records.** Sonic Unleashed's World
  Map medal counts matched no u32, u16 or u8 in four save files, and a search for a run of bits
  missed them: they are the bits set in two words of each of 512 stage records (0x40 bytes, one
  per stage the save has been to, in no fixed order), summed. Find a repeating record by a word
  every one holds at one offset (0xFFFFFFFF there), count each word's bits per save, compare
  with the screen on every save; a panel that counts per country ties the record ids to
  countries (mabelguide-xbox360, 2026-12-21).
- **No save has the moment before a change? Poke the stage, never the value under test.** None
  of five shared saves had a town open but unvisited; writing the town's visit flag to 0 and
  entering the town showed the game write it back, but a poke of the address under test is
  exploration only (`memory-offsets.md`, the last-resort poke rule), so the flag stayed
  untested in play. What counts: write the player's position onto a medal the save's record
  lacks (the stage, not the record), and the game's own pickup moved the HUD's count and the
  record's bit within a second (mabelguide-xbox360 runs su5-visit and su5-medal, 2026-12-21).
  Hold the written position about 4 s for the pickup to take (2026-12-23).
  Pick the save and the form by the records first: a town whose record is full in every save
  (every medal there collected) can't show a change, so check the bits before planning its run
  (three of eight towns, 2026-12-21).
- **No decomp? Read the game's own code for signedness and names.** Dump the executable's image
  from the emulator's memory (scratchpad only, never committed), find the accessors that load the
  field, and disassemble one word at a time (`llvm-mc --disassemble`, which skips words it can't
  decode, so a batch misaligns): `cmpw` and a `"%d"` print mean signed, `cmplw` unsigned. A
  debug-parameter table (a name string beside each field's offset) names fields no header does.
- **Check positions against the game's own current-space index.** A player stands on its space (0)
  or at a fixed offset from it (85 in Mario Party): a table of distances per frame finds stale reads.
- **Game text in verification notes too.** Opponents' nicknames, trainer-class labels and on-screen
  status words are the game's text: write them in our own words in tests and READMEs ("the cup's
  first trainer", "asleep, paralysed"); the species they stand for are names and fine.
- **`screen.png` and `bizhawk.png` can be different frames.** `screen.png` is decoded from the
  framebuffer in RDRAM and can be a frame older than BizHawk's own screenshot (0'00"994 against
  0'01"005). Read on-screen values from `bizhawk.png`, what the player saw, and say which image a
  value came from.
- **RetroArch replays take their settings from the movie.** `drive tas --retroarch` and `drive
  attract --retroarch` read player 1's pak from the `.bk2`'s `SyncSettings.json` and refuse
  `--options` that disagree, so two commands replaying one movie share a snapshot folder. A new
  setting follows the same rule: from the movie where it records one, never only from a flag.
- **RetroArch** can load a state at start (`-e <slot>`), answers network commands and takes the
  network RetroPad. Its mupen64plus-next core crashed on one dev machine with one build and ran
  for an hour with another (`stable-cores`): check that it boots a game first. Under it,
  `drive frame` comes back black (the renderer doesn't write the frame to RDRAM) and so do its own
  screenshots under WSL: take frames from Gopher64, or check values with `peek` instead.
  Navigating blind, poll the game's menu id (`gCurrentMenuId`) after each press so you know
  which screen you're on. Its `RESET` network command did nothing on 1.22.2: to start over, quit
  RetroArch and launch it again.
- **No TAS for your build? Drive RetroArch and check against the game's own numbers.** With the network RetroPad and `drive ra READ_CORE_MEMORY` Super Mario 64 US
  was checked in minutes: title, file select, in level, the spawn against the level script's `MARIO_POS`. For save bits nobody can earn blind, write known
  bits into the save buffer at file select, enter the file, and compare your count with the one the game shows (`numStars`). Two traps: mupen64plus-next answers and
  takes host order (little-endian words), so swap aligned words (`n64/core-memory.ts` does for reads); and in JavaScript `0x8033bac6 & ~3` is negative, so
  align with `(a & ~3) >>> 0`. A second Start on file select already enters file A: check the "in a level" pointer is still null before writing.
- **PC games:** a save file at that moment, loaded by hand. Then the tool only reads; leave
  `retroarch` out of the spec.

- **A shared save is proof before any run.** The game's own save routine says which memory goes where, so the real decoder can read the save on the laptop. Try the
  card as it is first; a changed one keeps its block and file name, or the game hangs while checking it. A save names its disc. A card with many
  saves opens the load list elsewhere: take the others out of its index only (Final Fantasy IX, 2026-12-31).
- **Rehearse a recipe on the emulator's core alone, here, before asking for the PC.** A small host that loads the core with no window or sound plays it up to 36
  times faster than real time. It finds the menus' timing, its state is a second witness for every byte, and the pack's own reader runs over its memory;
  make the run's starting save there too. Rehearse a walk with its presses two frames off either
  way, and let walls stop it, never a tap that must end in a gap: one that passed five times here missed on the PC. A way that works in one rehearsal of
  several is dropped (EarthBound, Spyro the Dragon, Super Mario RPG, Secret of Mana, 2026-12-31).
- **Look in the saved memory images before asking for a run on the PC.** They answered what a run had been planned for (Metroid Prime 2), and a
  live mark is proved by laying it over the picture kept beside one (EarthBound). Ask only for what they can't show (2027-01-01).
- **What a blind recipe trips on:** the first answer of a choice box is often the refusal, so read the choice in the script; a stranger's save brings its own
  button settings, so take a picture after the first press in a menu and let the recipe try the other button; a scene wants a press at every
  text box; and a turn depends on the walls, so go the way he already looks. Wait for `in_stage` (`wait until`), not for seconds. The recipe's clock starts with
  its own program, so match pictures to reads by what changes in both (Suikoden, Final Fantasy VIII and IX, Spyro the Dragon, 2026-12-31).
- **A press that calls helpers back undoes the work they are at.** In Pikmin 2 a whistle to gather the group also took the carriers
  off their treasure: send the presses that gather before the work starts, then only wait (2027-01-01).
- **Before the PC's turn, start the kit's own program there once with a harmless command,** remove an old "my turn is over" file, and have every wait give up on a frozen picture: four starts were refused
  in 28 seconds by a bundle nobody had loaded. In the run, stand in every screen a player can open: only that shows a menu no source names
  (EarthBound, Pikmin, Breath of Fire IV, 2026-12-31).
- **Getting somewhere blind:** hold one direction into a corner and slide along the walls; walk by the game's own way points where it has them, or by a grid of the
  ground's heights from the disc; walk on with one list of presses while a second keeps attacking. A long climb drifts, so start from a save beyond it: in a finished
  one every way is open (Breath of Fire IV, Pikmin 2, Spyro the Dragon, Spyro 2, 2026-12-31).
- **A run counts as play only when Mabel's phase says so, or its picture was looked at:** "played 200 s, pictures change" was a menu, a game over and a save question. Watch for a
  freeze by whether any of the game's memory changes, for a counter stands still in menus (Pikmin 2, 2026-12-31).
- **To show Next moving on, ask first what Next names on that save:** run the reader over it. Then print which bits changed between the two memories before writing what ticked: one
  of two "ticks" was only remembered from a picture (Pikmin, Breath of Fire IV, 2026-12-31).
- **A save edited in place starts a run anywhere:** its room, spot and story number changed and its sums made again put each moment under a minute from
  a cold start (Metal Gear Solid, Paper Mario, Resident Evil 4, Super Metroid, by 2026-12-31). Make one for each question. Trust it for where things are read, not
  for what it holds: a story number set back leaves a late game's other marks behind. Read how the game itself gets into a state before
  believing a made-up one: a "fault" found on one was no fault, and right code was changed for it (Resident Evil 4).
- **Before the machine is given back, tick off a list of every group the run must show,** written before it with the game's page that shows each: Suikoden's
  bag had none, and waits for a second run. Keep the memory pictures of the whole run
  (every 3 s, packed): faults were found and proved fixed on them later, without the PC.

## 3. Write `verify.json`

An emulator, the route to the moment (`steps`), and what the moment must read. This one passed on
Mario Kart 64 on 2026-11-30: from boot to the start of a Grand Prix, untouched by a person. Each
menu choice (1 player, Grand Prix, 50cc, Mushroom Cup) is pinned by the game's own menu variables
(`gMainMenuSelection`, `gPlayerCount`, `gGameModeMenuColumn`, `gCupSelection` from the decomp's
map), because the game saves the last choices.

```json
{
  "game": "mario-kart-64",
  "mabel": "/path/to/mabelguide/dist/mabel.mjs",
  "emulator": { "command": ["/path/to/gopher64", "/path/to/Mario Kart 64 (U).z64"] },
  "steps": [
    { "waitFor": { "peek": "0x800dc50c:4", "equals": 4 }, "timeoutMs": 60000, "everyMs": 2000 },
    { "press": "Return", "holdMs": 120, "until": { "peek": "0x800dc50c:4", "equals": 0 } },
    { "press": "Return", "holdMs": 120, "until": { "peek": "0x8018eded:1", "equals": 3 } },
    { "press": "Left", "holdMs": 120, "until": { "peek": "0x8018edf3:1", "equals": 1 } },
    { "press": "Shift_L", "holdMs": 120, "until": { "peek": "0x8018eded:1", "equals": 4 } },
    { "press": "Up", "holdMs": 120, "until": { "peek": "0x800e86ac:1", "equals": 0 } },
    { "press": "Shift_L", "holdMs": 120, "until": { "peek": "0x8018eded:1", "equals": 5 } },
    { "press": "Up", "holdMs": 120, "until": { "peek": "0x800e86b0:1", "equals": 0 } },
    { "press": "Shift_L", "holdMs": 120, "until": { "peek": "0x8018eded:1", "equals": 6 } },
    { "press": "Return", "holdMs": 120, "until": { "peek": "0x8018edec:1", "equals": 1 } },
    { "press": "Left", "holdMs": 120, "until": { "peek": "0x8018ee09:1", "equals": 0 } },
    { "press": "Return", "holdMs": 120, "until": { "peek": "0x800dc50c:4", "equals": 4 } },
    { "press": "Shift_L", "holdMs": 8000 },
    { "frame": "mk64-gp-start.png" }
  ],
  "settleMs": 0,
  "expect": {
    "phase": "in_stage",
    "locationId": "luigi-raceway",
    "variant": "grand_prix",
    "difficulty": "50cc",
    "counters": { "lap": 1, "place": { "min": 1, "max": 8 }, "raceTime": { "min": 0.1, "max": 5 } }
  }
}
```

- **Steps:**
  - `press` sends a key to the emulator's window (focused first). With `until`, it repeats every
    `everyMs` until the peeked value matches, up to `maxTries`. Given several keys
    (`["Return", "Shift_L"]`), they take turns: menus differ in which button they take. Star
    Fox 64's map needs Start to pick the planet and A through the briefing.
  - `waitFor` waits on a check.
  - `waitMs` pauses, for screens nothing in memory marks.
  - `frame` saves the screen the game drew.
  - A check is a peeked value (`{ "peek": "0x…:4", "equals": 4 }`) or the plugin's own state
    (`{ "state": { "phase": "in_stage", "locationId": "lost_woods_intro" } }`), for moments
    whose address moves.
  - `"times": 3` needs that many matching reads in a row. Transitions can pass through a state
    for an instant: MM's opening reads as gameplay between its shots.
  - `press` with `until` presses again before every read, so `"times": 2` there means two
    presses. On a toggle (a pause menu, GoldenEye's watch) the second press undoes the first:
    use `"times": 1`, or press once and `waitFor` the state, with a `waitMs` while it animates.

  The first step that can't do what it says stops the run and names itself.
- **Pin every menu choice.** A route that presses Start until "racing" goes wherever the saved
  cursors point; after one run in 2-player Versus, the next run raced there too. Wait for each menu
  screen by its variable, then press a direction until the cursor variable reads your choice.
- **Boot isn't the moment.** A state variable can already hold your target value during the boot
  logo (MK64's game state reads 4, "racing", before the title), and keys are ignored there. Wait
  for a value only the moment has, or for the attract demo after the logo.
- **Guard against games that drive themselves.** Attract demos cycle through the same states
  your route waits on: a route whose keys never arrived once "passed" every step on the demo. Make
  `expect` specific enough that the demo can't match it (this course, this mode, this class).
- Without `steps`, a `retroarch` block (binary, core, ROM, `stateSlot`) loads a save state
  instead. That's the fallback when no route from boot is practical.
- Paths are relative to the file. Keep one file per moment (`verify/<moment>.json`), next to the
  tests. They hold no game data; the ROM, any state, and the frames stay on your machine
  (git-ignore `verify/*.png`).
- With RetroArch, `memory` reads each address through RetroArch (`READ_CORE_RAM`, RetroAchievements'
  addressing; the tool converts a guest address for you) and requires it to equal the plugin's
  counter. That second opinion catches a wrong offset that still looks plausible. Use it for at
  least one value per struct the plugin reads (save, live game state).
- Mabel reads memory only from games launched through it, so the emulator starts through
  the launch wrapper of the spec's `mabel` (`node <mabel> run -- <emulator>`). A spec
  without `mabel` needs its own `"launchPrefix"`; an emulator started bare is never read
  (the daemon shows "Launch <game> through Mabel to read it").

## 4. Run it

**Keep the emulator's window in front.** Keys go to whichever window has the keyboard. `press`
refuses to type into another window: it waits up to 30 s for you (or the person at the machine)
to click the emulator, and stops the run if focus moves while a key is held. Under WSLg a Windows
app in front leaves X with no focused window, so click the emulator once when it opens. Tell
anyone at the machine before a run, and to leave the keyboard alone until it ends.

1. Build the plugin: `yarn run check`.
2. Start a local Mabel daemon with your build:
   `MABEL_PLUGINS_DIR=$PWD/dist node <mabel>/dist/mabel.mjs`. Each plugin in it must be
   a real folder: a symlinked one is skipped (2026-12-23).
   Beside a daemon that's already running, give yours its own `MABEL_PORT`, its own `HOME`
   (it keeps its config and pins in `.config/mabel/`), and a short `MABEL_SOCK`: a UNIX
   socket path over 107 bytes fails with `EINVAL`, and a scratch folder's often is. Then set the
   spec's `"daemon": { "url": "ws://localhost:<port>/ws" }`; `verify` reads 4310 otherwise.
3. `yarn dlx -p @mabelguide/sdk mabel-plugin verify verify/<moment>.json`

It starts the emulator (`emulator.command`, with `${NAME}` taken from the environment, so specs
hold no local paths), runs the `steps` through `mabel drive`, waits `settleMs`, then reads the
daemon's next state for the game. It compares that state with `expect` (and, with RetroArch, the
emulator's own reads with `memory`), saves the frames the steps asked for, and screenshots the
Mabel page if Playwright is installed. Then it stops the emulator. It exits 0 only when
everything matched. Run it twice: a route that passes once can depend on what the last run saved.

## 5. Look at the screenshots, and every tab

The JSON checks what you predicted. The screenshots catch what you didn't: a pin in the wrong
room, a counter shown under the wrong label, a menu reported as gameplay. Open both and compare
them with the game's screen. Write down anything odd as a finding, even if the JSON passed. Look
at every screenshot before claiming what a run showed (2026-12-23).

A probe of your own on the app must answer the first-visit spoiler question (seed it as the core's
`tools/demo-spoilers.mjs` does), or its taps land on the pop-up and the page looks stuck; take a
screenshot before believing a "stuck" page. Save the script that takes a set of pictures, and the
maps it draws, beside the pictures under `~/.local/share/mabel-dev/`, with its command on its
first line: Doom's sat in one session's scratchpad, and finding it took longer than reusing it
(2026-12-27). Look at a change to the Map on a second real game, on a phone: Doom's number squares
looked right, and only Perfect Dark's phone picture showed a way out reading as a bare "5"
(2026-12-27). The core's `yarn ui:demo --remote` still queues behind a demo running on the laptop, so
start it early and don't take the wait for a hang (8 and 15 minutes, 2026-12-27). When a browser check fails on a loaded machine, time
the same step on the old release and the new before blaming either (2026-12-23).

To measure what a background job costs a game when no frame counter attaches (RPCS3, Xenia
headless), compare the waiting time in `/proc/<pid>/task/<tid>/schedstat` of the game's busiest
threads with the job on and off. It isn't the frame rate: say so (Demon's Souls, 2026-12-24).

At the moment, `verify` also screenshots the web app's tabs when the spec has `ui`: the page's
URL (`"ui": "http://localhost:4310/"` opens Map, Inventory, Missions and Ref in turn; `localhost`
is the PC's own page, which needs no pairing) or `{ "url": …, "tabs": ["Inventory"] }`. Look at
each: the counters, the item lit in a grid, the mission list, the map's arrow against the game's
minimap. To see extracted maps, run the daemon with `MABEL_LOCAL_ASSETS_DIR`; a registry entry
not deployed yet comes with the plugin build (`MABEL_PLUGINS_DIR` pointing at your `dist/`).
"Couldn't load this game's map data from the registry" means the plugin carries no
`registry/games/<id>/manifest.json` for the game.

**Audit it as a player, before the release and after a big change.** It takes under an hour, and on
2026-12-25 it found faults in three games that every check had passed.
1. Three saves: new, middle, finished. Stream each to a daemon of your own at the default spoiler level.
2. Open every tab on a phone (390 by 844) and an iPad. Tap a pin, a list's count, "Show on map", Next.
3. Ask of each: is it true, does it tell what's ahead, can I read it, does it say what to do now? A
   finished save shows what never ticks and what Next still asks for.
4. Number at most 5 faults, worst first, a cropped picture each: only what stops a player or sends them
   wrong. Fix those and stop; no taste, no polish, no "could be misread".
   One app run per save, all in one job that takes the laptop's slot once (2026-12-31): places seen in a late save were named in the early save's next picture, and the judge
   ranked that as a fault (mabelguide-ps1, 2026-12-29).
   A run on the gaming PC is one script there that starts, looks and always stops the game, with a time cap: ssh
   drops, and one left up held another agent's run for 16 minutes (2026-12-29). A stop ends three things, each by
   its PID: the game, the recipe and the cap's timer; a batch of runs ends by its own, and a new one refuses while that lives, or
   when a name in its plan is already a run's: one was skipped, half the plan with it. A check with nothing to read says so, never "no" (2026-12-31).
   Speedrun saves hold items out of order: take those out first. Each device's Map picture comes before any "Show on
   map", for the floor is shared (Twilight Princess, 2026-12-30). At "Only what I've found" ways out are hidden,
   not missing: take pictures at "Where to go next" too (Final Fantasy IX, 2026-12-30).
5. Have a fresh agent read the fixes: that day every such read found a real fault in one.

What made its pictures wrong on 2026-12-26:
- **Between saves, restart your daemon with no saved state,** not only the browser: it tells a new page
  which places were entered, so an exit was named by the save before.
- **Tap the boss itself, at the start of its fight and in the middle.** Its pin's card and its own
  differ, and a tap on the boss opened the pin's.
- **A before and after sheet is cut from the build being released,** never from an earlier set. Have the
  script refuse an identical pair and an after from another build: five of eight pairs were stale.
- **Check something that moves** before calling a picture current: the same memory can sit under an old one.
- **The sheet itself says what was changed in a save,** and each caption how far apart the game's picture and the app's are: a changed save was judged as a plain
  one (Pikmin, 2026-12-31).

**Before filing a fault in a shared tool or test,** read the newest template and `main`'s history: it
may be fixed there and only need a sync.

For values the route doesn't show, drive to them: Luigi Raceway's first row of item boxes is on
the start straight, so holding A long enough fetches an item to check the held-item read.

**Have a page open before the game is started, and keep it open.** What a player meets in the first seconds shows nowhere else: a raw memory error
while the emulator starts (Final Fantasy VII), another place's name for six seconds after a save loads (Chrono Trigger). A game whose "Read …?"
question has never been answered is looked at from that question on, for it is the first thing a player sees (2026-12-30).
- **A mark in `support.json` is written with its proof in the same change:** a test that fails without the feature, or who looked, when and at
  what. Never a look nobody made. Try a gesture before marking it: a turned map had lost its top (Super Metroid, 2026-12-31).
  "One was seen" names the one, and a test over the memory dumps checks that it has the flag the mark counts: a boss "seen right" was an
  ordinary enemy in the pack's own list, and the mark stood at half (Super Mario Sunshine, 2027-01-01).
- **Look at Chat on a real save before adding questions:** at most four show, the app's own about a goal or a pin first and "Next step here" last
  (`buildContextualChatPrompts` in the core's `packages/web/src/ai/chat-chips.ts`, as read on 2027-01-01; look there again).
  Three that always hold are enough, with one that waits for its moment put before them.
- **Dots against a picture, with no camera read:** note how far across each enemy stands, and let a test look for one camera behind the player that
  explains them all. It proves direction, not distance or height, so its name says so (Super Mario Sunshine, 2027-01-01).
- **Moving the player by program carries the walked rooms of the old area along,** so the Map shows rooms nobody entered. Say so on the picture.

## 6. Record the result

- In the README, list each verified build id with the date, the moments, and the emulator.
- Keep the README's `### Feature checks` table (Feature | Checked by | Evidence | Test) in step,
  one row per feature the pack shows. Checked by is one of: `PC` (a live run on the gaming PC),
  `TAS` (a replay's snapshots against its screen), `TAS (poked)` (a value we wrote in a replay,
  and the screen showed it), `attract` (attract demos, or a shared save through a blind boot
  recipe), `not checked` (unit tests or a ROM census only: say which in Evidence). Under it, a
  "What a PC run would settle" list: each unchecked feature, how to make it show, and what to
  compare. The maintainer asked for these, 2026-12-08: all verification is manual, so the table
  is where a reader sees what was really checked.
- **A hand test of a save flag reads the state after the game's event sets it.** Find in the
  decomp *when* the flag is set (on the pickup, when a message closes, when the scene ends), and
  give the tester the exact moment to report: "close the message, wait two seconds, then say
  done". Watch it with a watcher that logs each change with its time (a read-only poll of the
  daemon's live state, writing `time flag old -> new`), not single reads, so the log shows when
  the bit moved against when the tester acted. Why: a Wind Waker
  salvage looked unrecorded, read while the item-get message was still up (2026-12-16).
- A failure is a finding about the offsets, never about the expectation. Don't loosen
  `expect` to make it pass. Find which read is wrong; the `memory` checks usually say which.
- An emulator that disagrees with the plugin on a value the screen confirms means the
  translation is wrong, not the plugin. Check the size and the byte order: RetroAchievements'
  N64 addresses are little-endian words, so a byte moves by `^3` and a 16-bit value by `^2`.
- **Before "not in this game", open each page of the game's own menus** in a run's pictures: "nothing is carried" stood against an Items screen, and gave a
  game 11 points it hadn't earned (Pikmin 2, 2026-12-31).
- **Before a remote check, a minute here on the new files by name:** typecheck, `yarn eslint plugin/<game> --max-warnings 0`, `yarn vitest run plugin/<game>
  plugin/*.test.ts` and `yarn support`. Read "Tests N passed", and a new test's time: one passed at 26 s of its 30 (2026-12-31).

## When the tool can't run

- **RetroArch doesn't answer** (`didn't answer "READ_CORE_RAM …"`): network commands are off, or
  the port is taken. Check the appended config.
- **Stopping an emulator you started:** keep its PID (`… & echo $! > ra.pid`, then `kill $(cat
  ra.pid)`). `pkill -f <pattern>` also matches the shell running that command line, so it kills
  your own command and leaves the emulator running (twice on 2026-12-01).
- **No state from the daemon:** is the daemon running with your plugin (its log lists the
  plugins it loaded), and does `validate` pass? Does the ROM's build id match one in
  `supportedBuildIds`? The daemon reports an unsupported build to the page.
- **A game stops within seconds, or draws black while its frames count up:** the emulator runs, the drawing doesn't. Turn its log on at
  the first stop, read its own settings for that game (Dolphin's `Sys/GameSettings/<id>.ini`), and change one setting a
  run. A start can also stand still by chance (Dolphin: a third of them or more): the script watches the frame count from the first
  second and starts again, and one good run proves no setting. If one core is the cure, start it on that core (`taskset`): moved there later, it froze (Metroid Prime 2, 2026-12-30).
  Whether our reading does it is settled by the same run with nothing of ours attached, in the first round it freezes: Pikmin froze 4 times of 4
  without Mabel. Start when the machine is quiet, and write its load in the log (2026-12-31).
- **A picture of play isn't a loaded game:** a title's film can show the whole display. Ask the memory which place is loaded
  (Metroid Prime 2, 2026-12-30). And a pause that toggles gets out of step: check that the frame count stands still.
- **The game never starts** (the emulator idles at about 0% CPU): the display or GPU stack is
  broken (seen in WSL). Restart it; that's not the plugin.
- **"the game's RAM is in 2 places"**: two copies of the game's code both looked like live RAM.
  The emulator's cartridge copy is rejected (the core checks for the ROM header in front of the
  code first). Under RetroArch, Yoshi's Story also shows two full RAM copies, one in the heap and
  one in a large mapping, both with a valid RAM size (2026-12-01, not yet resolved; MK64, F-Zero X,
  Dr. Mario and GoldenEye don't). Verify such a game in Gopher64, and report the two addresses.
