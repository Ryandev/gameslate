# Actors, enemies and tokens

Read before you read the game's actor list, or put enemies or people on a map or in the Ref.

- **Enemy and actor facts (sdk 0.7.0):** a notes file the catalogue names as
  `actorNotes: { file }` is what the game's own data says of each kind of enemy or actor:
  `{ actors: { <key>: { hp?, stats?, weakTo?, resists?, immuneTo?, absorbs?, drops? } } }`
  (`ActorNotesFileSchema`; a drop is `{ item, chance?, hadWhen? }`, the chance a share of one,
  `hadWhen` the game's own record that the player has had it, ticked on the card, sdk 0.11.0:
  look for one beside the bestiary's own, as SotN's Librarian hides a rare drop's name until its
  bit at `g_CastleFlags[0x1B0 + id/8]` is set; no record, no `hadWhen`). The key is
  `actorLabelToSlug(label)` of the label its live dot or pin carries, the same key as its
  `actors/<key>` picture: import it from the sdk, never spell your own. The core draws the facts
  on the pin's card and sends none to the chat; read them from the player's files at extraction,
  never commit them (`data-licensing.md`). A game's enemy table often gives one name to several
  rows (a boss's parts, a recoloured kind with other numbers): key by name, keep only the facts
  every row of the name agrees on, and never pick a row. Leave out a drop the game names nowhere
  (a heart, gold) and a `chance` the game works out at each kill from the player's luck: an
  invented one is worse than none (mabelguide-ps1 `enemies.ts`, SOTN-16).
- **Search the cartridge for every write to the byte that says what a thing is**, and name what each write makes of it, before
  the first list of kinds is written. Why: A Link to the Past's first list had four wrong names, found one review at a time.
  A fight's own copy of that byte too: a number is a double nobody uses only once no fight, no call for help and no trick of an
  enemy's leads to it. Why: most of EarthBound's bosses go over to a second number for more tricks, and left the Map mid-fight (2027-01-01).
- **Say what an enemy's trick does from the routine it runs**, never from its neighbours in the list, and test that all which run one
  routine are told alike. Why: a blow at everybody read "Auto Fight will do" (EarthBound, 2027-01-01).
- **A built picture shows on a card only if the actor's note names it** (`picture`): the map finds the
  token by itself, the card doesn't. The note's key must be `actorLabelToSlug(<the pin's label>)`, underscores
  and all: keyed with hyphens, 9 of Super Metroid's 11 boss pins found no note, and only the one-word names worked.
  So test every boss pin the build makes: its label's slug is in the notes, and that note's `picture` was built.
  Count pictures that way, never by files: all 15 Zelda bosses had one and no card showed it (2026-12-26, 2026-12-31).
- **An actor's picture is its map token too:** the map draws a live dot or an actor pin as
  `actors/<actorLabelToSlug(label)>` when that `purpose: 'actor'` image is built, no contract
  needed. A bestiary that keys its pictures by entry (`enemy-list-001`) draws none on the map:
  file the first entry of each name under the name's key, and let a later entry of the name keep
  its own id (mabelguide-ps1 `sotnEnemyPictureIds`, SOTN-38). Test that each picture's id is its page's
  key, and look at one drawn Map before counting: Metroid Prime's were filed under `creature-<key>`, so
  every mark was a skull while every count passed (2027-01-01). A token is 28 px, so a tall, thin
  bestiary page reads small: show the maintainer a before and after first.
- **Actor tokens from a game's own models** (OoT's `zelda/tools/token.ts` in
  mabelguide-shipofharkinian, The Wind Waker's `wind-waker/tools/token.ts` in mabelguide-gamecube):
  an image asset with `purpose: 'actor'` and the id the app makes from the pin's label
  (import `actorLabelToSlug` from `@mabelguide/sdk`; never copy the app's code into a plugin: it is
  GPL). Draw the bind pose, framed to the model's bounds, lit as
  the game lights an actor, and read the light from the game's code, not by eye:
  - TWW's actor palette is Pale's first six bytes (`mActor_C0`, `mActor_K0`), not a background
    model's. Its toon materials look up a ramp texture by the lit colour (GX_TG_SRTG from
    GX_TG_COLOR0): that stage's map is no surface's texture, so never pick it as the main one
    (the whole model came out white), and a token reads the ramp's lit end. TEV colour 3's alpha
    names the point light's stage (`setLightTevColorType_sub`): cut it and those after when no
    point light reaches the actor (left in, K1 washed every enemy yellow).
  - Map only what the decomp's actor code loads: many TWW actor files are unmatched stubs (every
    Korok, most of Windfall), so their model can't be read off the code. Leave out an actor drawn
    in parts (a separate head, arms, mask or armour; a boss whose head and hands are one kind), a
    label for several looks, and a model whose colour an animation sets (white or magenta alone).
    Look at a contact sheet of every candidate on the PC before choosing.
  - A disc's archive names keep their own case (`res/Object/Bk.arc` for the code's "Bk", `AM.arc`):
    match them case-insensitively.
  - A checklist entry's picture (sdk 0.5.14's `icon`) can be the same renderer with `purpose:
    'icon'` and the entry's id (The Wind Waker's gallery figurines, `figurine-<n>`). When code
    loads a model by resource id (`dComIfG_getObjectIDRes`), read the name from the decomp's
    generated resource headers (`assets/<build>/res/Object/<arc>.h`, the `dRes_ID_` enum): the
    ids aren't in file order. Read every picture in a contact sheet at full size and at 32 px. The
    tokens' shoulders-up framing crops a figure whose prop stands over its head (a staff, a pot)
    to the prop alone: frame those whole, by name, pinned in a test (`TWW_FIGURINES_FRAMED_WHOLE`).
    Trimming the bounds by drawn area didn't help: a staff's head and a puppet's strings cover
    real area. Leave out by name what reads neither way (a puppet under its strings).
  - A Ref entry for a person (a manual's Characters) takes the same renderer through `icon`, one
    asset per person, offered only where the archive has the person's object (as a map only where
    it has the scene). Take the object from the decomp's actor for that person, then draw every
    candidate and look: the first guesses go wrong. An object can list another model's skeleton
    first (2 Ship's `object_osn` draws the Deku Mask before the Happy Mask Salesman), name no
    texture "Eye" (Gorman's eyes took the first texture), or put the head's shading in segment 9,
    which a renderer drawing it as a mouth paints black (Ingo); name the skeleton, animation and
    segment textures from the actor's `Draw` (`gSPSegment(0x08, …)`), and let a named file the
    archive lacks fail the asset. Pick the form the text allows: Pamela's father as a Gibdo would
    tell what his entry keeps back. Leave out lights with no model (Navi, Tatl), people drawn as
    part of a scene, and anyone whose only model tells a twist (Kafei as the child his curse made
    him). An object with no animation of its own is posed by another object's (next bullet), as
    its bind pose reads as garbled. Test who has
    no picture by hand-written ids, so an emptied table fails, and build every portrait from the
    real archives through the extractor in a gated test. Keep a pictured row's summary to one
    short line (80 characters): the picture is centred on its row, and a three-line summary
    leaves the title above it; and test that no summary repeats three words of its title in a
    row ("Ganondorf, the Gerudo king" over "The Gerudo king, a man …"). Run
    `plugin/live.test.ts` before committing a new asset kind: it builds every listed asset from
    the fixture archive in the sandbox, which a portrait that threw on a missing object failed
    (mabelguide-shipofharkinian 0.8.11, OOT-23, MM-21).
  - The same goes for every map token, not only the pictured people: an actor table ported from
    a guess ("object_gm" for Gorman) points at an object that holds no model, or at one shared
    with a prop or another actor whose skeleton is listed first (2 Ship's Deku Mask, the Goron
    Elder's drum, the monkey's rope, Odolwa's moths, the Gibdo before the ReDead), or at a
    neighbour's object (the Deku Princess's for a sleeping scrub). Take each actor's object from
    its overlay's ActorProfile and its skeleton and animation from its `SkelAnime_Init`, name the
    skeleton wherever the object holds several, draw a pictured person's token from the
    picture's own entry (one source), and look at a contact sheet of every token. Hold it with
    gated tests that every token draws pixels, that no object with several skeletons goes
    unnamed, and that a person's token draws the picture's pixels; the last two fail on a table
    that guesses (mabelguide-shipofharkinian#2, 2026-12-23). Compare each token's object with the
    actor's `ActorProfile`, and the profile's id with the live actor's; one actor can play several
    people, so name by its params.
    A colour the code sets (Zelda, 2026-12-23): read the material's colour combiner before using
    it, and the enum before indexing a colour table. The environment colour carries from limb to
    limb, so sweep for unnamed colours limb by limb, with a test that doesn't share the drawing
    code's blind spot.
    Four more ways a token goes wrong, which that sweep's skeleton test couldn't see (#3, #4):
    - *The animation lives in another object*, so the model stands in a folded bind pose: the
      Kokiri's and the Cucco Lady's are in `object_os_anime`, Medigoron's in `object_gm`, and
      actors built on Link's code (Dark Link, Kafei, Kamaro) use Link's, a second format (one
      row of root position and limb rotations a frame, in a file the animation names). Test that
      no skeleton is posed by nothing.
    - *An object with no skeleton draws every display list in it at once*: broken states, wing
      frames, a neighbour's landmine. Name the lists the actor's `Draw` calls, and test that an
      object holding several names them.
    - *The token is filed under a name no pin asks for*, so it is built and never shown (the
      Gerudo Thief's, after its label was corrected). Test that every token's file name is some
      label's `actorLabelToSlug`.
    - *The eyes are guessed by name order*, so "EyeClosed" comes before "EyeOpen", and an object
      two actors share gives both the first one's (the White Wolfos had the grey one's). Name the
      texture the actor's `Draw` puts in segment 8.
  - A 2D game with talking scenes has a better source than any sprite: the dialogue box's own
    portrait, one flat page per speaker. Find it from the scene code's portrait opcode (sotn-decomp's
    `CSOP_LOAD_PORTRAIT`, which uploads a 48 x 72 8-bit page, and `CSOP_SET_PORTRAIT`, which names
    the speaker's colour table from the stage's `cluts[]`); the decomp's asset config gives each
    page's offset in its stage file (`config/assets.us.yaml`, `rawgfx gfx_portrait_*`). Take the
    colours from the stage's own palette definition (the overlay header's `cluts`, a bulk copy
    into `g_Clut`), not the asset config's preview palette, which some pages lack and others share
    with a sprite (ST0's Richter page names the palette of Dracula's sprites). Fail on a colour
    index the definition never writes, and on one past 128 in a table that starts half way along
    a video-memory row: its upper half isn't the next run of `g_Clut`. Where the decomp names no
    speaker's table, draw each page in both and look: the wrong one flecks the face with stray
    colours; then pin a hash of each picture looked at in the disc test, so a later swap fails
    (mabelguide-ps1 SOTN-46, 2026-12-22). Name the icon on the person's Ref entry itself, so its
    `revealWhen` keeps the face back with the name.
  - A creature whose own model the code doesn't name (an unmatched actor file) or doesn't read
    alone may have a whole, posed model elsewhere in the game: The Wind Waker's Nintendo Gallery
    figurines are one file each. Draw its token from that, framed as the figurine's own picture,
    and say so in the README; a label for one kind takes one of its kind's (a Korok), a label for
    two people only a figurine of both. Keep every label drawn or in a left-out table with why,
    and test that the two cover the pack's labels (`TWW_TOKENS_NOT_DRAWN`). A REL's string table
    names the archives an unmatched actor loads (scan `RELS.arc` and `rels/*.rel` for the
    NUL-terminated name): evidence of the archive, not of which model in it.
  - A part of a map with neither model nor collision may be another stage, not an actor's work
    (Outset's hilltop is the Fairy Woods, `A_mori`): check the room's actors and its distant
    (LOD) model before writing that an actor draws it.
  - Time a batch of renders in the asset sandbox (`AssetSandbox` from `@mabelguide/sdk/host`, on
    the PC), not in vitest: QuickJS ran 134 figurines in 179 s against V8's 6 s. An asset gets 600 s
    (`ASSET_LIMITS.callMs`; read the constant, not a doc), so a batch that long is legal, but split
    a slow one (an asset a hall) so a Build shows progress and one failure costs little. For a
    look on the PC, bundle a scratch script with esbuild into one `.mjs` and run it with the
    deployed node (`~/.local/share/mabel/node/bin/node`), no `node_modules` copied; gate each
    batch inside its own ssh command (`pgrep -f "gamescope --backend headless|dolphin-emu" &&
    exit`), as a check only printed let an 11 s render run beside another agent's headless game
    (2026-12-16). A gated test's
    "lit" floor that suits creatures fails a subject dark in the game itself (Ganondorf's robes):
    name those few with a lower floor rather than lowering it for all.

## Pitfalls seen in real plugins: Actors, enemies and tokens

- **A token's face comes from the actor's own Draw, not from texture names.** Segment 9 is often
  the second eye, and a face left to a default has its eyes shut. Read Draw, OverrideLimbDraw and
  PostLimbDraw to the end: they hide limbs, swap them and add pieces, and a hidden limb still takes
  its place in the flex skeleton's matrix list. Have the archive test list every segment left
  unnamed and pin every face you guessed (mabelguide-shipofharkinian 0.8.15, 2026-12-23).
- **A decomp's object-type table is the best enemy filter.** Bomberman Hero's `gObjInfo` (a homing
  bomb target, hurts on touch, scores points) told enemies from blocks, switches, pickups and
  spawners where guessing from RAM bytes had failed (2026-12-08: 13 types became 26). Look for the
  table the collision and kill code index by object id. Commit only which byte means what, and
  test zero or non-zero against the ROM; never copy its values.
- **To confirm an object on a screenshot, mark its projected point on the image** (the screen
  doubled, a crop around the mark). Many creatures' object point is at their feet or base, so a
  mark under the body still counts.
- **Show only alive entries, and read their models only then.** Dormant entries sit invisible at
  their spawn points; dead and end-of-game entries have null models; one type is a statue in
  one state and an enemy in another (LoD's knights). Filter on the alive bit before following a
  pointer, and give an enemy test console a player too when the dots need the player's room.
- **A person's map token is a square of their portrait, matched by their pin's name.** The map
  draws a pin's token round (28 px, `object-fit: contain`), so a tall dialogue portrait shrinks
  to a sliver: cut a square at the face, look at it in a circle before pinning its hash, and give
  it its own icon id beside the portrait. A pin rule matches on `kind` and `label`, so every pin
  with that label gets the face: test that all of one person's pins agree, or one with a
  different picture or none hides behind the rule. An unseen pin draws no token, so the face
  spoils nothing before the name. (SotN SOTN-48, 2026-12-23.)
- **Reading a game's actor list.** A list that grows with `realloc` has no fixed size: cap the read
  at a pool every entry must take from (Banjo-Kazooie's 0xE0-entry marker pool, one per actor) and
  refuse a count above it. Read only the used slots, and test the size of every read by wrapping
  `memory.read` (a mutation that read the whole capacity passed every result-based test; a guard
  that only skips a big read outside play survives the same way). Check
  an id → name table against the ROM's placements (count the setup files' props by id) to catch a
  wrong id and find ids only code spawns. When the game removes an actor by moving its last one
  into the freed slot, a slot index isn't a stable id: key on something that stays put (the
  actor's pooled marker pointer). The pointer, header and slot reads aren't one instant: the game
  bumps the count before it writes the new slot and can `realloc` the array between your reads.
  Re-read the pointer and header after the slots and retry a few times; if it never settles, leave
  `enemies`/`npcs` out for that tick (unknown, not none) rather than throw away the whole poll.
  A header that matches before and after doesn't catch a slot the game hasn't written yet, so
  retry on an impossible value too (a bad count, a NaN position, an id past the enum). Throw only
  when it stays impossible across steady samples: that's not a tear. Read the game's remove
  routine as well as its add: Banjo-Kazooie's `__actor_free` copies the last actor into the freed
  slot before lowering the count and never clears the old one, so a just-counted slot can hold a
  stale copy of a live actor under an unchanged header. Treat two used slots that share a unique
  field (the marker pointer) as a torn sample. Log a give-up with `GameMemory.log`: plugin code
  can't import `debug`. A fixed array with no count (Conker's `movement_obj[26]`) is one read of
  its declared size: confirm the size from the linker (the next symbol's address), not from a
  loop's literal. When the spawn code writes the model last and the clear starts at `type`, a torn
  slot can't show a named actor in a stale place, so the name table is itself the guard. Throw
  only after impossible samples on several polls in a row: an emulator paused mid-routine shows
  the same half-written slot to every retry within one poll; a poll that skips the read (a menu)
  ends the run. A used slot isn't a live character: read the kill, split and remove paths and
  drop the dying states (Conker's `effect_killAndSplitActor` leaves a spinning-down victim plus
  a copy, two dots for one kill), attached parts, and a mount while it's ridden. Check the loops'
  bound against the array's size: Conker's last slot is an overflow scratch slot that never gets
  cleared. The daemon holds a list that's
  absent for a single poll, so a one-poll give-up doesn't blink the dots.
  In play with nothing there, send empty lists: a missing list reads as "not tracked".
- **A decomp's enum can name the wrong actor.** DK64's `ACTOR_DOGADON` (294) is K. Rool's Tiny
  round; Dogadon is 236, and its boss overlay names and boss model enums are shuffled too. Settle
  each name by where the ROM's placements put it (a boss sits only on its own map), and check
  every lead's names (ScriptHawk's too) the same way.
- **Read the spawner's test, not just its mask.** SM64's plain `OBJECT` writes acts 0x1F, which
  `level_cmd_place_object` treats as "every act" (`|| acts == 0x1F`), so a plain bit test hid
  act-6 objects. Mirror the game's masks on parameters too (`& 0x1F` on SM64's star index).
- **`position` needs a heading.** The sdk's position requires `headingDeg` (0.3.14). An actor
  with no heading in memory can't be the position; send it as an `enemies`/`npcs` dot and say so
  in Limitations rather than inventing an angle (2026-12-05).
- **Co-op partners go in `partners`, never `npcs`** (sdk 0.19.0, COOP-01). Each is
  `{ player, locationId?, position? }`: `player` is their number on the map (2 up; the local
  player is 1), kept while they stay so their colour doesn't change (number by the game's own
  player slot, skipping the local player's); `locationId` is the pack's place id for where they
  are; `position` only while the game streams it, in the same coordinates as yours. Read only
  those and what tells partners apart (a slot or client index, used and dropped): never a
  partner's name, team, room code or server, which are other people's text or secrets, and test
  that a decode with them seeded carries none (COOP-02). A partner the game draws as an actor in
  your scene (a stand-in player) is left out of `npcs` and `enemies`, or they are drawn twice. An
  attract demo's co-op reel sends its partners too, in its `'title'` state (COOP-06). Leave
  `partners` out when no other player is in the game, rather than sending `[]`. (Doom, #98.)
- **A "current actor" slot can lie in one mode.** In SSSV's Evo's Escape it stays on the microchip
  while the screen shows another animal. Compare species with screenshots in every level
  (2026-12-05).
- **Name an actor from its code, and check its params first.** Six of Ship of Harkinian's chest
  labels named the wrong item, and a dozen actor labels named the wrong character (an OoT
  "Grog", a "Gerudo Fighter" that the code calls a thief). Take a chest's item from the decomp's
  get-item enum, and an actor's name from its overlay Description or, without one, its Navi
  enemy id (`NAVI_ENEMY_*`) and the type enum in its header; the `case`s in Init show where an
  NPC stands. One actor id can be several characters (a father and his five sons, Goron types)
  and its params can pick the variant (Keese types 0–1 are on fire): read the enum before
  writing a params-based label, and pin each id to its enum name in a test (SoH, 2026-12-05).
- **An object type usually indexes a descriptor table: read it before guessing types.** Bomberman
  Hero's objects carry a u16 type (+0xE4) that the code multiplies into a 0x60-byte descriptor
  table in static data; the descriptors share a shape by kind (pickups alike, doors and plates
  alike), which narrows "enemy or item" to a few fields to confirm. The descriptors hold developer
  name strings: use them to read your own notes, never commit them (game text).
- **Prove an object array's frame by its placed objects, and its roles from the code, not the
  names.** For Bomberman Hero the object loops (`slti at, t, 78` from slot 14, skipping a slot
  whose +0xA4 is 0) gave the slot range and the live test, and the map's placement list gave the
  check: 285 of 287 live pickups in the replay stood within a unit of a record of their type, so
  the positions are the map's frame without matching anything on screen. Roles are harder: the
  type table's developer tags name families, not "enemy"; a touch-damage byte and a score byte
  each turned out to cover pickups too. Pin what a code path names (the pickup switch's cases,
  checked through its jump table in the ROM), and leave enemies off with the blocker written down
  rather than guess them from tags or from what hurts (mabelguide-n64, 2026-12-07).
- **Before calling a figure on screen an enemy, check it isn't the player.** A README called a
  figure beside the player an enemy; it was the player's own model (mabelguide-n64, 2026-12-07).
- **Find the camera to check actors against the screen.** The look-at and eye are the float
  triples a few hundred to a few thousand units above the player across snapshots (Bomberman Hero:
  0x8016E140 and 0x8016E14C). Projecting live objects through them onto `screen.png` makes "is this
  type an enemy" a quick check across a whole TAS. "Moved since placed" (a live object against its
  placement record, a few units' slack for types that spawn offset) is the cheap motion test; a
  type counts as an enemy only when both agree, and bosses (still bodies, moving attacks) stay out
  (mabelguide-n64, 2026-12-07).
- **Tell an actor's kind by what its own files do, not by its name.** Five ship names share
  `daObj_Ikada_c`, which picks its collision by a params field; the submarines are the kind whose
  collision on the disc carries the exit the decomp sends into the submarine stage
  (`dStage_changeSceneExitId`). The disc check found exactly the game's seven. A place reached only
  through another stage (Outset's fairy fountain, through the Fairy Woods) has no doorway on the
  world map: leave its pin out, name it in the gated disc test and the README's Limitations,
  never pin it at a guessed spot
  (mabelguide-gamecube, 2026-12-16).
- **Where the executable keeps C++ RTTI, the class names tell look-alike objects apart.** Read the
  most derived one: a first guess from shape was the base class (mabelguide-xbox360, 2026-12-23).
- **Some enemies have a beaten flag of their own:** read the actor's Init, not only the
  room-clear flag (Zelda 0.8.19, 2026-12-23).
- **Look for the game's own list of characters before using the disc's placements,** and filter it by
  the player's part of the world, or people show on the wrong map. Some "enemies" are only trap
  launchers, with 1 health (Demon's Souls, 2026-12-23).
- **Health and bosses (sdk 0.33.0):** a live enemy takes `health: { left, full? }` and `boss: true`.
  "Named" and "being fought" are different moments: any live enemy with both numbers has a bar under
  its name, full until it is hurt, and none runs along the top (the core's MAP-300, MAP-301); `boss` marks
  the one being fought and draws its bar over the others, so send it only
  once the fight is on (the game's own bar, the first hurt, the monster awake). Before marking one,
  check for copies (a bar tells the real Fool's Idol from its decoys), a boss's parts and leftover
  pieces, and scenes that hide who it is; test each (mabelguide-ps1, -ps3, 2026-12-24 and 25).
- **Every enemy and boss has a tip on its card: how to beat it,** in two or three short sentences
  (`actorNotes`), from the first release. Both fresh judges put a card without one at or near the
  top of their faults (2026-12-25). Every test passes on a wrong tip: over a dozen of Zelda's 136 were,
  and 43 of Castlevania's 146 (2026-12-27), so a second agent reads every one against the code, and:
  - read the actor's update and damage functions, not only its damage table. A table says what a hit does,
    never whether it lands: Dark Link rolls clear of the arrows his table says hurt him;
  - read the parts and the shots too, each with its own hit box, speed and element: Malachi's green ball
    doesn't poison, his swipe does, and the Fire Demon's running flames are only drawn;
  - read the branch built for this enemy (files are shared through `#ifdef`) and what changes as others
    fall: Fake Sypha calls enemies only once she is the last;
  - check "jump it" and "duck it" against heights: the Minotaur is about 65 px tall, a jump clears 69;
  - where the decomp has only assembly, the player's own disc has the code, before "can't tell";
  - look for dodging and for a hard state switched on and off, and note in the evidence when the claim
    holds: a Floormaster can't be hurt in flight, a Stalfos leaps the hookshot that would stun it;
  - check "nothing", "only", "little" and "one hit" in the code. A weapon of 0 damage may still knock
    down or pull: "the hookshot does nothing" to a Real Bombchu, which it drags to the player to blow up;
  - read what happens after the last hit (a beaten Peahat drops a bomb on the player under it);
  - learn what the table's numbers mean (Majora's pick a multiplier, 3 is half; Ocarina's are the damage);
  - hold each named weapon to its table with a gated test, a reader that finds no table stopping there.
    Sides and timing can't be tested: give a fresh reader the tips and the source, and the licensing
    reviewer the game's own hint lines, as an echo of five words passes `overlap`;
  - when one game's tip is wrong, check the same enemy in its sister game.
- **A drop table isn't what falls.** Read the kill code beside it: a boss's start can clear the drop flags,
  one thing can stand in for another until the game is beaten, and luck moves every rate. Say "rarely" from
  the base rate, never a number (2026-12-27).
- **A live actor's `notes` key is its picture's key too.** The Map draws `actors/<notes key>`, never the
  entry's `picture`: with no image under its own key a token turns into a plain dot. File one there, and
  photograph the Map with no card open (30 kinds of enemy lost theirs, 2026-12-27).
- **A list entry can name a row the game never spawns.** Look for "unused" in the decomp's row names before
  taking facts from it: the Enemy List's Corpseweed had 18 HP, the living one 20 (2026-12-27).
- **Its room, where the map hides rooms (sdk 0.34.0):** a live enemy or person takes `cell`, the same id
  as the layer's `exploredWhen` and its pins' `cell`, so nobody shows in a room not yet entered.
- **A character's id and its name's text id can be out of step:** follow the text id in its own record.
  TimeSplitters 2's names were one to three places out from character 59 on (2026-12-25).
- **A Ref section in the catalogue takes `filters` too (`minSdk` 0.35.0):** one list with a "Bosses"
  choice, not two sections. A choice that would name something unmet takes `revealWhen` (QUEST-63).
- **A choice's label is drawn as it stands, at every spoiler level:** the app holds back a tip or a step that
  names something unseen, never a choice or a tab of Ref. "Costa del Sol to Rocket Town" stood over the enemies of
  Final Fantasy VII from the first town, long before the second (2027-01-02). One choice, one place, offered once
  it is reached; for several, a word that names none ("The west"). `labelsNamingUnseen` (`@mabelguide/sdk/testing`)
  asks it of `storySamples` and of your saves: when the maps are built on the player's PC, give it the pack's own
  table of place names and when each is reached, or it knows of no town.
- **A Ref list's `filters` are in the file the player builds:** the release says to build again. A list
  built before them has none, and one opened on the player's area showed nothing (QUEST-24, 2026-12-24).
- **One mark for each thing the player fights.** A boss's parts, shots and helpers often share his actor id, told apart by the
  spawn's parameters: walk every form of the id in the game's source. A rule that drops a part's health bar decides its mark too
  (Gyorg had six marks, 2026-12-28).
  A helper spawned with the boss waits before it fights: mark it only while the game lets the player aim at it, by the flag its code sets
  (four more "Majora" sat on Link, 2026-12-28).
- **Somebody who runs with the player is spawned in every room of the run:** leave out the placed pins and draw the live one only
  (five Zeldas on one map, 2026-12-28).
- **Somebody who moves with the story is in several of a room's actor layers.** Name the layers the game loads
  at that step, from the code that picks one (The Wind Waker's `getLayerNo`), or the mark lands where they
  stood earlier (2026-12-27).
- **Enemies by region: hold each choice back, and keep to the core's limits.** Give every region in the filter a
  `revealWhen` (28 of them pushed the enemies off an iPad's first screen). A filter's label holds 40 letters and
  an entry 20 choices, and one over loses the whole notes file: cap both in the builder, and give the made-up world
  an enemy that is everywhere. Held-back enemies aren't drawn or counted, so no line says "see who waits there"
  (Blasphemous, 2026-12-27).
- **"Drawn" doesn't mean "a person":** compare the marks with the screen in a room that has statues and doors, and on a
  black one while a room loads, not only in a town (mabelguide-ps1 CC-32, LOM-29, 2026-12-29).
- **A thing in the game's list may not be drawn yet.** Look for how far off it is drawn: 0 is nobody the player sees. It hid 26 enemies that
  rise only later, and the second half of a boss who hands the fight over at a hit. A boss's own state block in the decomp says who that is: one mark, one
  pin where he is met, and beaten by the last one's mark (Spyro the Dragon, 2026-12-31).
- **A live enemy and the pin of what he carries don't share a name:** side by side they read as two enemies, one of them beaten. Name the pin
  for the treasure. Look at a new kind of pin at the zoom that shows names (Spyro the Dragon, 2026-12-31).
- **"Hidden" has more than one form.** For each kind read the state it starts in and where the program clears the mark, not only where it sets it:
  some wait in the ground with their gauge on, and one mark stays on after they come up (Pikmin 2, 2026-12-31).
- **A kind's number doesn't say it is the enemy.** What it throws, a boss's images and one still under the sand can share it: a Medusa's
  fire was marked "Zora 8/8". List every place the game's code makes a new one, by number, find the byte that tells them apart, and run each
  thrower's own routine alone to see what comes out (A Link to the Past, 2027-01-01).
- **Draw each kind, and wake it, in every place it lives.** A soldier's number is a pig's in the other world: one odd name in a picture was seven
  enemies, and the health test had woken all those under a roof as in the first world (A Link to the Past, 2027-01-01).
- **One that passes for a statue, a skull or a bush has no mark until it moves,** isn't met by being near, and isn't named in Ref by its room: a mark
  tells which statue is the live one. Decided by the lead, 2027-01-01 (A Link to the Past).
- **A list of enemies made from who stands there as a battle begins leaves out whoever comes later.** Read every place of each battle, filled or not,
  each enemy's own orders for who it calls in, and who is fought for a bet: seven had no card and no mark, bosses among them. A test lists
  everybody who can come and the few left out, each with why (Final Fantasy VI, 2027-01-01).
- **An enemy in front of the player is a met one, and its card must agree.** A card without `seenWhen`, or whose mark the game sets later, says
  "Where: ? Reveal" under the very enemy tapped. Where the game keeps a record of what opens its places, build `seenWhen` from that (`namedWhen` when it is the story and no
  meeting: a tick says "met"), and add
  `{ at: <place> }` for each place it stands in; a test stands a new player in every scene of the disc and asks it of each enemy there
  (Super Mario Sunshine, 2027-01-01).
- **Trace a class to the list its parent registers in before claiming the game lists it.** A boss built as scenery was in none of the lists read, and
  the made-up memory put him in one all the same. A sleeping double has a class of its own too: leave it out, or the boss is named an
  episode early; and hide a sleeper by his place, not by his course's number, which his arena shares (Super Mario Sunshine, 2027-01-01).
- **Who may be named, and when, holds for the live marks too.** A live mark's label is drawn at every spoiler level; only Ref's names wait. So the one
  table or test that says who may be named when (steps, side quests, Ref) is also run over the labels of everybody the game places as a room loads,
  those who wait for a scene included, and over whoever fights as he is talked to or as the player walks in: those are called by what they are.
  The Map named the chainsaw man in Resident Evil 4 and a dojo's master in Super Mario RPG before the player met them (2027-01-01).
- **One waiting enemy found means a test over all of them.** Where the disc lists who a room loads with and how each begins, a gated test asks that
  each waits or has a name that being there tells, and names the rooms it can't judge. The chainsaw man was fixed alone, and the one in chains and
  the sewer's insects had the same fault (Resident Evil 4, 2027-01-01).
- **An enemy's picture is measured:** how much of its frame it fills, across, up and in all. A long beast was a speck: show a share of its length,
  with the head in it (Resident Evil 4, 2027-01-01).
- **An enemy with no picture stops the build, by name,** and is never passed over: fifteen pages of Metroid Prime and its sequel had none, and it was the
  maintainer who found one, the Hive Mecha. What is scanned there has no shape of its own: draw the parts that stand for it (2027-01-01).
- **A number that many unlike things share is a default, not a fact,** until something live has it: a health of 5 was only the editor's own
  (Metroid Prime, 2027-01-01).
- **A list of who fights at a touch is collected from the other side too:** everybody on the disc whose script starts a fight and isn't on it must
  equal a short written list, each with why. The marks that were there all passed while twelve enemies were missing (Super Mario RPG, 2027-01-01).
