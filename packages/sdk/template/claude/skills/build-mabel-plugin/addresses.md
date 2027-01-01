# Memory addresses

Read for any game whose state is read from memory, before you look for or write down an address.

## 4. Memory addresses, verified

**Pin the build.** List the exact builds you verified in the source's `supportedBuildIds` (a
`Map` from build id to `{ region }` on the `GamePlugin` in `live.ts`):

- ELF or PE build id for PC games;
- `CODE.version` from the ROM header for N64 (e.g. `CZLE.2`);
- `<SERIAL>.<boot EXE crc32>` for PS1 (e.g. `SLUS-01040.130240e8`): the serial from the disc's
  `SYSTEM.CNF`, and the CRC-32 of the whole boot PS-X EXE, so revisions sharing a serial differ.
  An `.m3u` playlist is identified by its **first disc only**: a multi-disc game keeps disc 1's
  build id after a swap, so a reader for a later disc can't key on the build id alone. Pin the
  sha1 of the disc image's data track beside it (each `drive attract` run records it in
  `run.json`, `dataTrackSha1`): the EXE's CRC doesn't cover the rest of the disc.
  **On the first day, run `mabel drive disc-check <disc.cue|.bin>`** on a raw image. It holds each sector to its own checksum and place, and the copy to
  the size the disc states. "The one to pin" is the copy's own sha1, as the core reads it: a pin's README line may name it as its source. The sums "to
  look up" are worked out, with the optional checksums empty and with the standard repair codes: find one in the Redump list (libretro's database copies
  it). When only a worked-out sum is listed, pin both under `sha1s` ("Two dumps", below), or the core refuses every other player's image, and name in the README the
  published disc each is of. When none is, compare the files: two good copies can differ in sectors no file uses. Why: a finished game was held back by a
  damaged copy and another by a good one that "matched nothing", and Final Fantasy VII went out pinned to an unusual copy (core #1059, 2026-12-31).

An unknown build means refuse to attach, never "try the nearest offsets".

**Look for the program's own table of addresses before trusting a stride:** another party's list lay behind each of what a source called four lists of 128
(Breath of Fire IV, 2026-12-31).

**Declare the same builds in the manifest**, each with what the player knows it as (the
executable's file name or the ROM's title) and, since contract 5, its `kind`:

```json
"games": [{ "id": "perfect-dark", "title": "Perfect Dark",
            "builds": [{ "id": "0925a5f6…", "name": "pd.pal.x86_64", "kind": "program" }] },
          { "id": "ocarina", "title": "Ocarina of Time",
            "builds": [{ "id": "CZLE.2", "name": "THE LEGEND OF ZELDA", "kind": "image",
                         "sha1": "<the ROM's sha1, big-endian>" }] }]
```

- `program`: a native binary, matched by its ELF or PE build id.
- `image`: a game read inside an emulator, matched by its header id **and** the image's `sha1`.
  For an N64 ROM it is the sha1 of the **big-endian (`.z64`) bytes**, whatever order your dump is
  in (No-Intro's and TASVideos' ROM sha1); for a PS1 disc, of the data track file. Take both the
  id and the sha1 from `mabel drive sha1 <rom|disc.cue>`, which prints them as the core reads
  them (don't paste `drive tas`'s `romSha1`: it is the file's own sha1, which differs for a
  `.v64` or `.n64` dump). Run it on **every disc of a set** before writing the pack, and hold each id with a gated test: Resident Evil 4's second disc
  has an id of its own and was refused, and a Super Nintendo id typed from an example had capitals where the header has small letters, with every
  test green (2026-12-30). The core hashes
  the image the emulator loaded and refuses a different one, with the reason shown to the player.
  Two dumps of one disc can differ in bytes the game never reads: list each one **someone has
  checked** (your README names where each sha1 came from, one line apiece) as `"sha1s": [...]`
  (1 to 20, no repeats) in place of `sha1`, never both, with `minSdk` 0.54.0 or later: an older
  core refuses the key and the plugin doesn't load. Any one of them is the image; a dump not listed
  is refused as before. Adding a sha1 to an allowed build asks the player again (SETTINGS-830).

Every game your live code reads must list its builds, and the code may match no build the list
lacks: the core and `validate` refuse the plugin otherwise, at every contract version (no plugin
gets carte blanche access; the maintainer, 2026-12-13). Each build is a permission ("Read the
memory of pd.pal.x86_64 (Perfect Dark, build 0925a5f6…)", "Read Ocarina of Time running in an
emulator (THE LEGEND OF ZELDA, CZLE.2, sha1 1a2b3c4d…)"), keyed by id and name: adding a build or
renaming one, pinning another image or changing a build's kind makes every player confirm the
update (so moving to contract 5 asks once). A contract-4 plugin is refused ("built for plugin
contract 4, this core speaks 5"): its builds say no kind, so its permission key could be imitated.

Read each name from the build itself, never from memory. An N64 ROM's name is its header's own
title (bytes `0x20`-`0x33`, trimmed), which often differs from the box: `STARFOX64`,
`CASTLEVANIA2`, `Silicon Valley`. For a revision you have no ROM of (one the decomp builds but
nobody has dumped here), use the decomp's own name for that ROM and say so in the commit.
`validate` checks both ways: the core refuses code matching a build the manifest doesn't list,
and (sdk 0.4.5) `validate` reports a listed build no source reads (`build: …`), since a stray
build still asks every player for a permission it never uses.

**Memory is read only from games launched through Mabel.** The core reads a process only
when it descends from a `mabel run --` launch wrapper that is connected to the daemon
(Steam launch options `~/.local/bin/mabel run -- %command%`, or `n64-mabel` and
`ps1-mabel` for ChimeraOS's N64 and PS1 launchers). A game started any other way shows "Launch <game> through Mabel
to read it" in the app instead. Test live runs that way too: `mabel-plugin verify` starts
the emulator through the spec's `mabel` wrapper by default.

**Read a flag array at its declared length.** A flag or event array (`weekEventReg[100]`,
`eventChkInf[14]`) is read whole, at the length the source declares (`sizeof` or the array's
bound, from the probe), never a length chosen for the flags wanted first; and a test sets a bit
in the array's last byte and sees it read. Why: until 2026-12-21 2ship2harkinian read 32 of
weekEventReg's 100 bytes, so Snowhead's and Great Bay's cleared flags (bytes 33 and 55) always
read 0, and the temples counted cleared only by their remains.

0. **Check Mabel can attach before writing a reader:** start the game in the emulator and
   `mabel drive peek <pid> <a code address>:4`; the word must equal the ROM's bytes for that
   function (the symbol file's `rom:` offset). Paper Mario needed two core fixes here: its boot
   chip (CIC-6103) loads the game 1 MB below the header's entry point, and its low memory has no
   `osMemSize`.
**Leads, from LiveSplit, RetroAchievements or GameShark lists:**

- A lead is not a source. Verify every value live, across levels, menus and loads.
- Record where it came from, and **never copy their code**: addresses are facts, scripts aren't.
- **RetroAchievements N64 addresses are in the emulator's little-endian 32-bit words.** To get the
  console's big-endian address: byte = address ^ 3, 16-bit = address ^ 2, 32-bit as is.
  **The PS1 is little-endian itself:** its RetroAchievements addresses and GameShark codes
  (`30AAAAAA 00VV` 8-bit, `80AAAAAA VVVV` 16-bit) name the byte as the console holds it, with no
  XOR. `drive codes` reads PS1 lists over a PS1 attract series.
- RA notes are per game, not per revision. Struct offsets carry across revisions; absolute
  addresses don't.
- **N64 GameShark / Action Replay codes** (`80AAAAAA 00VV`, `81AAAAAA VVVV`) are big-endian guest
  addresses as written. `mabel drive codes <snapshot dir> <cheats.txt>` reads every value a
  list names across a TAS series. Lists are per revision, and a code writes the smallest width
  that works (Banjo-Kazooie's health code is the low byte of an s32): find the field's start.
  Project64's `Config/Cheats/*.cht` files are per revision; `drive codes` reads them with
  `--rom <rom>` and refuses a list whose header CRC isn't that ROM's.
- A byte-pattern lead stays a pattern: read it with `memory.scan({ pattern, kind, offset })`, so it
  survives patches. It must match exactly once.

**Poke and watch** (decided by the maintainer, 2026-12-08): the strongest check of an address is
to write it and see the screen follow. `drive tas … --emulator bizhawk --poke
<frame>:<u8|u16|u32|f32>@0x80xxxxxx=<value>[:hold]` (or `--poke-file verify/<game>-<what>.pokes`)
writes it at that frame, `:hold` every frame until the next poke of the field, and snapshots just
before and 30 and 120 frames on. A poke the screen shows is screen evidence, and counts as the
"change" of the three-snapshot confirmation; one it doesn't show proves nothing either way (the
game may redraw the field only on an event, recompute it or keep a copy). Plan the frames from the
unpoked series (HUD up, one room, no death, stage change or cutscene) and follow them blind; read
the screenshots after. Poked snapshots file apart (`…-poke-<key>/`, `poked.json`): a test of the
game's own state never reads them; a poke test names them under its own env var. Castlevania: Legacy of Darkness's HUD drew poked gold only after the next
pickup redrew it, and its status byte showed POISON for 0x08 and VAMP for 0x04, not the sister
game's bits (docs/emulator-driving.md (in the core repo), "Poke and watch").
Judge each part of a HUD on its own, and poke a control with them: a value the screen has
already been seen to show. In Legacy of Darkness's sub-weapon box the icon followed a poke at
once while the corner digit kept its old value until a pickup redrew it; only the control (the
axe with the byte the TAS had shown as 2, drawn as 1) exposed that. And a poke that changes what
the player does (a weapon, a held item) can change the movie's course: the knife held through the
Villa hit other things than the TAS's axe, and the power-up pickup the run was built on never came.
To see a poked value on a screen the movie never opens (a pause menu's item names), add
`--press <frame>:<button>[:<frames held>]` (or `--steps … --steps-at <frame>`): planned before the
run, written into a copy of the movie's input, filed as a poke is; a recipe's span plays with the movie's own pad at rest (`--quiet <from>-<to>` for other windows) (docs/emulator-driving.md (in the core repo), "With presses").

**Values no run backs yet: evidence groups.** An address found in a decomp or a lead but not yet
confirmed by a run stays in the code, off. Group such reads by the run that would back them
(`<GAME>_EVIDENCE_GROUPS` in `plugin/<game>/evidence.ts`, with `<GAME>_TRACKED`, the groups
shipped on, and `<GAME>_ALL_GROUPS`), and give the state function a `tracked` set defaulting to
the shipped one. An untracked group's counters, flags and items are left **out** of the state,
never `0` or `false`. A run then lifts a group by adding it to the set, with its evidence in the
README, in one change. mabelguide-ps1 is the worked example.

- **A group covers what rests on its addresses**: a location, a phase split (a world map's
  submenus, a deployment screen) or a flag stays out with it. Leave the phase at what the backed
  reads say (a load, a cutscene), never at a stale field or a default like `in_stage`.
- **`inventory` is all or nothing**: emit it only when every group feeding it is tracked, or a
  `has` reads "not done" for an item never read; or emit it with the items of a group still off
  in `inventoryUnread` (sdk >= 0.5.12), which read unknown. Leave it out on loading and title
  screens too.
- **Tests decode with every group on** (a `decodeAll` helper): a test of what a decoder leaves
  out can't fail while the shipped set is empty. One test pins the shipped set and checks an
  untracked value is absent in a shipped poll; a table turns on each group **alone** and checks
  only its own values appear and `inventory` stays out; one checks the README has a row for each
  group still off. A group turned on needs its reads in `plugin/live.test.ts`'s fake memory too.
  A planned proof that fails leaves the group off: count the cases that disagree
  and write that down (mabelguide-ps3, mabelguide-ps1, 2026-12-23). Don't put a run off as a
  formality: five reads kept off as unproved in Chrono Cross and Final Fantasy Tactics were wrong
  (2026-12-24).
- **The README says so**: a `### Untracked` table, one `| \`group\` |` row per group still off with
  why and what run lifts it, and a `**Not tracked:**` bullet in `## Limitations`.
- **Ship untested with a caveat** (decided by the maintainer, 2026-12-16; `memory-offsets.md`):
  a group whose reads the decomp names unambiguously (a symbol, a passing `offsetof` probe, the
  code that sets the value) may ship on before any screen has shown it, when the maintainer would
  rather have it with a caveat than wait. Each such thing gets a line marked "(untested)" in the
  game README's `## Caveats` (before `## Limitations`, one line each, linking to it) and a test
  that requires the line (`plugin/caveats.test.ts` fails on a README with none, and on "(untested)" outside Caveats); it is never called verified. Write both as the read goes in: four games were sent back for it in
  one day (2026-12-31). Seen means the game changed it by itself, not
  that an order given out of turn did. The line comes off after a screen check, recorded in `## Verification`, in the same change. A lead or an ambiguous read stays off.
  mabelguide-gamecube's Wind Waker (`source.test.ts`, TWW-46) is the worked example.

Why: the mabelguide-ps1 v0.3.1 review (2026-12-14) found Chrono Trigger, Xenogears and Final Fantasy
Tactics shipping values read from a decomp or a guess with no run behind them.

**Reading:** read whole blocks (the save struct in one read) where the values sit together.
Sample with `seqlockSample(readFrameCounter, readPayload)` (from `@mabelguide/sdk/plugin`) so a
frame isn't half old and half new: it rereads until the game's frame counter is the same before
and after. A game without a frame counter you can read has nothing to sample against: read once
per poll. Numbers are explicit about width, sign and byte order (`readUInt16BE` for N64,
`readInt32LE` for PC).

## Pitfalls seen in real plugins: Memory addresses

- **One planned press after a shared save loads can give the change the route needs.** A save
  loaded and left alone rarely changes a counter. In Wind Waker a bomb held up (X) goes off and
  takes a quarter heart, and Y held then let go fires one arrow; both show on the HUD. Write the
  presses into the recipe before the run. A file select's emblems need reading: Wind Waker's
  Triforce badge beside a Quest Log marks a finished game, not the shards (its detail screen
  shows those).
- **A game's own scripts can name its flags.** Some discs ship their event scripts as plain text
  (Demon's Souls: `PS3_GAME/USRDIR/script/*.lua`). A boss's clear handler sets its flag
  (`SetEventFlag(<n>, true)`), and a shared function may count those flags (`GetBossFlagCount`):
  that's the game's own code naming each flag, the "code that sets it" of the ship-untested rule.
  Read them on the PC and commit the numbers only, never the script text, with a test gated on the
  script folder that checks the committed numbers against it (`data-licensing.md`: a table of what
  a flag means is checked against the player's files; mabelguide-ps3's `scripts.test.ts`, 2026-12-22). Search the disc's files for script folders before hunting flags by save diffs.
  Before trusting "the flag is the item's number", look for the same numbers in the scripts, and
  prove it by a pickup: Demon's Souls' flag was the placed object's number, not the item lot's.
  Trace every flag a run changes, not only the expected one: that is what showed the lot number
  was wrong. A flag can also be set though the game refused the item (too heavy to carry): say so
  in the README (2026-12-23).
- **An edited flag may not move the screen you picked.** Setting a boss's flag in a save didn't add
  a place to Demon's Souls' archstone list: that list waits on more than the flag. But the game
  reacted by itself on loading it, raising its own count of bosses beaten and setting the next
  flag. Read the whole flag block before and after an edit and look for the game's own changes;
  they're evidence even when the screen you planned to read stays the same (2026-12-22, run ccds3).
- **Round a float bound to the field's width.** The game's f32 2π (6.2831854…) is above the
  double `2 * Math.PI`, so a heading bound checked against the double refuses a value the game
  can hold: compare with `Math.fround(...)`.
- **Two cheat lists that disagree are not evidence.** Quest 64's element bytes are Fire, Earth,
  Water, Wind in one Action Replay list, and Fire, Water, Wind, Earth in another site's table.
  Leave the values unnamed and say what run would settle it. Count claims from the log, too:
  a README said a TAS "saw all seven" Kirby bases, but its watch log held six.
- **A second build with the same fields at a fixed shift gets its own source.** The sandbox picks
  the source whose `supportedBuildIds` has the build, so make the source a function of the
  delta (Star Fox 64: US 1.1 = US 1.0 + 0xA190), and add a test pinning each lead plus the delta
  to the decomp's own symbol. Give the extractor each build's ROM table offset, not one
  hard-coded.
