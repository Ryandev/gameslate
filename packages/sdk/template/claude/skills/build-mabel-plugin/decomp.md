# Addresses from a decompilation

Read when a decompilation of the game, or of a sister game, exists (or you are about to search for one).

**Console decompilations:**

`mabel-plugin addresses <spec.json> [--out plugin/addresses.ts]` does steps 2, 3 and 5 below
in one go: it reads the globals from the decomp's maps (ld `.map` or splat `symbol_addrs*.txt`),
subtracts a revision delta if given, compiles a probe of `offsetof`, `sizeof` and constants
against the headers, and writes a table whose header names the commit and every source. A symbol
the maps lack or a value clang can't fold fails the run. Example spec (the one that reproduced
Mario Kart 64's verified addresses):

```json
{
  "decomp": "${MK64_DECOMP}",
  "symbolFiles": ["build/us/mk64.us.map"],
  "includes": ["<ultra64.h>", "common_structs.h", "save_data.h", "course.h"],
  "clang": { "args": ["--target=mips-unknown-linux-gnu", "-mabi=32", "-fno-pic", "-D_LANGUAGE_C",
    "-DTARGET_N64=1", "-DVERSION_US=1", "-D_MIPS_SZLONG=32", "-nostdinc",
    "-isystem", "${CLANG_INCLUDE}", "-Iinclude", "-Iinclude/libc", "-Isrc", "-Ibuild/us", "-I."] },
  "symbols": ["gGamestate", "gPlayers", "gSaveData"],
  "offsets": ["Player.rotation", "SaveData.main.saveInfo.grandPrixPoints"],
  "sizes": ["Player", "CourseVtx"],
  "constants": { "COURSE_LUIGI_RACEWAY": "COURSE_LUIGI_RACEWAY" }
}
```

It prints the table unless given `--out`, and it fails on any `${VAR}` in the spec that isn't
set (`CLANG_INCLUDE` is `$(clang-18 -print-resource-dir)/include`). Some decomps keep a symbol
only in the linker script, which the `.map` reader skips (F-Zero X's `gRacers`): find it in the
splat `symbol_addrs*.txt`, and confirm its size against the struct times the count.

**Adding one field to a table already committed needs no decomp build.** Check out the commit the
table's header names (`git fetch --depth 1 origin <full sha>`), add the names to the spec, run it
into a scratch file and diff that against the committed table: only your new lines may differ.
Where the spec reads a built `.map`, a scratch copy of the spec can name a `symbolFiles` text
file of the symbols already verified (`name = 0x…;`) for that run. That proves the offsets and
constants only: a new global's address still needs the real map or the ROM. Never commit the
scratch spec, and keep the committed header (mabelguide-n64#3, 2026-12-23).

A decomp that generates headers at build time (Paper Mario's `item_enum.h`) needn't be built:
list them in `"stubHeaders"` and the probe gets empty ones (a layout that really needs one still
fails to compile). Constants come back signed.

A struct the decomp declares only inside a `.c` file (Donkey Kong 64's `CollisionStaticTri` in
`src/global/6AD90_collision.c`) can't be included, and its layout must still come from `offsetof`,
not from typing it in. Name the file and the types instead:
`"sourceTypes": [{ "file": "src/global/6AD90_collision.c", "types": ["CollisionStaticTri"] }]`.
A type is a typedef's `Name` (`typedef struct|union|enum [Tag] { … } Name;`) or a tagged
`struct|union|enum Tag` (`enum SurfaceKind { … };`, whose values `constants` can then name). At
probe time the run lifts each declaration out of the file into the probe, after the `includes`
(which must declare what it uses, such as `s16`), in the order listed. The spec holds only names,
so no decomp code reaches the repo, whatever its licence. It fails naming the file and the type
when the file doesn't declare it exactly once at file scope, and when the preprocessor shapes it
(it sits in an `#if` region, or holds a directive): the probe's macros aren't the file's, so the
layout could change without a word. A macro the `.c` defines for itself (an array length) fails
the compile. Not lifted: several declarators or a pointer one (`} A, *APtr;`), an attribute after
the brace (a packed struct must never lose it), `typedef const struct`. A forward
`typedef struct Tag Name;` with a separate `struct Tag { … };` is lifted as `struct Tag`, and
`offsets` and `sizes` name it that way too (`struct Tag.field`). The probe's temp file holds the
lifted text and is removed after the compile; clang's errors echo it too, so don't quote them in
commits or issues.

**Always list `"expectSizes"`** for the structs you read, from the decomp's `// size = 0x…`
comments or a symbol's `size:` over its count: the run fails if the probe disagrees. And compile
the probe in the C standard the game was built with (`-std=gnu89` for IDO and KMC GCC games):
Dr. Mario 64's `bool` is a 4-byte enum under C89 but clang's 1-byte `_Bool` under C17, which put
every field after it 6 bytes early while looking perfectly plausible. Check
the SDK you run has it (0.3.9 or later): 0.3.8 accepts the key and ignores it, which hid a wrong
size in GoldenEye's spec. IDO accepts members that clang drops without a word:
`struct coord16;` inside a struct (GoldenEye's `inherits` macro) is an anonymous member to IDO
and an empty forward declaration to clang, so `sizeof(StandTilePoint)` probed 2, not 8.
`-fms-extensions` fixes that one and breaks other headers; probe the file-format twin
(`StandFilePoint`) or take the stride from the compiled code.

For another revision add `"subtract": "0xA190"` (and check the delta against verified leads
first). Commit the spec and the generated table; the decomp and ROM stay local.

1. Build the decomp and check the output's **md5 equals the player's ROM**. Mind the region: some
   Makefiles default to another region and still print "OK" against their own checksum.
   A decomp that says it builds in Docker or Nix often doesn't need it, nor the whole disc: read
   its Dockerfile for the pinned compilers and unpack them in the scratchpad (32-bit ones run
   under `qemu-user`), extract only the program files the pack reads, and build those modules.
   mabelguide-ps1 built `fft_decomp`'s five program files byte for byte that way (2026-12-23), so
   symbols it had shipped untracked as leads became sources. Record the **commit** built and
   probed: rood-reverse later dropped a symbol file its address test reads, so the test fails at
   HEAD and passes at `f26b5573`. Read the decomp's README first: one whose authors ask LLMs not to use it is left
   alone.
2. Probe the struct offsets by compiling the decomp's headers for the console's ABI. For N64 that's
   MIPS o32: `clang --target=mips-unknown-linux-gnu -mabi=32 -S`, then read the constants back.
3. Take global addresses from the build's symbol map.
4. If a global pointer outlives its object (a pointer that isn't cleared when the scene unloads),
   trust it only with a check from the same build, such as "this state's update function is the
   one the map says".
   Check each pointer in a chain against the bytes you read through it, not only against "is it a
   heap address": `0xFFFFFFFF` passes a "below 4 GiB" check, and the field read past it then runs
   off the end of memory and loses the whole sample. Sonic Unleashed's night acts hold it during
   a load (2026-12-22, mabelguide-xbox360 0.2.20).

5. **The decomp builds another revision** (Star Fox 64's builds US 1.1, the player has 1.0):
   global addresses often differ by a constant per segment. Check every verified lead against
   its symbol (`symbol − lead`); if they all agree, take the remaining globals as symbol − delta,
   say so in the source, and verify the new ones live. Types and struct layouts carry over.
6. **Prove a save block's address with the game's own checksum:** read the block live, run the
   game's checksum function over it (ported from the decomp), and compare with the stored one. A
   blank save reads as zeros anywhere, so a zero read proves nothing.
7. **Sizes and signs come from declarations and probes, never from guesses:** a 14-byte struct
   isn't 16 (`CourseVtx` has 2-byte alignment); a `u8` read as `getInt8` turns 0xFD into -3.
8. **Check each offset in the compiled code as well.** A matching decomp's objects are the
   truth the probe models: `mips-linux-gnu-objdump -dr build/<region>/src/<file>.o` (or
   `llvm-objdump -dr`) on an accessor gives the offset, width and array stride (GoldenEye's
   `getCurrentPlayerWeaponId` is a shift-add chain making ×0x3A8, then `lw v0,2160(t8)`:
   `struct hand` is 0x3A8 bytes and `weaponnum` sits at 0x870; `DestroyObjectRecord.ObjRefID` sits
   in a pointer union so `lhu 0x4` reads the upper zero halfword on big-endian MIPS whereas
   `objective_status.o` executes `lw $4, 0x4($18)` + mask). Likewise, check helper macros before
   reading binary asset streams: GoldenEye's `ntohs`/`ntohl` (`CharArrayTo16`/`CharArrayTo32`) read
   unaligned big-endian bytes even though generated `.c` assets write reversed hex literals via
   `CharArrayFrom*Rev`.

- **Flag ids for collectibles: read the pause menu's totals first.** The function that fills the
  pause or file-select counts (`flagCountRange(first, count)`, a table of flag ids, single flags)
  names every collectible set the player sees, with the maximum beside it, all in the decomp. DK64's
  `hudPauseMenuRefreshTotals` gave keys, crowns, medals, fairies, blueprints and both coins, so
  ScriptHawk's list was only a cross-check and no third-party names were needed. Then add your pins up against it, level by
  level: a thing carried, hidden or in a chest that you missed shows as a gap (Spyro the Dragon, 2026-12-31).
**A screen inside another mode** (a title the menus draw): when the game mode says only "the
menus", the decomp's menu module keeps which screen is up (Sonic Adventure: `advertise_task`'s
work, its `screen`, and `last_screen` while the menus close into a demo). Read it only in the
mode that loads the module: elsewhere its bytes are another module's (a trial's dump held a
pointer outside RAM there). Check the screen enum's numbering on the module's own create table
in a dump (Sonic Adventure's `screen_creates[6]` held `card_screen_create`), then read the
pointer chain in the menu dumps earlier runs kept, checking each value against its screenshot.
A screen no dump shows (the title, there) ships as an untested caveat until a snapshot of it is
read (mabelguide-dreamcast, 2026-12-21).

**Naming a struct the decomp leaves `unkNN`:** when the address is known but the fields aren't
(Mario Party 3's `GwStory`), print the struct's bytes at every snapshot of a TAS that plays that
mode through, and keep only the frames where they change. A counter climbs once per stage, an
array fills slot by slot, and the final screen fixes what the values mean (seven 4s and six 3s
against seven S and six A). Name only the values a screen showed; count the rest together
("below A") until a run shows them. Then:
- **Count only the slots the progress index has reached.** The struct keeps the last game's bytes
  until a new one overwrites them.
- **Gate on the mode bit the game uses.** For example, `playMode & 4` for Story play.

**A value the HUD draws as a bar (fuel, a boss's health):** the screen still checks it to the
pixel. Find the HUD's draw call in the decomp for the bar's full mark and width (Body Harvest
draws `fuel / 20224` of 48 pixels), then count the filled pixels on one row of `screen.png`
(a short Python or Node script) at several snapshots and compare with `value / full × width`.
Body Harvest's fuel matched within a pixel at six frames (2026-12-06), and a wrong offset two
bytes away would not have. Take the full mark from the draw call, not the per-type maximum: the
bar's scale is what the player sees.

**A number the HUD prints:** start from the code that prints it: the format string, then the getter
it calls. That also shows the rounding and which parts are added together (Sonic Unleashed's time
needed 32-bit float maths to match, `Math.fround`). A level may not be stored at all (its medal
level is worked out from the count, so no memory search finds it). And before building a table of
stages, look for the word where the game names its own current record: one word covered every act
(mabelguide-xbox360, 2026-12-23).

**An item list where the run shows only a few ids:** stream the list (its address and layout
are proved by one change the HUD shows), name the ids the HUD showed or the code's behaviour
proves (Body Harvest's id 1 is the item the refuel menu consumes: "Fuel refill"), and number
the rest ("Weapon 9") until a run shows them; don't take the decomp's guessed names. Body
Harvest's replay showed two of seventeen (2026-12-06).

Before numbering, look for the screen where the game names its own items: a pause menu's items
page names the selected id from a string table. Find that code (it matches the ROM, so which entry
each id takes is a fact), read every name from the ROM at its entry in a ROM-gated test, and commit
the names (item names are fine). Watch the lookup's bounds: Body Harvest's page indexes a
six-entry pointer table by ids 13 to 17, running into the French and German forms of another
string, so those ids have no name to take and stay numbered. A ROM-gated test must compare values
the ROM decides (dereference the pointers and check the strings), not two expressions of the same
address. An id whose name depends on the level (Body Harvest's 10: Tri-Spinner, Starburst,
Lightning Gun, Disruptor, none on the Comet) was one item with a generic label ("Alien weapon"),
since one plain slot per level left grid cells that never fill and a count over cells that can't
be held. Since sdk 0.3.37 give each name its own item and a per-level slot,
`{ id, when: { at: level } }`: a slot whose `when` is unmet isn't drawn and isn't counted, an
unknown one is drawn not tracked and left out of the count ("1/1 · 1 not tracked"), and a grid
with no slot left (the Comet, when the weapon has a grid of its own) is left out. An item on
several levels takes one slot, `when: { any: [{ at: a }, { at: b }] }`: the contract refuses an
item twice in one grid. Such a plugin requires `@mabelguide/sdk` ^0.3.37, since an older core
rejects all its packs. Give the AI the level's name in `describeState` too (2026-12-06). The
decoder then streams the per-level id (`carried_10_greece`), so the grid's cell fills. A level the
name table has nothing for keeps the plain id with a cell of its own (`when: { at: 'comet' }`), not
no cell: an inventory kept in save data (Body Harvest's `weaponSlots`) may carry the weapon into
it. Test the grid per level with the sdk's `layoutSlotViews` (which cells each level draws), not
just the slot list (mabelguide-n64, 2026-12-07).

## Pitfalls seen in real plugins: Addresses from a decompilation

- **An unmatched decomp function isn't a dead end while the disc ships its module.** The decomp
  had only stubs for the givers of five of Wind Waker's Pieces of Heart and for the Great Fairies.
  Their `.rel` modules on the disc load the event's number just before the call to the game's own
  flag setter, whose address `symbols.txt` gives: resolve each call through the module's
  relocations and read the constant. A `switch` is a jump table in the module's data, so follow
  its relocations for which case is which, never the order of the code. Commit only the ids, with
  a disc-gated test that repeats the lookup (mabelguide-gamecube, 2026-12-23).
- **Take the camera's field of view and up vector from the decomp** (its `guPerspective` call and
  the struct `guLookAt` reads) before assuming one: Bomberman Hero's is 50°, not the 45° first
  assumed. A read that is the same in every snapshot (an up vector of (0, 1, 0)) isn't proved by
  any test: say so.
- **Line a sister game's struct up against live RAM field by field, but check its bit meanings
  against the screen.** A constant field (cv64's "always 100") anchors the layout, and Castlevania:
  Legacy of Darkness's save block matched cv64's `SaveData` to the byte; yet cv64's poison bit read
  set in LoD while the HUD said GOOD, so the status wasn't shipped.
- **Search for a decomp before finding addresses from a TAS, and write the search down.** Search
  GitHub for the game's decompilation and a sister game's on the same engine, and read any
  `*Recomp` project's README, which names the decomp it uses. Search code for the disc's serial too (`gh api -X GET
  search/code -f q='<SERIAL>'`): Final Fantasy IX's came up only there, after a round of addresses worked out by hand (2026-12-30). A work-in-progress or unlicensed
  one still gives facts (symbols, struct layouts, actor-type tables) to find and cross-check
  addresses with. The README records it as `Decomp search (YYYY-MM-DD): <result>`;
  `plugin/decomp-search.test.ts` fails a README that says "no decomp" without one. Bomberman Hero's README said none existed while Bomberhackers/bmhero decompiled its US
  ROM (2026-12-07); Castlevania: Legacy of Darkness has none, but Castlevania 64's (cv64) names
  the shared engine.
- **One routine in C names its asm copies.** When one overlay's function is decompiled and its
  siblings are asm, scan their ROM ranges for the same `jal` word and the immediates loaded beside
  it (`addiu a1,zero,5`): four of Mario Party's boards share DK's star routine, which gave their
  star tables without a disassembler. Pin the scan in a ROM-gated test (mabelguide-n64, 2026-12-07).
- **Find every writer of a global across asm overlays: cross-reference the ROM.** When most of a
  decomp's overlays are still `INCLUDE_ASM` and its asm isn't generated, disassemble every `code`
  segment of the splat yaml (ROM start, vram) with `rabbitizer` (pip, in a scratch venv) and track
  `lui`/`addiu`/offset pairs per register to list each load and store of an address range (a
  struct's fields). Mario Party 3's run found every `playMode` writer (the mode select's six
  paths, msetup, storyresult) and the code behind each unnamed `GW_STORY` field. Stores through an
  indexed `addu $at` (an array field) slip past such a tracker: grep the function's disassembly
  for the base too.
- **Name an unnamed byte by where the game copies it.** Mario Party 3's Story difficulty (`DIF`)
  has no type, but msetup copies it into each CPU opponent's `cpu_difficulty`, which the decomp
  types with `enum CPU_DIFFICULTY`: that names every value, and a switch loading one message id
  per value confirms the count. Values drawn as artwork (Story ranks are frame `rank - 1` of one
  sprite) can't be named from code: say so and keep them grouped until a run shows them.
- **A decomp's enum can be wrong where no probe reaches it.** Pokémon Puzzle League's
  `enum_TypeMenu` (in `menu.c`, outside the headers the offset probe compiles) disagreed with the
  game's own menu table (`gaMenuData`, which names each type's screen): 9 is Time Attack, not 1P
  VS, and there is no 4-player mode. Check enum names against a data table the game itself uses
  before naming ranges from them, and prefer the value the round code switches on (`gSelection`)
  (mabelguide-n64, 2026-12-08).
- **Check each copy of duplicated game code for its own guards.** Pokémon Puzzle League has a 2D
  and a 3D copy of its results code: the 2D one skips 1P VS (`gSelection != SELECTION_96`), the
  3D one doesn't, so on a 3D win the game adds one to `menu.game`, which in 1P VS is the
  difficulty. A field that means one thing per mode can change in only one view (2026-12-08).
- **A function the decomp leaves as unsplit asm can still be read:** run splat on a scratch copy
  of the decomp with the player's ROM as the baserom (`splat split <yaml>`), then read the
  function's disassembly. Nothing from it is committed (Pokémon Puzzle League's round launcher,
  2026-12-08).
- **Unlabelled struct bytes: size them by what reads them.** Wave Race 64's lap times sit in
  `RiderStruct`'s unlabelled bytes at 0x178; the HUD loop that reads them gives the count (nine)
  and the element size. A layout found that way still needs two instances seen on screen.
- **Name `unk_` fields from the code around them:** the arguments passed to named functions
  (`CalculateStatValue(speciesId, level)`) or copies from a documented struct, then check the
  values against a formula on the game's own tables in RAM (max HP from the base stats).
- **Some limits live in `.c` files.** A clamp a game `#define`s inside a `.c` file (Mario Golf's
  stroke limit in `turn.c`, the HUD's metres scale in `round_hud.c`) isn't in the headers the
  probe compiles: hand-write it with the file cited; it makes a tight bound. When a new bound
  breaks an older synthetic test (zeroed pars), write realistic memory into the test; don't
  loosen the bound (2026-12-07).
- **A value's bound comes from every routine that writes it.** Grep the field's writes across
  the decomp, not only the loader: Mario Golf's wind is a multiple of 10000 when a hole loads,
  but Training's pause menu steps it by 0xAAAA and 0x71C7, so a step check threw there.
- **Open a "decompilation" before counting it as one.** Count its files and look for a build, a
  ROM checksum and game symbols. DellM-79/MarioTennisN64 turned out to be 14 Ghidra exports of
  the boot chain (PIF at 0x1FC0…, IPL3 at 0xA400…, the decompressor at the entry point), naming
  nothing about the game (2026-12-07). When the decomp is thin, look for a `*Recomp`: its README
  gives the ROM's sha1, its symbol map names libultra and the segments, so it can confirm a RAM
  anchor or show a TAS-found address lies in data no source names.
- **Don't take a threshold from a game message without reading its condition.** Doom 64's
  "medikit that you REALLY need" tests health after the medikit is added, so it never shows; a
  chip citing it as "the game's own 25" cited a bug. A health chip also wants `gte: 1`: a dead
  player still lies in the level.
- **An unnamed id in a header can still be written: find every writer before you throw on it.**
  Harvest Moon 64's rucksack loops run 9 times over 8-byte arrays, so its ninth slot is
  `heldItem`, whatever Pete holds: a tavern beer (122, set in `shop.c`), a fox facing east (an id
  inside an 8-wide block `items.h` names only by its first). Reading it as a rucksack slot and
  throwing on unnamed ids would have dropped the whole state the moment he picked one up. Grep the
  assignments (`= ` on the field, `SET_` in cutscene bytecode) and the flag table that limits what
  a slot may hold (`itemFlags`' `ITEM_RUCKSACK_STORABLE`) before calling an id impossible.
- **No symbol file? Build the decomp for its linker map, without root.** Super Mario 64's decomp
  ships no symbol list, and this machine had no MIPS binutils, no docker and no sudo.
  `apt-get download binutils-mips-linux-gnu` then `dpkg -x <deb> <dir>` unpacks a working
  `mips-linux-gnu-*` into your home (run it with `LD_LIBRARY_PATH=<dir>/usr/lib/x86_64-linux-gnu`
  and the `bin` dir on `PATH`); `make VERSION=us COMPARE=1` then built the matching ROM and
  `build/us/sm64.us.map`, which `addresses` reads as an ld map (statics such as `sCurrPlayMode`
  included). A decomp that refuses non-IDO compilers (`#error Matching build is only possible on
  IDO`) needs the probe's clang args to define what the guard asks for (`NON_MATCHING`,
  `AVOID_UB`): check the guarded headers change only macros, and let `expectSizes` and the
  decomp's own `/*0xA8*/` offset comments confirm the layout.
  Some decomps also need a MIPS gcc (Diddy Kong Racing's `make setup` builds binutils from source
  unless both `<prefix>-ld` and `<prefix>-gcc` exist): unpack `gcc-13-mips-linux-gnu`,
  `cpp-13-mips-linux-gnu` and `gcc-13-mips-linux-gnu-base` the same way and link
  `mips-linux-gnu-gcc` to `-gcc-13`. A tool that wants a missing `-dev` header (`pcre2.h`) takes
  the unpacked dev package through `CPATH` and `LIBRARY_PATH`.
- **IDO statics and structs declared in `.c` files.** IDO keeps `static` variables out of the ld
  map and the object's symbol table, and clang can't `offsetof` a struct the headers don't
  declare. Both come from the build's objects: `objdump -dr` on the accessor shows the static as
  `.bss` + offset (Banjo-Kazooie's `playerPosition_get`: `lui/addiu a1, .bss+0`), which goes in
  the address spec's `statics` with that accessor as its `evidence`; and a field's offset and
  width are the load the accessor does (`getGameMode`: `lw v0, 4(sGameState)`). Cite each in the
  source.
- **Take level and map ids from the decomp's enums, not the ROM's tables.** Diddy Kong Racing's
  `include/asset_enums.h` names all 65 level headers (`ASSET_LEVEL_*`), and `addresses` copies
  them as constants: the place table is then source code, with nothing game-derived committed.
- **Reusing a sibling game's decoder: compare the routines instruction by instruction.** Walk
  both ROMs' functions to `jr ra`; if only `lui`/`addiu` address halves and `jal` targets differ,
  it's the same algorithm (decoding thousands of files only shows it doesn't crash). Move the
  shared decoder out of the first game's folder so no pack imports another. A table only asm
  names can be pinned by scanning the ROM for `jal <fn>` and the `addiu a1,zero,imm` beside it
  (MP1, 2026-12-05).
- **Confirm a sine table's period from the disassembly** (4096 steps in DK64) before setting a
  heading offset and sign, and test the arrow against the direction of movement.
- **The probe can need what IDO forgives.** GoldenEye's headers declare `extern` arrays of
  incomplete struct types and a prototype with an undeclared type: IDO builds them, clang
  refuses. Use the decomp's own switch that skips the header (`-DAIPARSE` skips
  `chrobjdata.h`) or `-D` the missing type, only when it touches no layout you read, say so in
  the source, and confirm the offsets in the compiled code (§ 4, step 8).
- **A symbol may be a pointer, not the struct.** The gap to the next symbol in the map is its
  size: Super Smash Bros.' `gSCManagerBattleState` is 4 bytes, a pointer that the opening movies
  aim at their own staged fights. Read through it, and check the pointer lands in RAM.
- **Probe with the build's version define.** A decomp that builds several versions from one tree
  changes struct layouts under `#if VERSION` (Conker's US `Actor` gained `ceilingY`: 0x32C, not
  the debug build's 0x328). Pass the Makefile's `-DVERSION=…` to the probe and pin the size in
  `expectSizes` against the header's own comment.
- **A global the decomp doesn't name: read its setter from the ROM.** When the value you need is
  only stored inside a function still in asm (Mario Party's current overlay, in `omOvlGotoEx`),
  disassemble that function straight from the ROM: its ROM offset is `vram - segment vram +
  segment start` from the splat yaml, and `mips-linux-gnu-objdump -D -b binary -m mips -EB
  --adjust-vma=<vram>` on a `dd` slice shows the `lui/sw` pair. Keep the address as a named
  constant whose comment quotes those instructions, and check every path that changes the value
  (a call, a return, a plain goto) goes through that store.
- **The game mode can be a function pointer:** when the decomp keeps the current mode in a
  file-static the symbol maps don't list, read the mode table instead (Paper Mario:
  `gMainGameMode[0].step` equals a `state_step_*` symbol).
- **Unnamed values and globals:** a decomp with few names (Kirby 64) still gives addresses: a
  splat `D_<address>` is its address. Cite the function that reads it, and confirm each live.
- **Check the decomp names the game before writing anything** (`mabel-plugin names <map>`
  counts the game's own names against `func_`/`D_` placeholders and lists its `g…` globals). List the map's names that aren't
  `func_`/`D_`/libultra, and look for an unsplit `bin` segment in the splat yaml. Yoshi's Story's
  matching decomp names only boot, threads, fault, EEPROM, DMA and pad code, and everything past
  ROM 0xB58B0 is one `unkbin` blob: no game state, level or player at all, so there was nothing
  to read without guessing. Stop there and say so; matching isn't the same as named.
- **The addresses tool rewrites the header's decomp name.** Run it on a checkout under another
  folder name and the generated header names that folder and its commit: restore the line, or run
  it from the checkout the header names (2026-12-05).
- **Debug strings left in the ROM name the globals.** Search for printf formats ("STAGE=%d…",
  "PLAY.POS X=%5d…") and read the code that passes them arguments: Bomberman Hero's stage index
  came from there after byte-diff searches found nothing (2026-12-05).
- **Generate opcode tables from the engine, not the macros.** Perfect Dark's `g_CommandLengths`
  has `#if VERSION` entries and a ternary, and four `commands.h` macros disagree with it in size;
  the engine's length wins, the macro gives only operand roles, and a variable-length command
  (`print`, 0x00b5) is sized by scanning to its terminator. Fail loud on an unknown opcode rather
  than guessing a length (2026-12-05). Check that decoded scripts don't overlap: some forty lengths
  taken from a port were wrong for Xenogears, which hid nine chests and made up pins (2026-12-24).
- **A decomp's maximum beats a cheat tool's.** ScriptHawk gave SSSV's energy maximum as 0x82; the
  decomp sets 0x7F for every species and clamps to it. Read the setter before committing a max
  (mabelguide-n64, 2026-12-06). The disc's own parameter file beats the decomp's defaults (Pikmin 2, 2026-12-31).
- **An offset in a header's comment (`// _9B8`) may count from the outermost struct,** inside a nested one too: adding the nested struct's own offset
  read Pikmin 2's health 0x27c too far, and 46 tests written through the same constants passed (2026-12-31).
- **Read each mission's text overrides before naming items.** Generate the test's expected table
  from the decomp by script, so our own list can't vouch for itself (mabelguide-perfectdark,
  2026-12-23).
- **Check a decomp's spawn function is registered** (in the game's own table of them) before counting
  what it spawns: one nothing calls places nothing (2026-12-25).
- **Hold a sentence to the code line, not to the comment above it.** "Each charge spins it" stood over code that tests a flame (Spyro the Dragon,
  2026-12-31).
- **Write down who read which routine of an unlicensed source, by name, in the format note.** A review asked whether one rule had
  been written from the C, and only the agents' transcripts could answer (Resident Evil 2, 2026-12-29).
- **A decomp's own size checks may do nothing under our compiler.** Force them on, and prove it with a size that is wrong (Metroid Prime 2,
  2026-12-30).
- **A decomp of a debug build can still serve the shop's version:** look first for a public table of addresses made for the disc's own program,
  then list every load and store through each pointer, where a field that moved shows at once (Resident Evil 4, 2026-12-30).
- **"Builds byte for byte" is written only of a build you ran,** never from the decomp's readme (2026-12-30).
- **Search for a decompilation by the serial as code writes it,** whatever a backlog says, not only by the game's name: `gh api -X GET search/code -f q='BASLUS-01251'`
  found one a search by name had missed after every address was worked out by hand (Final Fantasy IX, 2026-12-30). Compare all you find. A decomp's
  table names its build: hash the disc's program against it, then count one of its lists on the disc, for a table can be one off (Soul Reaver,
  Luigi's Mansion, Pikmin, 2026-12-31). A repository's licence file may be its page template's: read whose name is in it.
- **Read the function that makes a thing before writing where to get it.** Near the top of a cave no purple or white flower grows once he has twenty,
  and creatures of some days are in files of their own: a disc test goes over every file in the folder (Pikmin 2, 2026-12-31).
- **A field's name is no proof of what it counts: follow what writes it,** then the screen that shows it. Pikmin's "total Pikmin" of a
  finished game is how many are alive at its end, and was labelled as how many were grown (2027-01-01).
- **A game can number the same thing twice: read the code that turns one number into the other.** EarthBound's shields are 1 to 4 in an enemy's record
  and 2, 1, 4, 3 in the tricks that raise them, so every shield's text was swapped with its neighbour's and read well. Test each meaning by its own
  words, not that a text is there (2027-01-01).
- **A check that says "nothing found" reads the whole script, not a window round the spot,** or it vouches for what it never read. Twelve orders either
  side of a gift, text counted, missed the mark of five givers in EarthBound, and the test agreed that they have none. Follow every way through the
  script, and compare when the game gives with when the pack says so for each way the marks can stand (2027-01-01).
