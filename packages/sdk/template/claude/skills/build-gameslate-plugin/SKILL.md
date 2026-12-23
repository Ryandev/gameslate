---
name: build-gameslate-plugin
description: Build a GameSlate plugin for a game, from choosing how to read its state through memory addresses, packs, asset extractors, tests and release. Use when adding a game, reading a new value from a game, or making a plugin's map assets.
---

# Building a GameSlate plugin

A plugin teaches GameSlate one or more games. It runs in GameSlate's sandbox (QuickJS: no files, no
network, no Node APIs) and gets only what the core hands it: a game's memory (`GameMemory`) for live
state (plus `memory.log?.(...)` for session-deduplicated diagnostic lines), and the player's own files (`InputFile`s) for assets. Work through the steps in order. Don't
skip verification: a wrong address that looks plausible is worse than no address.

## Before every release

1. **Review** everything since the last tag: `/review v<last>..HEAD` (`.claude/commands/review.md`;
   without slash commands, apply each `.claude/agents/review-*.md` yourself). Fix every high
   finding: committed game text, traced positions or table values, unknown shown as 0, an
   untraced address.
2. **`yarn audit:deps`**, and accept nothing without a reason and an expiry (§8).
3. **Pins traced**: every `image` build's `sha1` is from `gameslate drive sha1` (or a run's
   `run.json` `dataTrackSha1`), named in full in the game's README on a line saying so (§4, "Pin
   the build"; `plugin/pin-provenance.test.ts` checks the line).
4. **Labels match the evidence**: each build's `verification` is the run the README's
   `## Verification` names, as the console's row in `memory-offsets.md` requires (§7); nothing
   above `attract_only` for a console without a row.
5. **States within the bounds** (sdk ≥0.5.3): every fixture or golden state the tests decode
   passes `GameStateSchema`, and its JSON is at most a quarter of `STATE_LIMITS.stateJsonChars`
   (the core refuses a poll over the limit, it never cuts one down). A state near a bound is a
   question for the core, not a reason to trim what the player sees.
6. **Credits listed** (sdk ≥0.5.8, a core that takes them): `credits` in `plugin/manifest.json`
   names everyone whose work the plugin draws on, each `{ name, for, url? }`: the decomp or port
   its offsets and structs come from, the TAS movies its runs replay, the emulators it was checked
   in, the map, cheat-code and RAM-map sources its leads came from, and any asset or texture pack
   it reads. `url` is the project's own https page as a browser writes it (no `?`, `#` or port);
   `for` says what was used in a few words. Keep `THIRD_PARTY_NOTICES.md` for the licence texts:
   the card links it from the same dropdown.
7. **`minSdk` only when needed** (sdk ≥0.14.0, SETTINGS-69): set `minSdk` in
   `plugin/manifest.json` only for a feature the sdk README marks "requires `@gameslate/sdk`
   ^0.14.0" or later, to that version. Never set it to the sdk you build with: an older core
   would refuse a plugin that uses nothing new. A core older than 0.14.0 refuses a manifest with
   the key, so the schema refuses a `minSdk` below 0.14.0: older features need no `minSdk`.

## 1. Pick the state source

Decide before writing code, and write the decision in the README.

| The game is… | Read state from | Addresses come from |
|---|---|---|
| an open-source port (Ship of Harkinian, dsda-doom) | its process memory | `offsetof` / `sizeof` from its own headers, compiled for its ABI |
| a console game in an emulator (N64) | the emulated RAM (the core finds it; big-endian, KSEG0 `0x80…` addresses) | a decompilation built **byte-identical** to the player's ROM; else a TAS replay's snapshots against the screen (`memory-offsets.md`) |
| a console game in an emulator (PS1) | the emulated 2 MB RAM (the core's psx platform finds it by the boot EXE's code; **little-endian**, KSEG0 `0x80…` or KSEG1 `0xA0…` addresses) | a decomp building the boot EXE byte-identical (an `offsetof` probe for `mipsel`); else leads (GameShark, RA) checked against a TAS replay's snapshots in BizHawk where TASVideos has a movie for the build, an attract run's where it hasn't (`memory-offsets.md`, the PS1 row) |
| a console game in an emulator (GameCube) | MEM1's 24 MiB in RetroArch's Dolphin core (the core's gamecube platform finds it by Dolphin's shared-memory object; **big-endian**, cached `0x80…` addresses) | a dtk decomp's `symbols.txt` and an `offsetof` probe of its C++ headers for `powerpc-eabi`, confirmed on screen with shared saves (`memory-offsets.md`, the GameCube row; gameslate-gamecube's Wind Waker is the worked example) |
| a closed PC game | its process memory | leads (LiveSplit autosplitters, RetroAchievements code notes), verified live, read by signature (`memory.scan()`) |
| protected by anti-cheat (VAC, EAC) | **nothing** | don't: use its mods or console, or skip it |

## 2. Scaffold

```sh
yarn dlx -p @gameslate/sdk gameslate-plugin init my-plugin --id my-plugin --name "My Plugin"
```

Then `yarn install && yarn run check`. `check` runs the typecheck, the tests, the build and
`validate`, and it's what CI runs. Commit only through
`yarn check-and-commit -m "type(scope): description" <path>...`, which runs the check and commits
just those paths only when it exits 0: a commit chained with `;` after a check killed with 129
went in anyway (gameslate-n64, 2026-12-06). Two traps: when a parent folder has its own
`package.json`, give the new folder an empty `yarn.lock` before `yarn install`; and `init`'s
`git init` may name the branch `master`, so rename it (`git branch -M main`) before the first push
(gameslate-blasphemous, 2026-12-23). You get:

- `plugin/manifest.json`: the plugin's id, name, version, `sdkApi`, and `games[]`;
  `name` heads the plugin's card in Settings, so it's what the player knows it as: a console
  plugin names the console in full ("Nintendo 64", "PlayStation", "GameCube"), a game or port
  plugin names the game or port ("Doom", "Perfect Dark"). No bracketed note and no bare
  abbreviation: "N64 (emulator)" and "PlayStation (PS1)" were renamed (the maintainer,
  2026-12-14), and `plugin/manifest.test.ts` fails on either. How it's read (the engine, the
  emulator) goes in the README;
- `plugin/live.ts`: the plugin module, with its packs and memory sources. Put the decoder in
  `plugin/decode.ts` and the offsets in `plugin/offsets.ts`, both imported by `live.ts`. When a
  plugin supports multiple games (like `gameslate-n64`), give each game its own folder
  `plugin/<game-id>/` (`source.ts`, `pack.ts`, `addresses.ts`, `map.ts`, `assets.ts`, etc.) and
  keep only `manifest.json`, `live.ts`, `assets.ts` and shared helpers at `plugin/` root. The
  bundler follows the imports.
- optionally `plugin/assets.ts`: asset extractors (add `assets` to the manifest);
- `plugin/live.test.ts`: builds the plugin, loads it in the core's own sandbox, reads a fake
  memory, and runs the pack contract check (`checkCatalogue`). Keep it, with its 30 s timeout:
  a bundle and a sandbox start take seconds in a full check on a loaded machine, past vitest's
  5 s default (`testing.md`, "Time under load").
- Tests sit beside the code they test (`plugin/<game-id>/source.ts` → `source.test.ts`), never in
  a separate `test/` folder. The bundle takes only what `live.ts` and `assets.ts` import, so tests
  and test helpers in `plugin/` never ship.
- `tools/check-and-commit.mjs` (the `check-and-commit` script) and its test,
  `plugin/check-and-commit.test.ts`: copies of the core's, kept as they are;
- `eslint.config.mjs`, `tools/lint-caps.mjs` and `lint-caps.json`: the core's type-safety rules
  (no `any`, no `as` outside tests, no `!`, exhaustive switches) and its ratchet. `check` runs
  `yarn lint:caps`, which lints the tracked files and fails when a top folder's errors or warnings
  rise above its cap; a new scaffold is at 0/0, so keep it there. After fixing warnings, `yarn
  lint:caps --update` lowers the caps; commit `lint-caps.json` with the fix. Caps never rise. A
  cast goes away through a zod parse or a type guard, never through a different cast. Why: until
  2026-12-11 the template had no lint, and a plugin scaffolded from it shipped `as` casts the
  core refuses;
- CI (`yarn install --immutable`, then `yarn run check`; the release workflow runs the whole
  check before it publishes), and `.claude/skills/`: this skill and `verify-gameslate-plugin`;
- `.claude/rules/`: the core's rules a plugin repo needs (data licensing, memory offsets, fail
  loud, testing, TypeScript), word for word; the core's template test holds them to the core's,
  and `yarn plugins:claude --write` in the core brings an existing repo's copies up to date;
- `.githooks/pre-commit`, which `postinstall` points git at: a plain `git commit` runs the full
  check (unless `check-and-commit` just checked that exact tree) and refuses `.env` files and
  token-shaped strings;
- `plugin/README.md`: the example game's support README, commented as the worked example (§7),
  and the top `README.md`'s support table, which `yarn support` (the last step of `check`)
  checks against the built code;
- `plugin/assets.ts` and `plugin/assets.sandbox.test.ts`: an example extractor and its test in
  the core's asset sandbox, on files the test writes;
- the tests every plugin keeps: `theme.test.ts` (§5, item 20), `manifest.test.ts`,
  `notices.test.ts` (every `/*! Derived from` file is named in `THIRD_PARTY_NOTICES.md`),
  `env-example.test.ts` (every variable the code reads is in `.env.local.example`),
  `machine-paths.test.ts`, `pin-categories.test.ts`, `sandbox-globals.test.ts` (no
  `TextDecoder` in what `live.ts` and `assets.ts` reach), `decomp-search.test.ts`,
  `tracked-documents.test.ts`, `spec-trace.test.ts` with `docs/specs/README.md`, and
  `tools/verify-specs.test.ts` with `verify/README.md`;
- `.env.local.example` and `tools/local-env.mjs` (the core's, unchanged): machine settings come
  from the environment or the git-ignored `.env.local`, never a default in tracked code. Name a
  player's file `<GAME>_ROM` (a ROM, an executable, an archive) and a snapshot folder
  `<GAME>_SNAPSHOTS` (a TAS or attract series), list each in the example with a made-up path, and
  gate the test that reads it on it. gameslate-n64's tests read about 40 such variables while its
  README named 8 (2026-12-12).

Each manifest game has:

- `id`, `title`, and optional `aliases` (short names a player may type);
- optional `inputs[]`, only for asset extractors: a `label`, the `folders` under `~` where the
  player's files usually are, and `subfolders` whose files count too, such as a port's `mods/`.
  Mark a location `partial: true` when it builds only some of the game's assets: a complete
  build from any other location drops what it didn't build, so a cartridge source that makes
  only icons would wipe the maps a port's archive made (caught in review, 2026-12-10).
  Only game folders may be offered (SETTINGS-40..43 in the core, #17, sdk 0.4.9): a game's
  folder in a Steam library (`<library>/steamapps/common/<game>`), ChimeraOS content
  (`~/.local/share/chimera/content`), or a folder under `~/Games`, `~/ROMs`, `~/roms`,
  `~/Emulation` or `~/retrodeck`, with no hidden folder below those. The manifest schema refuses
  anything else, and the core refuses the plugin at install and at every load when a folder
  leads (through a link) to the home folder, Steam's `userdata` or `config`, keys and keyrings,
  a browser profile, GameSlate's own folders, or a Wine/Proton prefix's `drive_c/users` or
  `drive_c/Program Files…/Steam` (so name a game's folder inside a Lutris prefix, never the
  prefix). A folder that leads elsewhere (an SD card) is only left out of the build folders. An emulator's own config folder
  (`~/.config/retroarch`, a flatpak's `~/.var/app/...`) isn't offered either: one may hold
  logins, so a plugin that needs a file from one asks the core for a narrower rule first.
  Every game your assets module extracts needs them: the app offers Build only for a game with
  input folders. Super Mario 64, Diddy Kong Racing, Banjo-Kazooie, Conker and Donkey Kong 64 had
  extractors but no inputs, so players couldn't build their maps (2026-12-06). The template's
  `plugin/manifest.test.ts` walks `assets.extractors` and catches it.
  Give an input the file types it takes (`extensions`, sdk 0.4.3; a core older than that refuses
  the key): a folder holding none of them (an emulator front-end's placeholder folder) isn't
  offered while another folder holds some, and only a location that declares them gets files
  over 4 GiB (up to 64 GiB: a port's HD texture pack; a 22.6 GiB pack refused a whole Majora's
  Mask build, 2026-12-16). List every type the extractor reads, its settings file too
  (`.json`): an undeclared type never reaches it. Read each file once per sandbox and keep what
  you parse: a sandbox reads a file at most 3 times its size plus 64 MB (SETTINGS-64). Per
  console:

  | Console | Folders | `extensions` |
  |---|---|---|
  | N64 | gameslate-n64's list: `~/ROMs/n64`, `~/roms/n64`, `~/Emulation/roms/n64`, `~/retrodeck/roms/n64`, `~/.local/share/chimera/content/n64` (ChimeraOS) | `['.z64', '.v64', '.n64']` |
  | Dreamcast | gameslate-dreamcast's list: `~/.local/share/chimera/content/dreamcast` (ChimeraOS), `~/ROMs/dc`, `~/roms/dc`, `~/Emulation/roms/dc`, their `dreamcast` spellings, `~/retrodeck/roms/dreamcast` | `['.gdi', '.bin', '.raw']`: the `.gdi` and its tracks, matched to it by name in its own folder. A disc kept in a folder of its own (the usual way: every disc's tracks share their names) isn't offered yet (core #135): say so in Limitations |
  | PS1 | the same front-ends' PS1 folders; check ChimeraOS's PS1 content folder's name on the PC before shipping it (no plugin lists one yet) | the types your extractor reads (a `.bin` track, an `.iso`, a `.cue` it follows to its track) |

  Since sdk 0.15.0 a location may say exactly which files it reads, `files` (`*.z64`,
  `shipofharkinian.json`, `mods/*.o2r`: one folder level, `*` the only wildcard), in place of
  `subfolders` and `extensions`. The player is shown these lines before a build reads anything
  (FILES-06..09, decided by the maintainer 2026-12-17, #38: "the plugin should declare which
  files it will read"), so name the narrowest set the extractor needs: a settings file by its
  name, never `*.json` or `*`. A manifest using `files` declares `minSdk: "0.15.0"`; wait to
  switch until a GameSlate with sdk 0.15.0 has shipped to the players.

  What the player allowed is kept as folder-and-pattern pairs, compared word for word
  (FILES-10). A release that adds a folder or a pattern, or rewrites one (`*.json` to
  `shipofharkinian.json`, `mods/*.otr` to `mods/*.o2r`), holds every player's automatic update
  until they allow it, and its next build asks again. Moving to `files` keeps the pairs a
  location already makes when it writes the same patterns: `extensions: ['.z64']` is `*.z64`,
  `subfolders: ['mods']` with it adds `mods/*.z64`, and none at all is `*`.

  `extensions` is what your extractor reads, not what launches the game: the core identifies a
  running PS1 game from the disc image on the emulator's command line (`.cue`, `.m3u`, `.bin`,
  `.img`, `.iso`), a separate list.

The build fills in the code files' hashes. Never edit those by hand.

**Against an unreleased SDK** (you're changing the SDK too): `yarn pack` in the SDK, then depend
on the tarball (`"@gameslate/sdk": "file:../gameslate-sdk.tgz"`). With Yarn's PnP, `link:` skips
the SDK's own dependencies and type-checks its sources, so don't use it.

## 3. The pack: what the game means

Write the decoder against **fixtures first**: raw snapshots you captured, turned into `GameState`.
The catalogue (items, missions, counters, collectibles, reference) and its conditions are data. One
evaluator in the SDK decides "done", "collected" and "available". Rules:

- Every condition references ids that exist. `checkCatalogue(pack.catalogue)` checks it, and the
  template's test already calls it.
- Every poll returns a whole `GameState`: `phase`, `provenance` (`{ source: 'ram', asOf, frame }`),
  `locationId`, `position` (or `null`), `objectives`, `flags`, `enemies`. Add `inventory`,
  `counters`, `difficulty` and `variant` as needed. The core validates every state against
  `GameStateSchema` and drops one that fails.
- **Unknown is not false.** A value you can't read is "untracked", never "missing": leave the
  counter out of `counters` rather than reporting 0, and leave `inventory` out (not `[]`) where
  the list isn't read: at menus, on a load, before a file is chosen (sdk >= 0.3.35). Then `{ has }`
  reads unknown and a slot grid shows "Not tracked"; `[]` draws every slot missing. Read
  `state.inventory` in your own code as possibly absent (`state.inventory?.includes(id)`), and
  don't turn absent into "holds nothing" there either (sixteen n64 packs sent `[]` at menus until
  2026-12-06, and twelve that read no item list at all sent it in every state: a pack with no
  item list leaves the key out everywhere). Pin "left out" in a test
  with `expect(state).not.toHaveProperty('inventory')`: `toEqual` passes an absent key against
  `inventory: undefined`, and `toMatchObject({ inventory: undefined })` fails on an absent key, so
  neither says what you mean. Leaving `inventory` out needs a core on sdk >= 0.3.35,
  deployed together: an older core rejects the state (its sandbox parses it with
  `GameStateSchema`), so pin the plugin only in a core that has the change.
- Give counters a `role` (`health`, `magic`, `armor`, `keys`) so shared UI finds them.
- Use `format: 'percent'` with a `max` for meters. A chip's `{counter:id}` fills it as the card
  shows it (`25%`, sdk >= 0.3.35), so don't write the raw value or your own `%` around it. A
  percentage the game shows with a decimal takes `decimals` (sdk 0.7.0): Symphony of the Night's
  200.6% is a value of 2006, a `max` of 1000 and `decimals: 1`. The value is the game's own count
  of tenths, cut as the game cuts it (30 rooms are 31 tenths, 3.1%; `toFixed` on 3.18 says 3.2), and
  your strip and AI facts draw it through `getCounterView`, never their own `toFixed`. The counter
  row draws it as its card does from ITEMS-38 (a core before then shows the raw 2006 there).
- Use `format: 'duration'` for times kept in milliseconds (shown as 1'23"456), give an item
  `count` (a counter id) when the player holds several, and set `hideMissing` on a `counters`
  layout whose counters exist only in some modes (Dr. Mario's other bottles). Needs sdk 0.3.13.
- The Inventory panel's top row of key and token counts is the catalogue's `counterRow` (sdk
  0.3.36): `count` cells name a counter, `held` cells a condition (a boss key's flag), shown
  Yes / No (sdk 0.3.38; a dash before). Nothing shows there unless the pack declares it.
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
  or tiers requires `@gameslate/sdk` ^0.5.16. A `ui.timelines` entry takes the same `where`,
  `needsText` and `reward`, drawn before its `detail` (MISSIONS-22): never `detail: "${reward}.
  ${summary}"` (the Bombers' Notebook until sdk 0.5.17); a plugin using them requires
  `@gameslate/sdk` ^0.5.17.
  A catalogue mission takes them too (MISSIONS-23, sdk 0.5.18): its place goes in `where`
  (the older `location` is drawn as Where only when `where` is absent, and was drawn nowhere
  before 0.5.18, so a mission naming both is refused), its reward in `reward`, never run into
  `detail`. A Ref entry that isn't a catalogue item (Gold Skulltulas, Pieces of Heart) names
  its picture as `icon` (QUEST-08); an `item`'s picture wins over it. A plugin using either
  requires `@gameslate/sdk` ^0.5.18: the schemas are strict, so an older core refuses its packs.
  A row with none of them shows nothing when opened, which the maintainer called
  unhelpful (The Wind Waker's figurines, 2026-12-15), so give every row its where. Pieces of Heart and other "where is it" sets follow Ocarina of Time:
  a checklist opened from their counter, each entry with its place, needs and map pin.
  **Every progress count opens what's left** (design rule 12, sdk 0.8.0): a counter Items draws
  with a maximum (rooms, relics, enemies, spells) opens a checklist, by a set's `counter` or its
  own `opens: { checklist }` (several counts may open one list); a quantity held (hearts, ammo,
  money, a level) says `amount: true`. `progressCountProblems` lists the rest: a warning in
  `validate`, and the pack test asserts none. A list of hundreds (a castle's rooms) sets
  `rows: 'left'` (only what's left is listed, and below level 3 what's kept back is one count);
  a row that joins the list later (a second castle's rooms) takes `when` (ITEMS-41 to ITEMS-44).
  **Building the list checks the maximum.** Take the whole from the code that computes the
  game's own percentage, or fills its menu, never from a table's length: Vagrant Story's 409
  rooms were 361 (its completion mask) and its 80 spells 50 (the menus' four class lists), and
  Final Fantasy Tactics' 20 jobs 19 for Ramza (men can't be Dancers), so three lists could never
  have been finished (gameslate-ps1, 2026-12-23). A count of who is with you now (guests in a
  roster slot) is an `amount`, not progress: the save doesn't say who has ever joined. Where the
  game hands a thing out at random, no row can name its source: say what gives one at random, and
  check a hint that does name one against the reward code (two Sound Novels named bar jobs that
  don't give them).
  **A scan made once per level is marked done only after every read succeeded**, and the last
  level's data is cleared first; test it with one failed read of each table. Send no flag or list
  read from a level's tables while its clock is 0: they may still be empty (on Doom's engine for
  about 0.2 s, 2026-12-23), and a test on a real engine waits for the clock too. Before inferring
  a state from something absent, look for the engine's own copy of the original value: a Doom
  line's side keeps the texture it loaded with, so a switch pressed before GameSlate attached
  still reads as used (gameslate-idtech1 0.10.14).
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
  cell, so the Local map marks the very cell the game counts (gameslate-ps1's SotN rooms).
  Rows built from the player's files go in a `localSource` file the asset code writes. An enemy
  list is the `actorNotes` file with each actor's `name` and the game's own record of meeting it
  (`seenWhen`), drawn as a Ref section by `actorNotes.reference` (QUEST-09, QUEST-10).
  A game that keeps no record of meeting an enemy (Doom) leaves `seenWhen` out, so the list
  waits for the Everything level: never make one up from a session's sightings. Where the game's
  own manual lists every enemy, set `namesSafe` on `actorNotes.reference` (sdk 0.22.0, QUEST-14):
  the list names them at every level and only `where` (places, lines up to 400 characters, drawn
  first) waits behind a Reveal; a `tip` (a sentence, drawn last) is no spoiler. Put neither in
  `stats` (80 characters, drawn before Drops). A Where line that starts with its group
  ("Not on skill 3: MAP02") counts that label in its 400: budget the text after it, as
  gameslate-idtech1's `levelsText` does, or the core refuses the whole file. A golden hash of
  the extractor's outputs (gameslate-idtech1's `yarn golden`) runs in CI and the release run, not
  in `yarn run check`: run it before releasing a change to what the asset code writes, or the
  release fails (idtech1 0.10.6, 2026-12-21). Where the same
  engine's games name their enemies differently (Freedoom renames every Doom monster), one table
  names them for both the live dots and the asset code, picked by the same input (the IWAD's file
  name on the command line and in the WAD list), with a test gated on the free game's files that
  checks the table against the game's own strings (its DEHACKED cast names) (gameslate-idtech1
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
  Freedoom's skills labelled with Doom's names (gameslate-idtech1#17). A changed id reaches the
  core's copies too: the demo's frame (`tools/demo-frame-*.mjs`) and a committed fixture built by
  the pack (`tools/fixtures/doom-freedoom`, which DEMO-07 compares) change in the pin's commit.
  The free game's test strips its own names before looking for the other's, in any case
  ("Pump-action Shotgun" holds "Shotgun"), and skips ids (`shotgun_zombie`) (gameslate-idtech1
  `names.ts`, DOOM-18).
  Where the game names no enemies anywhere on the disc (only a set editor's internal names, which
  stay uncommitted), key a committed table of guide names by each kind's code address (its step
  or create routine, a fact), and look each placed kind up through the act's own object list; a
  stage module's address is that stage's only, as the same address in another module is
  something else (gameslate-dreamcast's `enemies.ts`, SA-09). A tip there is written from what
  the player sees, never reworded from the decomp's comment on the enemy: two such tips shared
  six or more words with the headers, and `gameslate-plugin overlap` against them caught it. A
  place list longer than one fact's 80 characters takes a different label per row ("Where",
  "Also in"): the core keys a card's rows by label.
  Give each actor its `picture` (sdk 0.9.0, QUEST-11): an `image` output of `purpose: 'actor'`
  the same asset builds, which its Ref row and its card show; a live dot's name note can name the
  first list entry's picture. **Before rebuilding an enemy from its sprite and animation tables,
  read how the game's own bestiary screen draws it:** Symphony of the Night's Librarian loads a
  ready-made 96 x 112 page per list entry (`LoadMonsterLibrarianPreview`, `BIN/MONSTER.BIN`, 15-bit
  colour), so 146 pictures, bosses and palette swaps included, came from one file with no sprite
  assembly (gameslate-ps1 SOTN-24). Clear only the black joined to the page's edge, never every
  black pixel (outlines are black too), and crop to what's left so a 40 px row thumbnail shows
  the enemy, not its frame.
  A row's `pinId` and `collectedBy` come from the same function the map's pin builder uses
  (gameslate-gamecube's `pin-ids.ts`), and a gated test on the player's files checks each row's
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
  one guessed. Test a row a branch: none, one, all (gameslate-gamecube `great-fairies.ts`,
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
    add-ons beside it: gameslate-idtech1 reads IWADs only, so a PWAD can't redraw the game's
    pictures. A sprite one edition lacks is an expected gap the asset list's notes explain, not a
    build failure (Doom's Super Shotgun without Doom II).
  - **Test every icon name against the game's own table.** Keep a pack test that every icon its
    items, counters and sets name is in that game's icon table: Majora's Mask's Wallet and Bomb
    Bag named Ocarina-only icons and nothing caught it (gameslate-shipofharkinian `b02a7f4`,
    MM-12).
  - **Read the HUD's palette code before writing "one picture for all" or "untinted".**
    Banjo-Kazooie's `jinjoscore.c` builds a separate palette per Jinjo, so one picture would draw
    every Jinjo the same colour (gameslate-n64 `932e1cd`).
- Show each count once on the Inventory tab. The vitals bar already draws the health and magic
  counters, so a `counters` layout leaves them out; a counter goes in the counter row or a
  layout, not both; and no count card sits over a slot grid of the same things (a "Triforce 3"
  card over the eight shard slots, which count themselves). `validate` warns on the first two
  (sdk 0.5.13, ITEMS-26); the third only a look at the panel finds. Why: The Wind Waker showed its
  Triforce three times (a card, the grid, a checklist of "First shard" names behind the card)
  and its hearts and magic twice, and 22 other packs repeated a count (2026-12-15).
- A counter's `display` text is what the player reads: say "None" for a tier the player hasn't
  got (the state says so), never a bare dash, which reads as "not read". An unread counter shows
  "Not tracked" by itself (sdk 0.3.38).
- The status strip (`ui.statusStrip`): put the spelled-out text in `detail` ("Kills 3/24 ·
  Items 1/12") and, when it's too long for a phone, the shorthand in `detailShort` ("K 3/24 ·
  I 1/12"); the strip shows the shorthand under 440 px wide (sdk 0.3.38). `detailShort` without
  `detail` is refused. An older core drops `detailShort` and shows `detail` everywhere.
- An objective a held item completes goes in the registry objective's `completedByItems` (or a
  flag's in `completedByFlags`), not in the decoder's `objectives`: the sdk then reads it as
  unknown while the inventory is unread (the title), and not at all in a shuffled variant.
  Report in `objectives` only what the game itself records.
  An objective ticked by flags reads unknown (not "not done") on a map whose flags aren't streamed,
  so stream a map's flags only while it is the current one. `completedBy` takes any condition
  (`{ all: [{ flag }, { counter, gte }] }`) and `detail` is a sentence under the label; both need
  `minSdk` 0.21.0.

**What to put in a pack** (Mario Kart 64 and Star Fox 64 in gameslate-n64 are worked examples):

- **Inventory:** what the player holds or chose (driver, held item), as `slotGrid`s; the run's
  numbers (place, lap, time, shields) as `counters` layouts. A grid of choices with one current
  (the golfer on the tee, the pilot racing) is `pick: 'one'` (sdk 0.4.4): no "1/18" count, the
  others drawn plain in full colour rather than greyed as missing, the chosen one marked. Use it
  wherever the slots are a roster, not a collection (the core's ITEMS-19, the maintainer,
  2026-12-11). Items that replace each other in one place of the menu are one
  `{ chain: [...] }` slot (sdk 0.5.12, ITEMS-23). A shield or HP gets `role: 'health'`
  and `max` naming another counter when its maximum changes (`shieldMax`).
- **Missions from the save:** one per thing the save records (a cup's trophy per class, a planet's
  medal), with steps for each tier, and `availableWhen` for what the game unlocks later (Extra
  after a 150cc gold in every cup, read from the unlock function, not a wiki).
- **Missions from live play:** a level's target while flying it (`availableWhen: { at }`,
  `progress: { counter, target }`, steps per requirement).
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
- **Mark spoilers (sdk 0.6.0).** The player picks one spoiler level per game in the core
  (design rule 11): "Only what I've found", "What's left, not what it is" (the default) or
  "Everything", and every page, the map and the chat draw by it. Found and reached things are
  always drawn. What the pack adds:
  - `revealWhen` on anything whose name alone gives the game away before the player meets it:
    a boss's mission, a late chapter, a song or pearl in Ref, a figurine, a layout or counter
    that names a late collection (a Triforce grid, a Pearls counter). Use the game's own "met"
    or "seen" flag, not "beaten". While it doesn't hold, level 2 draws a "?" with a Reveal
    button and level 1 leaves it out.
    A boss the game keeps no "met" flag for waits on its own clear flag, not on its country's or
    chapter's opening, which names it before the player meets it: the "?" and its Reveal serve
    the player stuck in the fight (gameslate-xbox360 SU-22, 2026-12-21).
  - A pin's `area` (the location id it is in or leads to): its label is held back until the
    player has been there. `contextRevealWhen` holds back what a chest holds apart from the pin.
    `storyLayer` on a pin, matched by a pin rule's `match.storyLayer` with `hiddenWhen` on the
    pack's live read of the layer, shows only the current layer's characters.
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
    appear in always-shown text before their reveal (gameslate-gamecube's TWW-48 in
    `plugin/wind-waker/guide.test.ts` is the worked example). Names match whatever their
    leading "The", "A" or "An" (sdk 0.7.4, SPOILERS-28): a heading "Tower of the Gods" names
    the gated chapter "The Tower of the Gods", so dropping the article doesn't hide a name of
    two words or more.
  - **A step that repeats its quest's title is flagged unless it carries the same reveal.**
    `spoilerProblems` reads a walkthrough step as drawn under its chapter's and its own
    `revealWhen`, so "Beat Volvagia" under an ungated chapter names the gated "Beat Volvagia"
    mission. Give each step its place's reveal (the condition its mission or chapter carries),
    or word it by the place ("Climb to the volcano's peak") (gameslate-ps1 `abe1473`, 2026-12-16).
  - **A progress counter at 1 reads the quest reached.** `getMissionReach` takes progress above
    nought as a sign the quest has begun, and a reached quest is drawn whatever its
    `revealWhen`. A counter that fills before the quest starts (Wind Waker's pearls, before the
    Master Sword quest) shows it early: give the quest its real start as `availableWhen`, which
    keeps it out until it holds (SPOILERS-23; gameslate-gamecube `2318b9d`, 2026-12-16).
  - **A heading that is itself the spoiler gets the section's own reveal.** A Missions section's
    heading is drawn whatever its quests gate, so a heading naming a late place or twist ("Tower
    of the Gods") takes `missionSections: [{ section, revealWhen }]` (sdk 0.7.6, SPOILERS-29; the
    note is optional beside it). Below level 3 the whole section, counts included, stays out
    until it holds, and `spoilerProblems` reads the heading, note and the section's quest titles
    as drawn under it. Give the section the condition of the thing its heading names (the gated
    chapter's), and its quests the same as `availableWhen` where their progress would read them
    reached early (gameslate-gamecube, 2026-12-17). The held-back heading and its quests' titles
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
    heading needs a reviewer (gameslate-ps1 SOTN-02, 2026-12-22).
- **Reference and chips:** tables the game's code defines (cups, points, routes), in your own
  words; chips that ask about the current location.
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
    the catalogue's short steps from it, and run `gameslate-plugin overlap` on both.
  - Gather sources from at least three independent sites (`private/<game>/sources/<site>/`
    or `<site>-<page>.txt`): `gameslate-plugin overlap` fails with fewer. Why: on 2026-12-15
    The Wind Waker's guide was written from 113 pages of one wiki, and a fact the review
    doubted had nothing to be checked against.
    `overlap` matches six words exactly, so a source's sentence with one word swapped ("Wait
    until his claws stop moving", from "Wait until Nipper's claws stop moving") passes it, and an
    OCR'd guide's misread letters hide a match too. Reword a tip until its sentence is your own,
    not until the check goes quiet (Banjo-Kazooie's data-licensing review found six such lines,
    2026-12-21). A booklet's short captions (a character's line beside their picture) are where
    the OCR misreads most ("fo" for "to"), so a copied run there passes `overlap`: read them
    against your text by eye (Paper Mario's Twink line, 2026-12-21).
  - **Read which release a guide walks before counting it.** A guide site files a guide under
    every platform the game came out on, so its page title doesn't say which release it covers;
    the guide's own notes do. Sonic Unleashed's three GameFAQs walkthroughs, filed under
    PlayStation 3, all cover the Wii and PS2 release, whose stages, fights and enemies differ
    from the Xbox 360's. A fact the releases share (a boss's name, country and who fights it)
    counts where a source on the pack's own release agrees; a tip or a first appearance doesn't
    (gameslate-xbox360 SU-22, 2026-12-21).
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
    with Wikipedia (gameslate-n64, 2026-12-21).
  - **Read which version a source covers before counting it.** A game released twice (Sonic
    Unleashed on Xbox 360 and PS3, and a different game of the same name on Wii and PS2) has
    guides of each: all three saved GameFAQs walkthroughs were the Wii's, so they back the shared
    story but never a button or a stage list. The header names the platform ("Platform: Wii").
    A wiki draws its controls table's buttons as pictures, so its saved `.txt` has empty cells:
    read the `.htm`'s `<img alt>` (StrategyWiki's "A button", the Sonic Wiki Zone's "XboxA"). A
    scanned manual's OCR turns the PlayStation's face buttons into `@`, `®` and `©`: tell them
    apart by the moves that share a sign, and count a row as agreeing only where the sign is
    legible. A control the sources don't name alike three ways is left out of the pack's
    controls text and named in the README's Limitations (gameslate-xbox360's How to Play, SU-21,
    2026-12-21).
  - **A manual's story can open by the game's own progress flags.** With no walkthrough to
    reach, gate each part of The Story So Far, and the people and enemies first met in it, on the
    flag the game sets when that part opens (Sonic Unleashed: each country's open-on-the-globe
    flag, the last battle on the final boss's clear), and test a save just past each flag: its
    part opens, the next stays back (gameslate-xbox360 `manual.ts`, SU-19). Where the sources
    disagree on the order parts open in, each part's text stands alone: no "with the professor
    free" in a part that may open before the rescue. Pin each person's first part in the test as
    a literal, not through the lookup the code makes.
    A part whose own flag the pack hasn't seen set in a run (a note door, a final door) opens on
    `all` of that flag and a proven one before it (every world's entrance): a misread bit can
    then only hold the part back, never tell it early; a person first met behind such a flag
    waits for the next proven one (Banjo-Kazooie's Brentilda, past the first note door, waits
    for Treasure Trove Cove's entrance beyond it). Title a gated person "Name, the description"
    ("Chimpy, the monkey") where the bare name is an always-drawn mission title, or
    `spoilerProblems` flags the mission (gameslate-n64 `manual.ts`, BKREF-02, BKREF-03). Then
    test always-shown text by each gated entry's own name (the title before the comma), less the
    names the pack draws at every level anyway (item labels, counters, mission titles): a test
    by full title passed "Mumbo's spells" and a bare "Snacker" (BKREF-05, the test-quality lens).
  - **A game with one story-progress value gates on its named values.** Where the decomp keeps
    the story as one counter (Paper Mario's `StoryProgress` byte), each part opens at its
    chapter's first value, a partner at the value named for their joining (taken with their
    party slot, unproven), a boss at its `DEFEATED_` value and a freed helper at the chapter's
    rescue value: add the names to the addresses spec's `constants` and regenerate, never type
    the numbers, and write them out as literals in the test (gameslate-n64 `paper-mario-64/manual.ts`,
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
    gated text too: the last part opens before the fight (gameslate-n64
    `donkey-kong-64/manual.ts`, DK64-02, DK64-05). A booklet's level pages are prose like its
    Story: parts written from them kept their order and adjectives ("grimy", "rusty", "edge
    round") at 0 `overlap` runs, so give the writer facts per level, not the page.
  - **With no proven flag, a part waits for the Reveal.** A part whose flag no run has proved
    (an evidence group still off) is gated on that flag anyway: left out of the state, it reads
    unknown, so the part stays a "?" until the player reveals it, and opens by itself once a run
    lifts the group. Test both: the shipped state (flags absent) holds it back, a state with the
    flags read opens it just past its flag. A game whose arcs run in any order and whose sources
    don't agree three ways on which quest opens each arc may hold them all on the final story's
    own quest while it is unread (Legend of Mana, gameslate-ps1 `manual.ts`, LOM-02), but that
    gate would open unplayed arcs once read: add a test that fails when the group is lifted
    while the arcs share one gate. The people the game's own manual
    introduces are safe to name from the start, at the manual's depth: their twists go in the
    gated parts, and a test of always-shown text against a twist-word list keeps them there.
  - **A door's or key's flag no run has seen set goes with what the door asks.** Where a part
    opens on a save bit read from the decomp's constants but never seen set, take it with a
    proven value the bit can't be set without (Super Mario 64: each star door's bit with the
    stars that door asks, `savedStars`, read in a run), so a misread bit opens a part only for a
    player who already holds those stars; test each part opening alone just past its gate, and
    staying back with its bit but one star fewer, and with the stars but no bit
    (gameslate-n64 `plugin/super-mario-64/manual.ts`, SM64REF-02).
  - **A booklet's prologue can be wrong about the game; the pack's own data can't be.** Super
    Mario 64's booklet says the Toads are missing, and three sources repeat the prologue, but the
    castle is full of Toads and the pack pins the ones that give stars. Before the manual says
    who is gone or where something is, check it against the pack's own pins and catalogue.
  - **A character named inside an always-drawn heading is titled apart.** A course heading "Big
    Boo's Haunt" names a gated "Big Boo", and `spoilerProblems` flags it though the name is no
    secret: title the entry "Big Boo, the ghost of the house" (or "Boos", "Whomps"). The
    reveal-word test that skips names drawn anyway pins the skipped list as a literal, so a new
    label can't quietly drop a gated name from the check (gameslate-n64 SM64REF-05).
  - **Test the manual over a playthrough, not one list.** Build the saves a step at a time
    (each the last plus one item, pearl or boss bit, decoded from fake memory as the live pack
    reads it), pin which part each step opens and the step each person is first named at, then
    assert at every step that no entry shown names a person, enemy or twist whose own gate isn't
    met there (gameslate-gamecube `guide/manual.test.ts`, TWW-54). It catches a boss tip naming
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
    shared runs of six words; run `gameslate-plugin overlap <sourcesDir> <files> --paraphrase`
    too: it lists each sentence of ours with 0.6+ of its content words (4+) in one source
    sentence, beside that sentence, for you to read. It is noisy and never fails, so it points
    at what to read and clears nothing. A retelling that keeps the booklet's order, images and one fact per
    sentence passes it with none and is still the booklet's text. Write a Backstory from the
    facts alone, with the booklet shut: a new order, your own pictures, none of its turns of
    phrase ("the dark one", "golden power"). The same goes for a control hint cut from the
    booklet's page ("sail with the wind behind you"). Why: The Wind Waker's first Backstory
    passed `overlap` at 0 runs and the data-licensing lens still found it the booklet's prologue
    sentence by sentence (gameslate-gamecube, 2026-12-21). A translation passes both checks at
    0 too, as they compare words in one language: Vagrant Story's first story parts were the
    Japanese Wikipedia's plot rendered into English clause by clause, in its order and with its
    images, and only the data-licensing lens caught them (gameslate-ps1, 2026-12-22). Take
    only facts from a source in another language, and write each part as a recap of where
    things stand, not as the article's run of events. Synonyms hide an English source's frame
    the same way: the rewrite still followed the English article's sentences ("escapes with his
    accomplice Hardin … leaving" became "slipped out with his lieutenant Hardin … leaving") and a
    guide's bios, field by field. After `overlap`, read each story sentence beside the article's
    plot and the guide's bios, and recast any that keep their who-with-whom order. Characters written from a booklet's
    blurbs go the same way ("not a Belmont by blood"): give the writer a list of facts per
    person (gameslate-ps1 SOTN-44).
    Per-character plot sections are the trap's commonest shape: Japanese Wikipedia's ストーリー
    entries and Italian Wikipedia's Trama per character are each a ready-made "start of the
    story" part, and Sonic Adventure's first draft rendered them clause by clause ("lives alone
    … bored … a bird crashes into her"; "one night Froggy grew a tail, swallowed the lucky stone
    … ran off") while passing `overlap` at 0 (gameslate-dreamcast SA-15, 2026-12-22). Read
    every `*-start` part beside that wiki's entry for the character, and keep to one state
    sentence plus at most one fact where a source tells the part as a run of events.
  - **A part shows from its stage's clear until the next one, scenes and all.** Write what
    still holds through the scenes that follow the clear: Sonic Adventure's Casinopolis part
    said Sonic "holds" two emeralds that the next scene's sleeping gas takes, so it was wrong
    for nearly all the time it showed. And a part never tells another story's ending, even a
    scene its own character sees ("Big has Froggy back", in Sonic's story; SA-19).
  - **A new README Caveat changes the pack's README tests.** A pack whose test counts its
    Caveats (gameslate-dreamcast SA-03) fails on the bullet a manual adds: run the whole pack's
    tests, not only the manual's, before the lenses.
  - **Where guides print the face buttons differently, the decomp's button settings decide.**
    Symphony of the Night's 1997 official guide and Prima's give the hands the other way round
    from the manual's legible scan; the game's own Button settings strings (`config_us.h`'s
    `g_MenuStr` "Right hand", "Left hand", "Jump" .. "Bat") in the order `g_ButtonMask` lists
    Square, Circle, Cross, Triangle, R2, L1, R1 settled it, as a third source beside the manual
    and a guide (gameslate-ps1 SOTN-45, 2026-12-21).
  - **Title a How to Play entry gated on its relic by the act, not the form or the relic.**
    "Bat form" and "With the Soul of Bat" both failed `spoilerProblems`: the pack's ungated spell
    and gate text says "Bat form", and the relic's walkthrough step is gated on its zone, which
    `has(relic)` doesn't imply. "Flying as a bat" names neither (gameslate-ps1 SOTN-45); or,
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
    Wikipedia's other languages are other writers but one site to `gameslate-plugin overlap`;
    the Japanese article often has the most story (facts only: a translation is still its text), with the Japanese names (Larc's master), so
    write around a name the English sources don't share.
    Wikidot wikis answer a script with plain pages too (Demon's Souls' PS3-era
    `demonssouls.wikidot.com`, over https), and archive.org's magazine scans carry controls lists:
    with no booklet found, a 2010 Italian magazine guide's button list was the third source for
    Demon's Souls' How to Play (gameslate-ps3 DES-13).
  - **A story with no chapter gates on the bosses' beaten bits, in the order a run sets them.**
    Vagrant Story keeps no chapter, but its pack reads each boss's kill bits; each part opens on
    the first boss after everything it tells. Take the order from a run, not from the pack's
    mission list: decode every snapshot of the replay and note the first frame each flag sets
    (the mission list placed the Ogre Lord in the Undercity; the replay first set his bits in the
    Limestone Quarry, where BradyGames' walkthrough fights him, so the mission moved too), then
    check it against a walkthrough's order of events. Gate nothing on a boss no run set (the Iron Golem), and tell
    no ending when the last boss's flag sets at his first form. Test each gate with the boss
    alone, every boss before it but not it, and a sweep of the route a boss at a time
    (gameslate-ps1 `vagrant-story/manual.ts`, VS-02, VS-03).
  - **A racer's adventure gates its story on the boss races, a world at a time.** Diddy Kong
    Racing's pack reads no "entered a world" bit, only each track's win and silver coins, each
    boss's two beaten bits, the amulet count and the trophies: each world's part opens on its boss
    beaten with the four wins before it, its second on the rematch with the silver coins, and the
    worlds open in any order, so each world's parts stand alone and the sweep runs all 24 orders
    (gameslate-n64 `diddy-kong-racing/manual.ts`, DKRREF-02, DKRREF-05). Knock out every link of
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
    which is the ending (gameslate-n64 `star-fox-64/manual.ts`, SF64REF-02). Sweep every route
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
    shown at one step must stay shown at every later one (gameslate-ps3 DES-11, DES-12).
    Before settling for that, look for the save in the decomp: a native port or a decomp that
    names the loaded save file's struct (Perfect Dark's `g_GameFile`, a best time per mission and
    difficulty and a co-op bit per mission) gives every part a sticky gate. Probe the struct with
    `offsetof`, read it only where the file is surely loaded, abort the sample on a failed read,
    and ship it "(untested)" in Caveats until a screen shows it (gameslate-perfectdark PDREF-02).
    Find where the file select runs in the decomp before trusting a phase: Perfect Dark's opens
    inside a playable stage (the Institute hub, `menutick.c`) with the save still the defaults,
    so "in a stage" read "nothing done" there until the correctness lens caught it; leave the
    save out in that stage too, not "none done".
    Where the only progress read is an unproven save's completion bits, gate each part on the
    whole chain the game's own unlock rule asks for (every earlier mission completed, on the
    difficulty the decomp's unlock function names), not on the last mission alone: a misread
    byte can then only hold a part back, never open one early (gameslate-n64 GE-02, GoldenEye
    007's `fileIsStageUnlockedAtDifficulty`).
    The chain walks the order the story is played in, which a pack's own list may not keep: Conker's
    Bad Fur Day's chapters are in the ROM menu's category order, the river and the tower before the
    barn, while both guides play the barn first. Write the play order out (`PLAY_ORDER`), from two
    guides that agree, and pin it in the test; a chain over the menu's order would hold the barn's
    part back until the river is reached (gameslate-n64 CBFD-02).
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
    README, spec or comment: data-licensing.md puts them in the commit message only (gameslate-timesplitters2
    `manual.test.ts`, MANUAL-02, MANUAL-05). `overlap --paraphrase` is only in a newer sdk's
    `gameslate-plugin`: from a repo on an older one, run the core's
    `packages/sdk/bin/gameslate-plugin.mjs`. `yarn release-plugins` takes the lock's plugin id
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
    one row per blurb (gameslate-n64 `castlevania-legacy-of-darkness/manual.ts`, CVLODREF-02,
    CVLODREF-04). `yarn release-plugins --summary` takes only the note the pin commit
    puts in brackets ("Legacy of Darkness's Ref reads like the game's manual"): a summary written
    as "pin n64 0.159.23 (…)" doubled the subject and had to be amended before the push.
  - **A pack that serves renamed games names each thing both ways, from its own table.** Doom's
    pack serves id's IWADs and Freedoom's, which renames nearly every weapon, pickup, key form and
    skill level, and a Ref entry has no per-variant `when` (core #243). How to Play draws each
    through one helper, `bothNames` ("Pistol (Freedoom: Handgun)"), fed from the pack's names
    table, and the test replaces every full pair, longest first, then finds no name of a renamed
    thing left alone. Give the name check a plural (`(e?s)?`) and no hyphen in its edges: without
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
    (gameslate-idtech1 `manual.test.ts`, DOOMREF-02, DOOMREF-04, DOOMREF-05).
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
    "Ed"), from a literal map with a test that it lists every gated person (gameslate-ps3 DES-12).
  - **A wiki's lore is often the game's own text.** Demon's Souls' wiki carries each world's
    archstone descriptions and the Monumental's spoken history; the first manual's world parts
    and Backstory retold them beat for beat with words swapped, and `overlap` saw nothing. Before
    briefing a writer, mark which saved passages are game text (archstone, loading-screen and item
    descriptions, an NPC's spoken story) and give the writer facts, not those passages; the
    data-licensing lens reads the text against them (gameslate-ps3, 2026-12-22).
    A strategy guide carries game text too: Nintendo Power's Perfect Dark guide prints the game's
    own Information Center profiles as its character blurbs (a Let's Play quotes Joanna's word for
    word as "her bio"), and its per-mission boxes retell the briefings; the Let's Play Archive
    transcribes every briefing. Mark those as well, and count a profile's facts, never its
    sentences. A story part that lists its mission's objectives re-verbed, in the briefing's
    order, is the objective labels again (game text the pack only numbers), and one that follows
    Wikipedia's plot clause by clause is CC BY-SA text: Perfect Dark's first draft passed
    `overlap` at 0 runs with both, and the data-licensing lens caught them. Brief the writer to
    tell what happens and why (who, what changes), read each part against its own mission's
    briefing and the plot summary, and rewrite before the commit (gameslate-perfectdark,
    2026-12-22). To find such lines in a long text, pair each with the source sentence that
    shares the most of its content words, and read the closest pairs side by side: in Chrono
    Cross's manual, 19 lines kept the shape of a Wikipedia, booklet or guide sentence, among them
    character blurbs that followed the booklet's own order (gameslate-ps1 CC-01).
  - **Sweep the manual over every order the worlds open in.** One playthrough order passed a
    later world's demon named in an earlier world's text (Freke's note naming Flamelurker, met
    later by a player who takes Latria first). Where worlds open in any order, run the
    playthrough once per world played first (gameslate-ps3 DES-12).
  - **The rest of the pack can already tell what the manual holds back.** Chrono Trigger's older
    text told Crono's fate in an always-drawn walkthrough step ("…to Revive Crono"), a side
    quest's title, a hero's Where line, the Clone's summary and an era's note, and Magus's
    summary told who he was. Before gating a twist in the manual, grep the whole catalogue for
    it, and keep it out with a test over every string the pack draws outside the manual (its conditions
    and ids skipped) against the twist list, which also proves it reads the section headings and
    side quests (gameslate-ps1 CT-05).
    The other direction too: a gated part's title can't be words the pack already draws open ("The
    floating kingdom" was in an act's note and an era's summary), or `spoilerProblems` fails the
    live test; title it by what only that part tells.
  - **A companion who leaves and comes back is gated on the return.** Frog fights in Chrono
    Trigger's cathedral and leaves; gated on joining, his entry would close again if his recruit
    bit went with him. Gate him on the return for good, then on the chapter alone, and test over
    the playthrough, with the bit cleared while he's away, that an entry once shown stays shown
    (gameslate-ps1 CT-03).
  - **A save screen's chapter titles are game text, in comments too.** Gating Chrono Trigger's
    story on its chapter byte, the wiring's first comments named the disc's chapter titles; number
    them ("chapter 23") instead, and with the disc's env var set, test that no manual title equals
    one of the titles the extractor reads (gameslate-ps1 CT-01). Test the prose as well as the
    titles: a disc title of three words or more can sit inside a plain sentence. Xenogears' first
    draft wrote "Billy, a young priest of the Ethos", and "A Young Priest" is the disc's chapter 33
    (gameslate-ps1 XG-01: no title of three or more words appears in the manual's text).
    A plugin repo pinned to an older sdk may lack `overlap --paraphrase` (it fails "Unknown
    option"): run the core's own `node <core>/packages/sdk/bin/gameslate-plugin.mjs overlap …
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
    only runs of three (gameslate-ps1 FFT-01).
  - **Labels and item lines can name the twist a story keeps back.** Final Fantasy Tactics' stones
    were labelled with their demons ("Scorpio (Queklain)"), and summaries named whose body each
    stone takes, all drawn from the start. Sweep every string outside the manual against a turn
    list (deaths as a name near a death verb, sides switched, a princess "not the real" one), and
    keep place names out of the playthrough's twist list: the pack's gazetteer draws every place
    from the start, so a twist is a turn of words, not "Riovanes" (gameslate-ps1 FFT-05).
  - **A fact list laid out in one source's order carries that order into the prose.** The first
    Backstory was written from a facts file whose setting section followed the Japanese
    Wikipedia's paragraphs, and came out as a reordered translation of them, `overlap` at 0.
    Group the facts by what the player meets first (the opening battle, the cadets' class), and
    give the Backstory only what the US manual's own introduction tells, as the player's
    situation, not an encyclopedia's setting; drop what the manual doesn't name (FFT's church
    and the Zodiac Braves) rather than retell it (gameslate-ps1 FFT-01).
  - **A decomp's map names can be its bosses', and the Ref and mission titles draw them.** Quest
    64's `map_ids.h` names two maps `MAP_NEPTY` and `MAP_MAMMON`, so Places and the boss missions
    ("Beat the boss of Mammon") named the final villain from a new game. Name such maps by place in
    the generator (`BY_PLACE` in gameslate-n64's `tools/gen-q64-maps.mjs`), and pick a name that
    doesn't tell where the endgame goes either: "Beyond Celtland" told the last realm leaves the
    island, a reveal of its own, and rested on one source. A part that opens on the last gate
    before the final area ("what follows the castle") tells only what happens before the player
    goes in, not the area's inside (its last rest stop). In the test, take each part's opening
    boss count from a literal table of its own, not the code's part-to-boss map: a test that reads
    the code's map moved with it, and a gate moved a boss early passed 62 tests. Test the unread
    states (the title, the Controller Pak menu, a map loading) with every progress bit set, so a
    decode that leaks there opens everything and fails; sweep the chips and `describeState` at
    every playthrough step with the turns and names; and pin the always-shown lines word for word,
    not by count, so an edited line is read again (gameslate-n64 `quest-64/manual.test.ts`,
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
    (gameslate-ps1 CC-02).
  - **Sweep names across sections, not only the cast's own.** A person's or boss's note that
    names someone else (a father, a fiancé, a ship) can open before any part tells of them, and
    a boss gated a chapter before the part that tells its fight names its own allies early. List
    the side cast the sources name, and at every step of the playthrough check that a shown
    person or boss names one only once a shown part of the story has (gameslate-ps1 CC-03).
  - **A gated title can hide inside a word the pack draws open, and a chapter title survives one
    word changed.** `spoilerProblems` found a boss titled "FATE" inside How to Play's "Record of
    Fate", so title it by what it is and name it in the summary. A part titled "Inside the …" was
    the disc's "To the …" with one word swapped: the disc-gated test compares runs of three
    words, not whole titles (gameslate-ps1 CC-01, CC-05).
  - **Read a scanned manual's button signs from the page image.** archive.org serves a page at
    `https://<server>/BookReader/BookReaderImages.php?zip=/<dir>/<id>_jp2.zip&file=<id>_jp2/<id>_<NNNN>.jp2&id=<id>&scale=1`
    (`server` and `dir` from `/metadata/<id>`; the page's index is its `<OBJECT>` order in
    `<id>_djvu.xml`); crop it with `ffmpeg -vf crop=…` and read the signs by eye where the OCR
    made them all one. A manual's code-entry chart (SNES letters to PlayStation buttons) is not
    the button layout: Chrono Trigger's US PlayStation manual maps the SNES A to Circle there, and
    confirms with Cross on its controls page (gameslate-ps1 CT-04).
  - **A game with no story still gets a manual, ungated.** Mario Kart 64's Ref became How to
    Play, Drivers, Cups and courses, and Classes and modes (gameslate-n64 `mario-kart-64/manual.ts`,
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
    plugin README's support table (`ref (N)`): `yarn build`, then `gameslate-plugin support
    plugin --built dist/<id> --write`, or `yarn run check` fails; `support` reads the built pack,
    so a stale `dist/` refuses the new list.
  - **A life sim's story so far is the player's own life, gated on the bits its missions read.**
    Harvest Moon 64 has no plot past the opening, but its pack reads the life event bits behind
    "Get married" and "Have a baby", set once and cleared only by a new game: each part opens on
    its milestone's own flag (read in the game only, so unknown at the title and its demos), and
    names no wife while the pack doesn't read whom the player married (gameslate-n64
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
    secret fighters on the save's `unlock_mask` bits the pack already read (gameslate-n64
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
    bare nouns ("torso", "legs", "pieces"), not only near "back" or "suit" (gameslate-n64
    `space-station-silicon-valley/manual.ts`, SSVREF-03, SSVREF-05).
  - **A shooter's manual from the start holds back the weapon its booklet doesn't name.** Doom
    64's booklet has an "Artifacts" page, but it means the Doom pickups (the blur and
    invulnerability spheres); the weapon the game adds, its three keys and the last monster are
    in no booklet page, only in guides and the plot. The pack reads them only as held in the
    current game, so the manual leaves them out and the README says why (gameslate-n64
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
  - **Write the pack's skeleton first, then brief the writer.** Lay out the chapters and steps
    with every `done`, `needs`, `pinId`, `locationId` and `revealWhen` wired and `'TODO'` text,
    plus a guide test that fails while any `TODO` is left; the writer fills only text, so the
    wiring stays the game's and the test says when it's finished. Give the brief the facts the
    decomp or disc already settled, marked as overriding any source (gameslate-ps1 SOTN-30).
  - **Before writing a Where line, ask the disc where the thing is.** A probe of each stage's
    layout (Symphony of the Night's relic orbs, entity 0x0B) gave the zone of 20 relics, where
    the pack's old Where lines, written from memory, had never been checked against anything,
    and the guides then gave the room. A test that every Where line starts with its zone's name
    keeps the line honest when the room detail changes.
  - **Where guides disagree on a number the game computes, read the comparison in the code,
    not its comment.** One guide gave 185% for Symphony of the Night's best ending, others
    "about 196%"; `boss/rbo6/e_conclude_fight.c` compares `g_RoomCount > 1846`, which the map
    shows as 196.0%, while `include/game.h`'s comment beside the ending names reads the other
    way. Derive the text's figure from the constant in code (`roomsToTenthsOfPercent(1847)`), so
    a test holds it.
  - **A walkthrough step's title is a name `spoilerProblems` guards.** A boss step titled with
    the bare boss name ("Olrox") makes its own zone's name ("Olrox’s Quarters") in a chapter
    title or chip read as a leak; title the step by the act or the room ("Olrox’s arena").
  - **A chapter's chip is offered while the chapter is open:** `when` = in one of its zones, the
    story chapter before it done (begun) and its own last tracked step not done, with the
    chapter's own `revealWhen`, built from the walkthrough so the two can't drift (gameslate-ps1
    `guide/chips.ts`). Without the "begun" half, a zone shared by several chapters offers all
    their chips on the first visit, each prompt claiming relics the player doesn't hold. Test
    a new game's first zones offer none of the later chapters' chips.
  - **The sdk counts a chapter behind once its last tracked step is done.** A chapter the player
    takes in any order (five guardians, a castle's optional finds) ends on a closing step whose
    `done` is the `all` of the steps above it, or the next-step card moves on when the last
    *listed* step falls first. Put a step the route can skip (a ring before or after a boss)
    after the step it is often skipped for. Test it with `findNextStep` on "everything done but
    these" states. (gameslate-ps1 SotN, 2026-12-17's correctness review.)
  - **A time-attack or event flag's place comes from the code that sets it**, not the step it
    sounds like: SotN's "final save point" record is set on one cell of the Black Marble
    Gallery, not in the last chamber, so a step on it would tick during the relic hunt.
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
    on 2026-12-08 it placed the Spirit Temple's Silver Gauntlets and Mirror Shield chests on the
    Desert Colossus map (the statue's hands), which no walkthrough said.
  - A step done by an item accepts its upgrades: a save shows only the newest (the Ocarina of
    Time replaces the Fairy Ocarina, gauntlets the bracelet), and a shield can burn. Give such a
    step `done: { any: [...] }`, or the next-step card sends an adult back to the forest.
  - The next step is in the first chapter not yet behind the player, and a chapter is behind
    once its **last tracked step** is done. So end each chapter on the step that proves it's
    over (the boss's reward), and keep steps that can be done early out of a chapter's last
    place. Chapters the game lets the player take in another order (OoT's temples) each stay
    open until their own last step, so the card goes back for one skipped.
  - A step's pin is looked up on its `locationId`'s map, the chapter's unless the step names
    one: a dungeon's chest in a chapter named for the town outside needs its own.
  - The guide describes the plain game: a run whose variant is `shuffled` (or undeclared) gets
    a note in its place, so declare every variant the decoder emits.
- **Facts come from the code that decides them.** A game can show one number and check another:
  Star Fox 64's HUD flags a medal at 200 hits on Macbeth, but the level's end checks 150, and
  that's what the save records. Read the function that writes the save.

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

An unknown build means refuse to attach, never "try the nearest offsets".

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
  id and the sha1 from `gameslate drive sha1 <rom|disc.cue>`, which prints them as the core reads
  them (don't paste `drive tas`'s `romSha1`: it is the file's own sha1, which differs for a
  `.v64` or `.n64` dump). The core hashes
  the image the emulator loaded and refuses a different one, with the reason shown to the player.

Every game your live code reads must list its builds, and the code may match no build the list
lacks: the core and `validate` refuse the plugin otherwise, at every contract version (no plugin
gets carte blanche access; the maintainer, 2026-12-13). Each build is a permission ("Read the
memory of pd.pal.x86_64 (Perfect Dark, build 0925a5f6…)", "Read Ocarina of Time running in an
emulator (THE LEGEND OF ZELDA, CZLE.2, sha1 1a2b3c4d…)"), keyed by id and name: adding a build or
renaming one, pinning another image or changing a build's kind makes every player confirm the
update (so moving to contract 5 asks once). A contract-4 plugin still loads, but its
emulated games are read by their header only, with a warning on its card, until contract 6.

Read each name from the build itself, never from memory. An N64 ROM's name is its header's own
title (bytes `0x20`-`0x33`, trimmed), which often differs from the box: `STARFOX64`,
`CASTLEVANIA2`, `Silicon Valley`. For a revision you have no ROM of (one the decomp builds but
nobody has dumped here), use the decomp's own name for that ROM and say so in the commit.
`validate` checks both ways: the core refuses code matching a build the manifest doesn't list,
and (sdk 0.4.5) `validate` reports a listed build no source reads (`build: …`), since a stray
build still asks every player for a permission it never uses.

**Memory is read only from games launched through GameSlate.** The core reads a process only
when it descends from a `gameslate run --` launch wrapper that is connected to the daemon
(Steam launch options `~/.local/bin/gameslate run -- %command%`, or `n64-gameslate` and
`ps1-gameslate` for ChimeraOS's N64 and PS1 launchers). A game started any other way shows "Launch <game> through GameSlate
to read it" in the app instead. Test live runs that way too: `gameslate-plugin verify` starts
the emulator through the spec's `gameslate` wrapper by default.

**Read a flag array at its declared length.** A flag or event array (`weekEventReg[100]`,
`eventChkInf[14]`) is read whole, at the length the source declares (`sizeof` or the array's
bound, from the probe), never a length chosen for the flags wanted first; and a test sets a bit
in the array's last byte and sees it read. Why: until 2026-12-21 2ship2harkinian read 32 of
weekEventReg's 100 bytes, so Snowhead's and Great Bay's cleared flags (bytes 33 and 55) always
read 0, and the temples counted cleared only by their remains.

**Open-source ports.** Compile a probe against the game's headers: print `sizeof` of a big struct
(it must equal what the shipped build uses) and the `offsetof` of each field. Put each value in
`offsets.ts`, with a comment naming the struct field and where the number came from. Header
comments like `/* 0x0E9C */` are not a source, and never carry N64 decomp offsets onto a 64-bit PC
port (pointer widening shifts every downstream member: Perfect Dark's `chrdata` grows `0x354 → 0x3d0`
and `floorroom` moves `0x2b2 → 0x2fe`).
Then check the probe was compiled the way the code that owns each global was: every struct you
read has one `sizeof` across all the build's translation units (`llvm-dwarfdump --debug-info`
on its debug info), and each global's size in the map is count × `sizeof`. Chocolate Doom's
WebAssembly build had two `player_t` layouts, 268 and 288 bytes, from one include-order
difference (memory-offsets.md, "The decomp route"; 2026-12-13).

**Console decompilations:**

`gameslate-plugin addresses <spec.json> [--out plugin/addresses.ts]` does steps 2, 3 and 5 below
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
scratch spec, and keep the committed header (gameslate-n64#3, 2026-12-23).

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

0. **Check GameSlate can attach before writing a reader:** start the game in the emulator and
   `gameslate drive peek <pid> <a code address>:4`; the word must equal the ROM's bytes for that
   function (the symbol file's `rom:` offset). Paper Mario needed two core fixes here: its boot
   chip (CIC-6103) loads the game 1 MB below the header's entry point, and its low memory has no
   `osMemSize`.
1. Build the decomp and check the output's **md5 equals the player's ROM**. Mind the region: some
   Makefiles default to another region and still print "OK" against their own checksum.
   A decomp that says it builds in Docker or Nix often doesn't need it, nor the whole disc: read
   its Dockerfile for the pinned compilers and unpack them in the scratchpad (32-bit ones run
   under `qemu-user`), extract only the program files the pack reads, and build those modules.
   gameslate-ps1 built `fft_decomp`'s five program files byte for byte that way (2026-12-23), so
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
   a load (2026-12-22, gameslate-xbox360 0.2.20).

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
  addresses as written. `gameslate drive codes <snapshot dir> <cheats.txt>` reads every value a
  list names across a TAS series. Lists are per revision, and a code writes the smallest width
  that works (Banjo-Kazooie's health code is the low byte of an s32): find the field's start.
  Project64's `Config/Cheats/*.cht` files are per revision; `drive codes` reads them with
  `--rom <rom>` and refuses a list whose header CRC isn't that ROM's.
- **ScriptHawk** (github.com/Isotarge/ScriptHawk, MIT) names many games' addresses per release,
  pointers and whole flag lists included (SSSV, Rayman 2, Conker, DK64, Banjo). `drive codes` reads
  a module's `Game.Memory` table (`--version <release>`) and a flag list such as `dk64_flags.lua`
  (`--flag-base <block address>`, which the module computes at run time: read its code for it).
  DK64's 7165S snapshots set exactly the movie's 5 flags at slot 0's `0x807ECEA8`.
- **Flag ids for collectibles: read the pause menu's totals first.** The function that fills the
  pause or file-select counts (`flagCountRange(first, count)`, a table of flag ids, single flags)
  names every collectible set the player sees, with the maximum beside it, all in the decomp. DK64's
  `hudPauseMenuRefreshTotals` gave keys, crowns, medals, fairies, blueprints and both coins, so
  ScriptHawk's list was only a cross-check and no third-party names were needed.
- **A save slot may move.** DK64 keeps its four files in sectors it swaps on every save
  (`gEepromSectorSlot`), sized at boot from a model count: read the indirection each poll, compute
  the size the way the game does, and check across snapshots that the set flags stay put whichever
  sector holds the file.
- A byte-pattern lead stays a pattern: read it with `memory.scan({ pattern, kind, offset })`, so it
  survives patches. It must match exactly once.

**Finding an address the decomp doesn't name:** replay a TAS to snapshots (`drive tas
--emulator bizhawk --watch …`), then `gameslate drive find <snapshot dir> --at <frames>
--values 10,19,30 --decomp <decomp>` ranks the aligned 1/2/4-byte values holding exactly what the
screen showed (or `--changes changed,same`: moved, then held) and lists the functions that load
or store each (docs/emulator-driving.md (in the core repo), "Finding an address from snapshots"). Three distinct
values pin a count; a 0/1 flag needs the whole series. A hit is a lead: read those functions and
confirm the width and sign there, as with any lead.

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

**No movie, but a table the boot loads (save records, defaults):** copy any N64 `.bk2` made on the
same BizHawk, set `GameName` and `SHA1` in its `Header.txt` to your ROM's, and replace its `Input
Log.txt` with the `LogKey` lines, N neutral frames and `[/Input]`. `drive tas` boots it on an
empty save, and the snapshots show the table holding its init values at every entry (F-Zero X's
24 course records all read `MAX_TIMER` from frame 60, 2026-12-04). That pins the address and the
stride, not a set value: say so, and leave the set case to synthetic memory and a live check.

**A phase byte no lead names** (the title, menus and attract demos keep the last match's
score, so the score alone can't say when it's live): list the snapshots by what their screens
show, then search every byte for one value through the phase and another at every frame outside
it (a short Node script over the `rdram.bin`s; keep values small and the outside values few, or
you get thousands of heap bytes). Then run the ROM idle (a copy of the movie with N neutral
frames, framed exactly as the original's `Input Log.txt`: adding an `[Input]` line to a BizHawk
1.9.1 log made 2.9.1 quit before the script ran) through the attract demos: a byte that holds in
the demos too means "a match is on", not "the player is playing". Mario Tennis needed both: one
byte for any match on court, another for the player's own.
Before releasing, replay once more with `--watch` on the phase bytes: snapshots every 100 frames
missed Mario Tennis's black screen (court byte 6) and its 24-frame walk-on (player byte 1 with
the menu court byte), so 0.34.0 threw for the three seconds before every match. Give every pair
the watch log shows a phase, and keep throwing on the rest.

**A screen inside another mode** (a title the menus draw): when the game mode says only "the
menus", the decomp's menu module keeps which screen is up (Sonic Adventure: `advertise_task`'s
work, its `screen`, and `last_screen` while the menus close into a demo). Read it only in the
mode that loads the module: elsewhere its bytes are another module's (a trial's dump held a
pointer outside RAM there). Check the screen enum's numbering on the module's own create table
in a dump (Sonic Adventure's `screen_creates[6]` held `card_screen_create`), then read the
pointer chain in the menu dumps earlier runs kept, checking each value against its screenshot.
A screen no dump shows (the title, there) ships as an untested caveat until a snapshot of it is
read (gameslate-dreamcast, 2026-12-21).

**A game with no decomp (Castlevania: Legacy of Darkness is the worked example):** the leads and
the screen are all the evidence there is, so `addresses.ts` is hand-written with each address's
frames and what the screen showed.
- **Name stage ids from their title cards.** `--watch` on the map id snapshots the dark
  transition. Replay again to 240 frames after each change, where the stage's name card shows,
  and tile the screenshots (`ffmpeg -i %03d.png -vf tile=4x4`) to read them at once.
- **Name ids from the game's own tables, not from a list's guess.** The ids a run never visits
  can still be named by the game: find its title-card actor and the name rows it indexes, check
  every card the run saw agrees, then name the rest from it (LoD's actor 0x219F named 4 more ids,
  2026-12-08). An id with no card takes its stage from the exits graph only where every named map
  it joins is one stage; anything else stays `area-0x..`, never a GameShark list's guess.
- **A value seen in one stretch is not a phase flag.** A byte constant on the title and in play
  can be a counter: LoD's 0x801CAA87 read 0 on the title and 6 in all 90 play snapshots, but a
  `--watch` on it showed 0, 2, 6 in the first 2400 frames. Watch a candidate through its change
  before using it, and leave the phase undetected (a Known Gap) when no candidate holds.
- **`screen.png` can be blank** when the screen isn't drawn from RDRAM. Judge by BizHawk's own
  `bizhawk.png` and say so in the README.
- `--watch` also snapshots the movie's end, so a watched run plays the whole movie. Snapshot
  folders are zero-padded (`024000/`).
- **Read the HUD before trusting a Limitations line.** LoD's README said the run "never changed"
  items or the sub-weapon; a contact sheet of every snapshot's HUD corner (crop with PIL, tile
  45 to a page) showed the sub-weapon box filling and its digit climbing 1, 2, 3, and a diff of
  the GameShark item table showed three counts moving (2026-12-06).
- **Name an item from its own text box a little after the count moves, and from its use.** Pickup
  messages queue: at the frame a count rises the box may still show the previous pickup (LoD's
  Moon card rose at 23691 under "Sun card"). Snapshot 50-100 frames after each rise. A use is
  better evidence still: the frame a count falls is often the pause menu with the item's picture
  selected and the clock printed, and the effect settles which item is which (each Moon card put
  the clock at 18:00, each Sun card at 6:00).
- **Watch only the bytes you mean.** A `--watch` word that also holds a busy byte (LoD's jewel
  count beside the item table) snapshots every pickup, writing 10 MB a time through `/mnt/c`.
  Choose words that hold only the bytes under test.
- **A watched run outlives its CLI.** Under load the CLI can die (`EIO` on `/mnt/c`, or WSL
  interop's `UtilAcceptVsock: accept4 failed 110`) while BizHawk keeps playing and writing
  `<frame>.png/.rdram/.state` into `%LOCALAPPDATA%\GameSlate\runs\<id>\`. The snapshots and
  `log.txt` there are good: copy what you need, then stop that BizHawk by the PID the CLI printed.
- **A cheat list's meaning needs the screen too.** LoD's "status bits" byte read 0x10 for a
  stretch while the HUD showed a normal status; don't ship a value as the list names it.
- **One character played means no character byte.** A value constant from boot to the end can't
  be told from thousands of other constant bytes; leave the character unread until a run plays
  another one.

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
(gameslate-xbox360, 2026-12-23).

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
item twice in one grid. Such a plugin requires `@gameslate/sdk` ^0.3.37, since an older core
rejects all its packs. Give the AI the level's name in `describeState` too (2026-12-06). The
decoder then streams the per-level id (`carried_10_greece`), so the grid's cell fills. A level the
name table has nothing for keeps the plain id with a cell of its own (`when: { at: 'comet' }`), not
no cell: an inventory kept in save data (Body Harvest's `weaponSlots`) may carry the weapon into
it. Test the grid per level with the sdk's `layoutSlotViews` (which cells each level draws), not
just the slot list (gameslate-n64, 2026-12-07).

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
(gameslate-ps3 0.2.5, 2026-12-21).

**Values no run backs yet: evidence groups.** An address found in a decomp or a lead but not yet
confirmed by a run stays in the code, off. Group such reads by the run that would back them
(`<GAME>_EVIDENCE_GROUPS` in `plugin/<game>/evidence.ts`, with `<GAME>_TRACKED`, the groups
shipped on, and `<GAME>_ALL_GROUPS`), and give the state function a `tracked` set defaulting to
the shipped one. An untracked group's counters, flags and items are left **out** of the state,
never `0` or `false`. A run then lifts a group by adding it to the set, with its evidence in the
README, in one change. gameslate-ps1 is the worked example.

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
  and write that down (gameslate-ps3, gameslate-ps1, 2026-12-23).
- **The README says so**: a `### Untracked` table, one `| \`group\` |` row per group still off with
  why and what run lifts it, and a `**Not tracked:**` bullet in `## Limitations`.
- **Ship untested with a caveat** (decided by the maintainer, 2026-12-16; `memory-offsets.md`):
  a group whose reads the decomp names unambiguously (a symbol, a passing `offsetof` probe, the
  code that sets the value) may ship on before any screen has shown it, when the maintainer would
  rather have it with a caveat than wait. Each such thing gets a line marked "(untested)" in the
  game README's `## Caveats` (before `## Limitations`, one line each, linking to it) and a test
  that requires the line; it is never called verified. The line comes off after a screen check,
  recorded in `## Verification`, in the same change. A lead or an ambiguous read stays off.
  gameslate-gamecube's Wind Waker (`source.test.ts`, TWW-46) is the worked example.

Why: the gameslate-ps1 v0.3.1 review (2026-12-14) found Chrono Trigger, Xenogears and Final Fantasy
Tactics shipping values read from a decomp or a guess with no run behind them.

**A Mono game (Unity):** Mono lists a class before its fields are laid out, so check a class is
laid out before caching an offset from it. Pin the runtime library by hash. Never log text read from
memory without checking its shape first. Walking a chain, count steps, not names
(gameslate-blasphemous, 2026-12-23).

**Reading:** read whole blocks (the save struct in one read) where the values sit together.
Sample with `seqlockSample(readFrameCounter, readPayload)` (from `@gameslate/sdk/plugin`) so a
frame isn't half old and half new: it rereads until the game's frame counter is the same before
and after. A game without a frame counter you can read has nothing to sample against: read once
per poll. Numbers are explicit about width, sign and byte order (`readUInt16BE` for N64,
`readInt32LE` for PC).

## 5. Assets (optional): maps, icons, meshes from the player's files

**No space to map?** A single-screen puzzle (Dr. Mario's bottle, Puzzle League's stack) gets no
map: set `panels: { map: false }` on the pack (sdk 0.3.12) and the app leaves the map panel out.
Anything with a place to move through, a track or a board still gets one.

`assets.ts` exports an extractor per game:

- `listAssets(inputs, pick)` must be cheap: name what can be built. An asset you know can't
  build from these inputs (what it needs isn't in the files) is left off the list, with a note
  naming it and why, never listed to fail: the core records a build's asset code only when the
  whole run is done with nothing failed (SETTINGS-46), so one asset that always fails keeps the
  cog's "built with an older version" notice up after every Build. Decide it with the build's
  own read (a predicate sharing the walk that throws), not a copy, and keep the build throwing.
  Why: on 2026-12-15 The Wind Waker listed a cave's textured map whose light runs past its stage
  file's end; every Build failed on it and the notice never cleared.
  Decide it per room, not per place: where only some rooms run off (Bird's Peak Rock Cave's 3 to
  6), list the place, draw the rest textured, give those rooms' ground the vector floor colour
  and name them in a note. Before calling bytes past a file's end unknowable, find what the game
  has loaded there: JKRMemArchive holds a whole archive, so past one file lies the archive's next;
  only past its last file is it the heap (2026-12-16).
- `buildAsset(id, inputs)` runs in a fresh sandbox (each builder thread its own) that never ran
  `listAssets`, and isn't told the pick: work out from the inputs and the id alone what to read,
  and read a file as your format only once its header says so. A picked folder holds more than
  game files (a re-release's zips, DLLs, logs). Why: on 2026-12-16 every Doom asset failed on the
  PC with "Common.kpf: not a WAD": a builder defaulted to "files picked one by one" and opened the
  KEX folder's every file as a WAD; the tests passed because they listed first in one instance.
- `buildAsset(id, inputs)` returns outputs in the SDK's shapes: floorplan, location, nav, mesh
  (GS3D: return `indexMesh(vertexList)` for `data`, each distinct vertex stored once, about a third
  smaller; a plain version 1 vertex list is still read. A plugin that returns `indexMesh` output
  sets `minSdk` to the sdk version that ships it (the README names it): an older core refuses a
  version 2 mesh and the player gets no 3D map), image, notes (the text of one JSON object, written as `notes/<id>.json` for a
  pack's `localSource`, e.g. `{ file: 'notes/check-notes.json', key: 'collectibleSets.gs' }`),
  and labels (below). A notes file the catalogue names as `pinNotes: { file }` is the map's pin
  notes: its `locations` give each location's notes by pin id, `{ <pinId>: { name, needs? } }`
  (`name` is the spot card's whole title; `needs`, alternatives of requirements). So a pin the
  notes describe needs an id both builders can compute from the game's own data (SoH:
  `chest_<flag>`, `gs_<byte>_<mask>`), not an index into an actor list (sdk 0.4.0).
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
  invented one is worse than none (gameslate-ps1 `enemies.ts`, SOTN-16).
- **An actor's picture is its map token too:** the map draws a live dot or an actor pin as
  `actors/<actorLabelToSlug(label)>` when that `purpose: 'actor'` image is built, no contract
  needed. A bestiary that keys its pictures by entry (`enemy-list-001`) draws none on the map:
  file the first entry of each name under the name's key, and let a later entry of the name keep
  its own id (gameslate-ps1 `sotnEnemyPictureIds`, SOTN-38). A token is 28 px, so a tall, thin
  bestiary page reads small: show the maintainer a before and after first.
- **Check a gap's proposed cause against the disc before building it.** A ticket's "the game
  skips cells flagged X" is a guess until the files bear it out: SotN's 942-of-945 rooms was put
  down to the hidden-on-map layer flag, and every room with that flag lies off the drawn map, so
  the fix would have dropped nothing. Hold the finding in a disc-gated test (gameslate-ps1
  `rooms.test.ts`) and say what is still unknown, rather than tune a filter to hit the number.
- **Name a map's places as text, not pins (sdk 0.12.0):** a place's name over a map that spans
  several (a castle's zones, a sea's squares, a world's regions) goes in the map layer's
  `placeNames` (`{ label, world, area }`, the area its location id), never as a `poi` pin. A pin
  is a thing to tap: at the overview zoom the core groups pins into count bubbles, and a name
  inside one is never read (MAP-31; the maintainer on Symphony of the Night's Whole map,
  2026-12-17: "I didnt see the area names"). The core draws each name on its own plate, moves it
  off pins and fades it while nothing is free, and below level 3 waits for the player to reach
  its `area`. Put the point at the middle of the place's own rooms (the cell nearest their mean:
  a mean can fall outside an L-shaped zone), and leave out a place scattered across the map (warp
  rooms): one name at their middle would sit in another place.
- **Give a place and its floors `levels`, not one joined name (sdk 0.16.0):** `levels` on a
  location and on a map layer is the ordered list of where it is, broadest first, its own level
  last: `["Lea Monde", "Wine Cellar", "Gallows"]` for a floor, `["Lea Monde", "Wine Cellar"]`
  for its place. Never fold the levels into one string ("Wine Cellar - Gallows"): the core shows a
  floor's button as its own level, the caption under it as the level above, and a place named
  without its map (the AI chat, the Missions heading) as the whole list joined with " › ". Don't
  name the kinds of level (region, area, room): they mean different things in each game, and the
  core only needs how deep one is. A floor's list starts with its place's, and a level never
  repeats the one above it (`levelProblems(manifest.locations)`; the core refuses the registry
  that fails it, so call it in the extractor's test). A build keeps every level and never drops
  one to shorten a name: shortening is the UI's job (the maintainer, 2026-12-12). A plugin that
  gives none keeps working: the UI strips a repeated place prefix from floor names as a fallback.
- **Hide what the player hasn't explored (sdk 0.7.0):** a floorplan layer's `cells` names the cell
  each path draws (one id a path), and the map layer's `exploredWhen` gives each cell id its
  explored condition, a bit of the game's own map memory where it keeps one (Symphony of the
  Night's `g_CastleMap`). Below spoiler level 3 an unexplored cell is a flat grey fog or not drawn;
  an unread one is drawn. A cell with no condition is always drawn. Tag every shape of a cell,
  outlines and floors too, or the hidden cell's walls still draw it. Explored is the player's
  visit, not what a bought map shows: Symphony of the Night keeps both in one pair of bits a cell,
  and only the low one counts the rooms explored. A room bigger than a cell is one id explored by
  `any` of its cells; a passage the game's map never counts gets no condition, or it never shows.
  Use the same id for a cell on every layer (the whole map's cell and the cell-area path on a
  zone's map): a list's `mapCell` then finds it wherever the player is.
  Test it at levels 1 to 3 with the core's own rule, `cellViewFor(layer, state, level)(cell)`
  (sdk 0.7.3; never a copy of it), on hand-made map bytes, the bought map's bit alone and an
  unread map among the rows (gameslate-ps1 `map.test.ts`, SOTN-15).
- **A nav graph is one map floor's** (`{ kind: 'nav', id: <layerId>, graph }`, written as
  `navs/<layerId>.json`). Stairs or a door to another floor is a link with `toLayer: <layerId>`:
  `to` is then an area of that floor's graph and `dest` where the player arrives there (the top
  or foot of the stairs; without it, the opening's middle). Give each way its link, one per
  direction, with `requires` and `requiresLabel` on a locked one ("a small key"). The core joins a
  place's floors through them and routes over none while `navGraphProblems(graphs)` lists a link
  to an area or floor that isn't there, so test the extractor's graphs with it (sdk 0.4.9).
- **Build the graph by the engine's movement rules, not the sectors at rest.** A guide that
  orders keys or says what an exit needs reads them off the graph, so a missed way reads as "no
  set of keys reaches it". Three the first Doom graph missed (gameslate-idtech1 0.10.5, DOOM-19):
  - a lift is a height range, from its rest down to the lowest floor beside it (the engine's own
    rule), so a crossing tries the rest floors first, then the lift's floor level with the other
    side; one resting shut against its ceiling is a way through, not a wall;
  - a key is taken from beside its ledge or rail: across a line its box overlaps, while it lies
    within the game's pickup reach of that floor (Doom: the player's height above, 8 below);
  - a switch is used from beside a nook too low to stand in, across a line of the nook that is
    open at rest and within the game's use range of the switch (Doom: 64).
  Then audit every level, not the one you tested: list each level's exit row and count those that
  name no needs (Freedoom had 27 of 68). Diagnose them by searching back from the target (the
  sectors that reach the exit) and printing the lines between what the start reaches and those,
  with both sides' heights. Prove no named exit changed, only unknowns became known, and pin one
  real level per rule in the golden.
- **A pin says when it's collected with `collectedBy`** on a flag set the decoder streams (a
  chest's opened bit: `{ bit: { set: 'chests', index: scene * 4 + (flag >> 3), mask } }`). A
  flag the game keeps only for the current scene is a flag set named for that scene
  (`chests:<scene>`), so a pin elsewhere reads unknown rather than the wrong scene's bit. There
  is no `stats` bag (sdk 0.4.0): numbers are `counters`, bits are `flagSets`.

**Mission titles that are the game's text** (sdk 0.3.31). Commit the catalogue's missions with
numbered titles (`{ id: 'bob.1', title: 'Star 1', … }`) and have one asset return the real names
read from the player's files:

```ts
{ kind: 'labels', id: 'star-names', missions: { 'bob.1': '…', 'bob.2': '…' } }
```

Keys are the catalogue's mission ids, or (sdk 0.24.0, MISSIONS-29) a mission step's id, whose
label is then that step's whole text; each is one line of 1 to 200 characters, at most 5000 per
output. The core writes `labels/<id>.json`, and the daemon puts the labels over the titles and
steps it serves, so the Missions panel shows them after a build with no change to the pack. A
plugin that labels a step sets `minSdk` to `0.24.0`: an older core refuses the whole labels file.

- **For the AI**, name a mission with the context's `missionTitle(id)` (the label, else the
  committed title), and a step with `stepText(missionId, stepId)`, never from a table of names of
  your own (a labels id may be a step's, MISSIONS-29). The core always passes the
  context; your own tests may not, so default it:
  `describeState: (state, context = noLabelsContext(catalogue)) => [...]`.
- **Build label ids and catalogue ids from one table.** Labels naming a mission the pack doesn't
  have are never applied: the pack serves its committed titles and the app shows a banner naming
  the labels file and asking for a rebuild.
- **Renaming or dropping a mission id needs players to rebuild** the game's assets (the cog's
  Build button). Until they do, their old labels are refused as above. Say so in the release
  notes.
- **Labels need a core with sdk 0.3.31 or later** (core 2.3.0 doesn't have them). An older core
  refuses the whole result of an asset that returns one, maps included, so return labels from
  an asset of their own, never one that also builds maps or locations.
- **A game table's value for a goal (a target time, a par) goes in the step that asks it** when
  it can't be committed (data-licensing.md: "ids commit, values don't"). Read the table on the
  player's PC and return a `labels` output keyed by the step's id ("A: Clear it in under m:ss."),
  so the player reads it where the goal is; the mission keeps its committed title. The committed
  step keeps words that read right without the value ("the stage's target time"), shown before a
  build. A collectible's Where line isn't labellable yet, so it keeps those words too.
  - A step's label replaces its whole text, so build it with the function that builds the
    committed text (Sonic Adventure's `gradeStepText`, the "A: " included), and build the label's
    key with the function that builds the step's id.
  - The AI reads the step through `stepText`, not the labels map: one line for every grade,
    labelled or not, worded as Missions shows it. Where the AI line drops part of the text (the
    "A: " prefix), drop it with a function that guards the part is there.
  - Have the extractor refuse a table whose zeros don't fall where the pack's own data puts them
    (a time only where the character has that stage's emblems). A wrong address then fails the
    build, not the screen.
  - An example in a comment, spec or README is a placeholder (`m:ss`) or a made-up value. A
    "typical" value written from memory can be the real cell: a first draft here wrote one.
  - A test of a hook that looks a label up by id gives it decoys listed first: another
    character's mission on the stage, and the same character's on another stage. With one label,
    `Object.values(labels)[0]` passed in place of the lookup.

  Sonic Adventure's `mission_times`, 2026-12-21.
- Objective labels of a registry location aren't missions: return them as the `objectives` of a
  `location` output, which merges over the registry's numbered ones (it replaces the whole list,
  so carry each objective's difficulty fields too).

Images have a `purpose` (`atlas`, `map`, `icon`, `actor`, which picks the folder) and an `encoding`:

- PNG;
- `{ format: 'webp', lossless: true }`;
- `{ format: 'webp', quality: 88 }`.

Every image of a game uses one format (no `encoding` is PNG), and it stays: the core records it
in the game's asset index and refuses another on the player's later runs. A test builds every
asset in the sandbox and checks every image's format: gameslate-idtech1's pictures were WebP and
its atlases PNG, and the PC's build failed on the first picture (2026-12-18, #9).

A mesh may link to an atlas another asset builds (one atlas per campaign): the core writes the
mesh once the atlas is written, whatever order the builder threads finish in. Test a first build into an empty out-dir: `extract-assets` exits 1 if any asset
failed, so a race or a missing atlas can't pass as a partial success.

In the sandbox:

- **No `TextDecoder`, `TextEncoder` or `Buffer`.** Decode Latin-1 and ASCII with `new
  Bytes(data).toString('latin1', start, end)` (sdk >= 0.3.26 is fast at any length), and UTF-8 by
  hand.
- **One asset per unit of work** (per map, per actor): each gets its own time budget (10 minutes)
  and its own up-to-date stamp, and jobs build assets across several threads.
- **One asset writes at most 256 MB, counted raw** (RGBA before encoding): a 1200 px render is
  about 5.5 MB and a 2048 px atlas up to 16 MB, so a place of dozens of layers passes it. Split
  it into an asset per layer (The Wind Waker's Savage Labyrinth builds a textured asset a room,
  2026-12-15: "this asset is over its output quota").
- **A layer's atlas, mesh and render share the layer's id; write the atlas first.** The writer
  takes the first image of a mesh's atlas id as the atlas and refuses a `map` image there ("its
  atlas X is an map image"): output `atlas`, `mesh`, then `map`, as OoT's `buildLayer` does
  (every Wind Waker textured map failed on its first PC run, 2026-12-15).
- **No spread of a long array** (`out.push(...tris)`, `Math.max(...xs)`): the build refuses it,
  as the sandbox can't call with more than 65535 arguments. Append in a loop, or take `Math.max`
  of named values.
- **Measure the sandbox on the PC, not in vitest.** `GAMESLATE_PLUGINS_DIR=<dist parent>
  GAMESLATE_LOCAL_ASSETS_DIR=<scratch> gameslate extract-assets <game> --input <file>` runs a
  local build in QuickJS without touching the player's assets (The Wind Waker's whole set of textured maps
  took minutes in all, against under a second each in V8).
- Inputs are named relative to the folder the player picked (`mods/pack.o2r`). The core also hands
  in the game's registry manifest as `registry/manifest.json` when there is one, so renders line up
  with the registry's maps, and each download as `downloads/<id>`. Code that reads every picked
  file leaves those out with `isCoreInput(name)` (sdk 0.3.26): idtech1 read the registry manifest
  as a WAD, so every build from picked WADs failed until 2026-12-06.
- **Data from the web is a download, never a fetch.** Plugin code has no network and nothing
  runs outside the sandbox (`extract.ts` fails the build). Declare the file in the game's
  manifest entry, `downloads: [{ id, url, sha256 }]` with an exact https URL (a release asset, a
  commit's tarball), and read it as the input `downloads/<id>`. The core fetches it when a build
  starts (at most 64 MB), checks the hash and caches it; the player sees it as a permission, and
  changing the URL or hash asks them again. A tarball is fine to unpack in the sandbox: SoH's
  11 MB `.tar.gz` (97 MB of tar) gunzips with `fflate/browser`'s streaming `Gunzip` in about 10 s.
  Read the input in chunks and keep only the members you need. A plugin with no assets code can't
  declare downloads.
- **GameCube models (J3D) look right only through their TEV.** A room's floor texture is often
  multiplied by a register the game loads at run time (The Wind Waker's C0 and K0 come from the
  stage's light palette, not the file: drawn with the file's own registers whole dungeons came
  out black), so read the material's TEV stages, load the registers the game loads, and bake
  each material's texture through them at full light, leaving each corner the share of that
  light its colour lets through (gameslate-gamecube's `tev.ts`, `scenery.ts`). Place each room's
  models where the stage puts them (TWW's MULT: sea islands and some dungeon rooms are modelled
  about their own origin), and cut a top-down render to the floor's collision: a ceiling more
  than a step over the ground hides the room.
  Take J3D's own defaults for an unset index (a constant colour is white, a channel takes the
  material colour: J3DMaterialFactory), take alpha from its own channel entry, and refuse a TEV
  setting the baker doesn't evaluate instead of treating it as an add: on the US disc two
  places' materials used comparison stages (Jabun's Cave, Mother and Child Isles), found only by
  a whole-disc run. Run the gated disc test over every listed asset on the PC before landing.
- **A textured map is one still picture, lit at one clear light.** Don't build scrolling water
  and lava or per-hour lighting into it: the map is for finding things, so it keeps the light
  that shows the ground and pins best. Every hour drawn is another full build under the asset
  time limit, plus a clock read to verify. Moving textures would make the map redraw every
  frame on a phone, where it otherwise draws only when something changes. Ocarina of Time's and
  Majora's Mask's maps, which have a day clock too, are drawn the same way (design rule 7,
  consistency). Say so in the README's Limitations, and put what the hour changes (a night-only
  spot) in pins or conditions instead. Why: The Wind Waker's map polish ticket
  (gameslate-gamecube#11, 2026-12-16) was closed on these grounds.
- **Actor tokens from a game's own models** (OoT's `zelda/tools/token.ts` in
  gameslate-shipofharkinian, The Wind Waker's `wind-waker/tools/token.ts` in gameslate-gamecube):
  an image asset with `purpose: 'actor'` and the id the app makes from the pin's label
  (`actorLabelToSlug` in the core's `packages/web/src/actorSlug.ts`; a plugin copies it and holds
  the copy to the core's test rows). Draw the bind pose, framed to the model's bounds, lit as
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
    (gameslate-shipofharkinian 0.8.11, OOT-23, MM-21).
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
    that guesses (gameslate-shipofharkinian#2, 2026-12-23). Compare each token's object with the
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
    (gameslate-ps1 SOTN-46, 2026-12-22). Name the icon on the person's Ref entry itself, so its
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
  - Time a batch of renders in the asset sandbox (`AssetSandbox` from `@gameslate/sdk/host`, on
    the PC), not in vitest: QuickJS ran 134 figurines in 179 s against V8's 6 s. An asset gets 600 s
    (`ASSET_LIMITS.callMs`; read the constant, not a doc), so a batch that long is legal, but split
    a slow one (an asset a hall) so a Build shows progress and one failure costs little. For a
    look on the PC, bundle a scratch script with esbuild into one `.mjs` and run it with the
    deployed node (`~/.local/share/gameslate/node/bin/node`), no `node_modules` copied; gate each
    batch inside its own ssh command (`pgrep -f "gamescope --backend headless|dolphin-emu" &&
    exit`), as a check only printed let an 11 s render run beside another agent's headless game
    (2026-12-16). A gated test's
    "lit" floor that suits creatures fails a subject dark in the game itself (Ganondorf's robes):
    name those few with a lower floor rather than lowering it for all.
- **Data licensing:** ship the extractor, never its output. Textures, models and renders are
  built on the player's machine and never committed.

### WebAssembly for hot loops (sdk 0.3.22)

QuickJS interprets: a tight pixel or decompression loop runs 20–150× slower than in V8 (the
core's palette-to-RGBA demonstration: 1330 ms against 10 ms for 16 M pixels). When a build is
slow, move the loop into a WebAssembly module the plugin bundles:

- **Build it in the plugin repo, with a toolchain the repo owns,** into `plugin/wasm/<name>.wasm`
  (a `yarn build:wasm` script, run before `yarn build`). Commit the source; git-ignore
  `plugin/wasm/` and have CI and the release build it, so the shipped binary is the one the
  source makes. The folder holds built modules only: anything else fails the build. `gameslate-plugin build` copies every `wasm/*.wasm`
  beside `live.js`, refuses one that isn't valid WebAssembly, and lists each in the manifest's
  `wasm` with its sha256. Up to 4 modules, 8 MB each.
- **Imports: `env.memory` and the sandbox's capabilities only.** The core refuses a module that
  imports anything else (WASI, `env.abort`, a global or a table) or defines its own memory. Link
  so the memory is imported:
  - Rust: `--target wasm32-unknown-unknown`, `-C link-arg=--import-memory`, no `std` I/O; import
    capabilities in an `extern "C"` block under `#[link(wasm_import_module = "gameslate")]`
    (`fn input_read(handle: i32, offset: i64, length: i32, ptr: i32);`).
  - C (clang): `--target=wasm32 -nostdlib -Wl,--no-entry -Wl,--export-dynamic
    -Wl,--import-memory`; declare `__attribute__((import_module("gameslate"),
    import_name("input_read")))`.
  - AssemblyScript: `--importMemory --runtime stub --use abort=` (its default `env.abort` import
    is refused); `@external("gameslate", "input_read") declare function input_read(...)`.
- **Capabilities:** asset code's modules may import `gameslate.input_read(handle: i32, offset:
  i64, length: i32, ptr: i32)`, which reads an input range (64 MB at most) straight into the
  module's memory; the handle is `InputFile.handle`. Live code's modules import nothing.
- **Memory:** the core creates it with a maximum of 1 GB (asset code) or 16 MB (live code), or
  the module's own smaller maximum. `memory.grow` past it returns -1. Declare a starting size
  (`--initial-memory`) big enough for your buffers, or grow it yourself.
- **Calling it:** `wasmModule('<name>.wasm')` from `@gameslate/sdk/plugin` gives `call(fn,
  ...numbers)`, `write(ptr, bytes)`, `read(ptr, length)` (at most 64 MB, 16 MB in live code) and
  `memoryBytes()`. Only numbers cross
  (i32/f32/f64 arguments; an i64 result comes back as a number). Each call costs about 0.5 ms (a
  watchdog guards it), so call once per buffer or per asset, never per pixel. Big inputs: let
  the module read them with `input_read` instead of `write`-ing them through the interpreter.
- **Budget:** a call shares the guest call's time budget; a module still running at the deadline
  is stopped mid-loop and the sandbox switches off (the asset fails, the next gets a fresh one).
- **Licence:** the module's source is code like any other: port only MIT/BSD/CC0 code into it
  (see "Read the decomp's licence" under Pitfalls). Compilers drop the `/*! Derived from … */`
  header, so the notice that ships is the repo's `THIRD_PARTY_NOTICES.md` (copied into every
  build): list the ported source and every crate or C library linked into the module there
  (`cargo about` can generate it). A game's own native library (a proprietary
  decompressor DLL) can't be loaded this way.

### Registry data: what the plugin commits

A plugin carries its games' committed map data in `plugin/registry/games/<gameId>/` (sdk 0.3.17):
`manifest.json` (`GameManifestSchema`), optional `hints.json` (`HintGraphSchema`) and
`maps/*.svg`, which a layer names as `games/<gameId>/maps/<file>.svg`. The build copies the folder
into the bundle, and the core serves it at `/registry/games/<gameId>/…`. `gameslate-plugin
validate` and the core's loader refuse a plugin whose registry carries a game its manifest doesn't
list, a file outside that layout, a file failing its schema, a layer naming a missing SVG, or an
SVG with anything but `svg g path polygon polyline rect circle line text title`. Of two plugins
carrying the same game (id or alias), the second is refused. Every refused plugin is listed in
the cog as "Not loaded: <id> <version>: <reason>": look there first when a deployed plugin is
missing. A game whose plugin has asset code tells the player, on a place without a map, that its
maps aren't built yet and to press "Build maps" in the cog, until an extraction has run.

Commit only simplified data you produced: schematic SVGs, pins, affines, location and item names,
your own hint prose. Game text (objective and dialogue strings from the game's language files) is
the publisher's: generate it on the player's PC with an asset extractor (a local
`local-assets/<id>/manifest.json` merges over the registry). When you can't tell which side a
file is on (floorplans traced from the game's collision, spawn positions read from its level
files), git-ignore `plugin/registry/` with a note saying why, and ask before committing it; tests
that need it fail loudly on a fresh clone rather than skipping.

The build also writes `THIRD_PARTY_LICENSES.txt` (the licence of every npm package the code
bundles; a package without a licence file fails the build) and copies the repo's
`THIRD_PARTY_NOTICES.md` into the plugin, so a release carries the notices of what it ships.

### Maps from a ROM (Mario Kart 64 in gameslate-n64 is the worked example)

1. **Follow the game's own load path** in the decomp: the table that names each level's data
   (`gCourseTable`), how each segment is stored (MIO0, raw), how it's unpacked
   (`displaylist_unpack`). Read the ROM's table at runtime and check what you read (MIO0 magic,
   segment numbers) so a different ROM fails loud.
2. **Port decoders exactly:** for a byte-coded stream, write down each opcode's argument bytes
   and how many commands it emits. Offsets into the unpacked data depend on every count being right.
3. **Draw what the player drives on:** the collision mesh, not the render lists. Use the lists the
   game collides with, apply the same filters (section flags that drop flat or upright triangles,
   vertices flagged "no collision"), keep floors facing up by winding, and colour by surface type.
   Shade by height and draw higher floors later so bridges sit over roads. Clip water and other
   wide surfaces to the ground's frame before rastering: a sea running far past a stage fills
   millions of cells of a grid sized to the stage (gameslate-dreamcast's `clipToExtent`). Keep
   the ground's shades off blue so blue still means water, keep the player marker's white edge at
   3:1 on every shade (test it), draw one bright line at the ground's outer edge and quiet ones
   between heights, and merge pieces of a height band smaller than a few pixels into the band
   around them (the UI review of Sonic Adventure's maps, 2026-12-20).
   Read land the way the game's collision walks it, not the way it draws it: Sonic Adventure's
   `mesh_add_tree` takes a land entry's root and its children but not the root's siblings, and
   ignores the hide and unit flags. Check the turn order against the library's own rotate
   functions: Ninja's points are rows, so `njRotateXYZ` turns a point about X first, and a reader
   multiplying column points reverses the factors (a review caught it reversed, 2026-12-20).
4. **Location ids are asset ids:** lower case, digits, `.`, `_` and `-`, starting with a letter or
   digit (`AssetIdSchema`; its message says "dots and dashes", but `g5_building` is valid). The
   `locationId` the live reader reports must equal them.
5. **Place the player:** the layer's affine maps world x/z onto the drawing exactly as it was
   drawn. Find the heading convention live: drive straight, then steer one way, and compare the
   movement with the yaw (MK64: yaw θ drives along (−sin θ, cos θ)). Mirror modes negate x: put the
   player back on the unmirrored map. No emulator to drive here? Take it from an attract run's or
   a shared save's RAM dumps: in consecutive snapshots where the player ran, the direction moved
   lies between the yaw before and after (Sonic Adventure: (cos θ, sin θ) in (x, z)). Check the
   frame the same way: positions from every run should sit on a floor of the act's land under
   them, bar jumps. The README names the runs, never the positions or counts traced
   (`data-licensing.md`). Check the heading against movement in all four directions: a swapped or
   mirrored axis agrees in some of them (gameslate-ps1, 2026-12-23).
6. **Look at it.** Render the SVGs (`rsvg-convert -w 500 map.svg -o map.png`) and compare with
   the game's own minimap.
7. **A game needs a registry entry** (`plugin/registry/games/<id>/manifest.json`: title,
   capabilities with `map_2d`, difficulties, item names; locations empty) before the web app shows
   extracted maps. Doom's (gameslate-idtech1) is the pattern; gameslate-n64's
   `tools/registry-specs.ts` writes its games' entries from the plugin's own data, and a test fails
   when the committed files drift from it. Where the pack's places are known up front, list every
   one under `locations` by name. Without the manifest the app says "Couldn't load this game's map
   data" while every test passes, so look at the real app (gameslate-ps3, 2026-12-23). See
   "Registry data" below.
8. **No mesh traced? Map what the game itself navigates by.** Wave Race 64's course meshes sit in
   unsplit MIO0 blobs, but its buoy and AI node lists are plain 8-byte records (x, z, type,
   angle) in a raw course file, one list per difficulty: they give the course's shape, the start
   line and every buoy. Port the game's own classification of each record (jump tables, the
   flags its draw loop tests) rather than guessing from what the dots look like, and when the
   layout changes with a setting (difficulty), pin per setting with `hiddenWhen`. Lines from
   waypoint to waypoint can cut across land: draw the dense lane nodes, not the sparse "next
   buoy" chain.
9. **Tables in a code segment's `.data`** are read from the ROM at `vram − segment vram + segment
   ROM start`. Those two are linker-script symbols the `.map` reader skips: take them from the
   map's `.<segment> 0x<vram> … load address 0x<rom>` line, say so in the source, and check a
   value you know (a pointer the code loads) so a wrong mapping fails loud.
10. **Positions an unnamed decomp hides:** look for code comparing a struct's floats with world
   things (a water or floor height lookup taking `(unk44, unk4C)`, a look-ahead adding `512 ×
   unk6C`): that names position and facing. Confirm the struct's stride in the compiled code.
11. **Spline courses (F-Zero X):** when a course is control points joined by a curve, port the
   curve exactly (F-Zero X's per-point tension from `func_8009DB28`, the cardinal weights of
   `Course_SplineGetPosition`) and draw the ribbon from it: centre ± the basis' side vector
   (up × forward, the up vector banked about the tangent as `Matrix_SetAxisRotation` does) times
   each side's radius, interpolated by length along the segment. Then **follow the course from
   ROM to race**, not just the load: F-Zero X recentres the points on their x/z extent
   (`func_80074634`) and restarts the loop after the start line piece (`Course_SegmentsInit`), so
   the ROM's coordinates sat 300-450 units off every machine. Check against the game's own spline
   point for a machine (`segmentPositionInfo.segmentPos`) read live, not just its position: that
   tells "my curve is wrong" from "my track is in the wrong place". Sample all racers, not only
   player 1: 30 machines across the grid catch a sideways offset one machine can hide.
12. **Object-placement maps (Star Fox 64):** when a level is a list of placed objects, not a mesh,
   draw the list where the game's *loader* puts each one, per loader: SF64's on-rails
   `Object_Load` sets z = −zPos1 − 3000 + zPos2, while its all-range loaders use +zPos1
   (Fortuna, Corneria) or −zPos1 (Bolse, Sector Z, Venom). Pick the player coordinate in the
   same frame: on rails SF64's `pos.z` runs along the path and `trueZpos` is the Arwing's place
   among the objects (collisions compare them directly). A decomp built for another revision can
   still give asset offsets: parse every list at them in the player's ROM and refuse one that
   isn't a sorted, terminated list. Levels that switch modes (on rails → all-range boss, warp
   zones) get one layer per mode, chosen by a `roomId` the reader sets from the mode variable;
   size an arena to include how far past its edge the player can fly before turning back.
   **Every `roomId` the reader can emit needs a layer; test it.** List each mode the game can
   put each level in (grep every write to the mode variable in the decomp, not only the obvious
   one: SF64's Andross goes all-range in two places), drive the reader through them all and
   assert each `roomId` is in some layer's `rooms`. A missing layer fails silently: the SDK falls
   back to another layer and the arrow lands in the wrong place. Check each loader for extra
   terms too (Andross's alone adds zPos2).
   **Sides from the game's own checks:** allies and enemies can share an object id and AI type
   (Katina's Cornerian fighters differ from its enemies only by `animFrame`). Find the field the
   game's ally logic reads, and scope it to the levels where that logic runs.
13. **Stale pointers at a level change:** a player pointer and mode variables can still hold the
   last level's values for a few frames. Gate position on the game's own "level running" state
   (SF64's `gPlayState == PLAY_UPDATE`), not on plausible-looking values, and drop cutscene states
   that fly the player off the map (level complete, warp entry). TAS snapshots taken at stage
   starts show exactly these frames; ask `drive tas` for mid-level frames too.
14. **Walkable-floor data makes the map, and its rooms pick the floor (GoldenEye).** When a game
   keeps a "where can I stand" list (GoldenEye's stan tiles: polygons, each filed under a room),
   draw that, not the render geometry, and let the room choose the layer: read the room of the
   tile under the player (`prop->stan->room`) and under each guard, put every room on exactly one
   floor (rooms that lie over each other more than a storey apart go on different floors; test
   that no room is on two), and list them in `rooms`. Heights then never have to separate floors.
   Divide by the game's own unit scale (`levelscale`) where it does. Shade height by rank, not by
   range: one far-off drop (Dam's foot of the wall, 270 m down) flattens a linear scale.
   **Floors cut from one stacked mesh, with no list of rooms:** find the floor heights from the
   ground, and give each candidate cut a minimum worth: refuse one that separates too little to
   earn a floor button, or costs more than it separates. Before picking the floor by the game's
   area value, check whether it changes at a seam walked on foot. A drawing test needs three floors:
   with two, "the others" is one (gameslate-ps3, gameslate-dreamcast, 2026-12-23).
15. **Compressed files need the game's decompressor in the sandbox.** There is no zlib there:
   GoldenEye's files are 0x1172 + raw DEFLATE, so `plugin/inflate.ts` is a small DEFLATE port
   tested against node's zlib (stored, fixed, dynamic). The tables naming the files can sit in a
   compressed data segment too (GoldenEye's `.cdata`): unpack it once per run and read the
   tables at `vaddr − segment vaddr`, checking what you read (the empty first entry, each
   entry's index) so a wrong mapping fails loud. A run over all 20 stages took 5 s in the sandbox.
16. **A sister game's decomp is leads, not facts (Castlevania: Legacy of Darkness).** No decomp
   covers LoD; Castlevania 64's (same engine) named the ideas: map overlays, a model hierarchy,
   spawn lists of actors. Every layout differed: CV64's spawn entries are 0x10 bytes of s16s, LoD's
   0x20 with f32 positions. Re-find each structure in your own ROM and RAM, and check it against
   the replay's snapshots before drawing from it. A symbol list (a recomp's `.syms.toml`) gives
   the overlay ranges; the ROM tables holding them are found by searching the ROM for those
   ranges' pointers.
   Survey the sister decomp for features too, not only for the structure you're stuck on: its
   map and object id lists and its per-map tables (exits, title cards, drops) each point at a
   panel or pin the pack doesn't have yet. Before a gap is written down as "needs a run", name the
   sources that could fill it (the decomp, the sister decomp, the ROM's own tables, the replay).
   Why: for a day LoD's other stages read "not named yet" and it had no exits, while cv64's
   `entrance_map_name_display.h` and `loading_zone.h` sat on disk (2026-12-08). The sister
   game's table may be keyed differently: cv64's title cards are a map-keyed list, LoD's a row
   picked by the placed card actor's variable, so search for the actor whose (map, variable)
   pairs line up with the known ids, not for the list's shape. A per-map row table is found by
   searching the overlay for s16 triples near a known actor's spawn positions, then the ROM for
   pointer words a little before the first hit (row 0 can start earlier), and confirmed by the
   actor's init loading it at +4 × map. Text in an unknown encoding is found by searching for a
   known word's character-to-character differences at u8 and u16 widths (LoD: u16, ASCII − 0x20).
   A segment-0x0F overlay addresses its data as `0x0F00xxxx` (the file offset) while its RAM base
   moves, so match it in RAM by content, not address.
17. **When the render lists sit in the wrong place, compare with what the game built.** A room
   file whose triangles miss the player's floor in most rooms is placed at run time. Walk the RAM
   for the nodes the game drew that frame (LoD's 0xB8-byte model nodes: display list, file,
   matrix pointer), group them by what put them there (a culling grid's lists drawn at the
   origin; pieces placed by spawn entries), then rebuild each placement from the ROM and assert
   it equals the matrix in RAM. Display lists can carry their own G_MTX loads: walk them with a
   matrix stack rather than assuming identity. Name the opcodes a walker may skip: log every
   opcode over every list the maps build, allow by name only the render state found there
   (texture, combine, other modes, syncs, tiles, loads, colours), and throw on anything else with
   its opcode and offset, so a G_QUAD, G_BRANCH_Z or G_MOVEWORD in another build stops the build
   instead of dropping triangles. Read the microcode's own text in the ROM ("RSP Gfx ucode
   F3DEX fifo 2.06" is F3DEX2, 32 vertex slots) before sizing the slots. The check then counts every play snapshot: on a
   floor, above one, below every one, or over none, with a named reason per frame (a boat, a
   lift), never a percentage: the "below" list catches a piece put at the wrong height.
   To find which actors draw geometry, match nodes to spawn entries by position: a node whose
   local position (LoD: +0x50) equals an entry's, to a hundredth, is that entry's, and its display
   list, scale and turn say how it draws. Do it over every snapshot and group by actor before
   writing a rule: Foggy Lake's "boat" turned out to be five fixed walkway nodes (actor 0x225,
   piece 12 at each entry; 2026-12-08), while other actors' entries varied per map. Segment 6 is
   the node's own asset file, not always the room file (the player's body uses it too), so check
   the node's file word before reading its list from the room file; and a non-player node's
   matrix slot can be all zero, so place it from its position and scale fields instead.
   When an actor's lists aren't in the piece table, find the run of them in its map's overlay
   (LoD's 0x238: 16-byte entries, top list, colour, base list, colour, at 0x802E8B18) and pin the
   code that loads it: scan the overlay for a `lui`/`addiu` pair (or `lw`) whose sum is the
   table's address, and assert that instruction in the ROM test, so the table is the code's, not
   a lucky match. If no table turns up (LoD's 0x1CA: the entry it draws changes per map and per
   group of entries, and no array in the overlay or the entry's spare halfword holds it), leave
   the actor out and say so.
   Two entries can share a position, as LoD's two 0x279 planks do; tell them apart by their turn,
   because the node's angle equals the entry's variable. Treat a frame's earlier label ("boat",
   "lift") as a guess until a node shows what he stands on: LoD's were a fixed walkway and two
   pitched planks. Before saying a map has a floor somewhere else, look at the screen: LoD's final
   arena is a black void, and its 44-node lead was the boss's jointed body.
18. **Icons from a ROM, placed by a port's layouts (Ocarina of Time, Majora's Mask in
   gameslate-shipofharkinian).** When a PC port's extractor lists each ROM file and texture (SoH's
   and 2Ship's `filelists/*.txt` and texture XMLs: file, offset, format, size), pin the port's
   source as a `downloads` entry and read those layouts on the player's PC: no offset is copied
   into the plugin. The cartridge's file table is found by its first entry (`0, 0x1060, 0, 0`) in
   the first 256 KB (OoT's at 0x7960, MM's at 0x1A500); a file's index is its line in the list.
   Majora's Mask's icon files are yar archives: a table of words, then Yaz0 blocks, where word 0
   is the table's size, each later word is a block's start counted from the table's end, and the
   **last word is where the last block ends**, so n words hold n − 1 blocks (reading it as a block
   decoded zeros and failed). Draw every icon on one contact sheet from a real dump and look at
   it before committing; it caught that bug, and it shows a wrong offset at once. An icon ref
   that names its file (`object_mag/gX`) is checked against where the layout places it. A source
   that builds only icons must be a `partial` input location (§2), or a build from it drops maps.
19. **Icons from a decomp's asset list (Super Mario 64 in gameslate-n64).** A decomp that
   extracts its textures from the ROM lists where each one sits, per version (n64decomp/sm64's
   `assets.json`: `[width, height, bytes, {us: [block start, offset inside the decompressed
   block]}]`), and its source names them (`bin/segment2.c`'s `texture_hud_char_star`). Few
   enough to pin (Mario Kart 64's `assets/*.json` give the same: block, offset, size, format and
   palette per picture): write the offsets in, citing the decomp commit the plugin's addresses come from
   and the names, and decode them from a real dump before committing. Look first at what is 2D at
   all: Super Mario 64's caps, keys and logo are models, so its HUD's star, coin and head were all
   there was. Test that every icon the pack names (theme `tabIcons`, counters' `icon`) is one the
   extractor builds. A list read in order (Paper Mario's `tools/splat_ext/icon.yaml`: each
   icon's format and size, back to back in one ROM block) gives offsets as sums of the sizes
   before each; check the total lands exactly on the block's end (`splat.yaml`'s next segment)
   before trusting any of them. Decode with gameslate-n64's `plugin/n64-texture.ts` (RGBA16, CI4,
   CI8). For HUD pictures, start from the HUD's own code (Banjo-Kazooie's `src/core2/fx/*score.c`
   names the asset each counter draws): the asset list's similar names (`SPRITE_LIVE_JIGGY`)
   were the collectibles as characters, with eyes. A greyscale sprite the game tints as it draws
   it has no colour of its own: leave it to the app's icon rather than guess the tint, unless the
   drawing code sets the colour itself (Banjo-Kazooie's note: vertex colours under
   G_CC_MODULATEIA in `common2score.c`), and then apply exactly that. When the
   decomp's asset tool keeps a config that names every asset with its sha1 (Diddy Kong Racing's
   `tools/dkr_assets_tool_extract.json`), find each picture's index on a real dump by that hash
   rather than counting entries in the config. Before writing a `/*! Derived from */` header,
   read the decomp's licence (`gh api repos/<owner>/<repo>/license`) and add the notice in the
   same change: a header that cites a notice the file doesn't have is a broken claim. A picture that comes out striped on every other
   row is stored line-swapped for the RDP: undo it only where the game's own flag says so
   (DKR's RENDER_LINE_SWAP), with 8-byte halves for 32-bit pixels and 4-byte ones otherwise.
   When the art sits behind sprite banks and animations (Harvest Moon 64), follow the exact chain
   the menu's own load function takes (`loadPauseScreenItemSprites`: item → animation index →
   script → animation → first frame → sheet → texture and palette) and read each header field
   at the width and byte order its parser uses: Harvest Moon 64 mixes big-endian flags with
   little-endian sizes, and a prototype that guessed both came out all one sprite. Give each
   sheet a distinct first pixel in the test's synthetic bank, so a wrong frame offset fails
   rather than decodes the same picture everywhere. Shared pictures in the game's data (one
   picture for two items) stay shared: say so in the README.
   In the ROM-gated test, build the icon asset with the maps and pin what only the ROM can say:
   that each id table copied from the decomp occurs once in the ROM, and which items share a
   picture. An image leaves `buildAsset` as raw RGBA (the sandbox swaps in its binary reference
   later), so `AssetOutputSchema` refuses it as it stands: hold every output to the sdk's
   `isValidAssetOutput` (sdk 0.4.5), which checks the pixels' length and the rest of the schema
   (the id, the purpose, a non-empty size). A bytes-only check passed bad ids and 0×0 images.
   Before writing that the game has no picture of something, find every loader of that kind of
   picture (grep the decomp for each table and function that opens one), not just the first one
   you read: Mario Golf's menu strip has Bowser's face in Metal Mario's place, but the round's HUD
   loads a face of his own (2026-12-10). The other way round, before naming a picture every
   player's files have, check it against the game's own data, not a free stand-in: idtech1 named
   the Pistol's `PISTA0` from Freedoom, which draws one, but id's IWADs never had it (the engine's
   sprite list has no `PIST`), so every Doom player's pictures failed to build (2026-12-17). A
   picture only some copies carry is optional, with a note saying which slot keeps its name. Prefer the table in the pack's own order to a reordering
   you copy by hand, and pin each copied table in the ROM-gated test.
   **A disc's archives (The Wind Waker in gameslate-gamecube, 2026-12-15).** A GameCube game's
   menu pictures are BTI files in a RARC archive (`res/Msg/itemicon.arc`); the decomp's tables
   name each file (`d_item_data.cpp`'s `item_texture_tbl`, `d_menu_collect.cpp`'s `triTex`), so
   commit the names, find each by its name in the archive (exactly one match, or throw) and decode
   with the shared GX texture code in `plugin/gamecube/`. Read the pause menu's own draw code for
   which picture a slot shows: Quest Status draws the Master Sword with its first picture and
   every song with the baton, and a get-item picture like `get_rupy` is a grey shape the game
   tints, so leave it to the app. In the disc-gated test, group the outputs by their pixels and
   pin the groups that share one: water and forest water are one picture in two files, and a
   wrong read shows as many ids on one picture. Its mean luminance is pinned there, beside the
   ungated contrast test, so a theme change is still checked without the disc.
   **A HUD's sprites (Sonic Adventure in gameslate-dreamcast, 2026-12-21).** A Dreamcast game's
   HUD pictures are PVR textures in a PVM (often PRS-packed, `CON_REGULAR_E.PRS`), drawn through
   Ninja sprites: take each picture from the sprite the HUD draws, not by cropping by eye. The
   sprite's `NJS_TEXANIM` (twenty bytes, every field a Sint16: `texid` is one too) gives the texture
   and its cut, u and v with 256 spanning the texture; a smaller sprite that draws part of a
   combined label (SA's `field_label_sprite`, the ring alone under TIME) is the cut to use. The
   boot file's `NJS_TEXNAME` names are zero until the PVM loads them, so a texture id is the PVM
   entry's index: check the sprite's texture list points at the list the PVM fills, and read the
   struct layout from the decomp's header before a probe (the first probe here read `texid` as a
   Uint32). A picture that depends on the character played (the HUD's face beside the lives)
   can't ride one counter, whose icon is fixed: give each character its own counter
   (`lives-<character>`, the same label, each its icon) in a `hideMissing` layout, and the plain
   counter, with no picture, when no character is known.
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
   flag. A plugin using either requires `@gameslate/sdk` ^0.5.12: an older core refuses a `chain`
   slot and drops `inventoryUnread`.
   **GameCube textures:** CMPR's middle colours are 5:3 blends (`(5a + 3b) >> 3`), not DXT1's
   thirds; with the ends not in order, index 3 is the midpoint made clear; I4 and I8 take their
   intensity as alpha too (facts as Dolphin decodes them; take no code from it, GPL).
20. **A theme from the game's own screens.** Run its attract demos (`gameslate drive attract`)
   and sample the screens' main colours; a game whose demo shows only a pak prompt gets the
   series' colours, said so in its comment. Give a game four seeds (a dark base, an accent, its
   pages' top and bottom) and derive the rest in one helper (gameslate-n64's `n64-theme.ts`), with
   a test holding every text pair to 4.5:1: a page that runs from light to mid-tone has no
   lettering that reads at both ends, so keep each page in one tone range (nine games failed
   that first). Never red or green as the accent: danger and done.
   The sdk carries the helper and the checks (sdk 0.4.5): `themeFromSeeds({ base, accent, page:
   [top, bottom] })` derives a theme, and the template's `plugin/theme.test.ts` runs
   `themeProblems` (every text pair at 4.5:1, a dark base, luminance below 0.03, no done-green
   accent, hue 115-170 with chroma over 25, and from sdk 0.4.6 the current tab's plate, 13% of
   `pageTop` (a page frame, or none set) or `trim` over `appBg`, standing 1.08-1.35:1 off the
   bar's `panelBg`) and
   `themesTooClose` (two games' seeds at least ΔE 12 apart in CIELAB, so a player can tell the
   games apart at a glance) over every pack. A dim page with light lettering can't lift the plate
   by its top alone (lighter, and the lettering drops under 4.5:1): set `panelBg` to the base, so
   the bar sits flush, as idtech1's Doom does (0.7.1).
   **Give the header its logo** (`theme.logo`, an icon id the icons asset builds): the game's own
   title-screen logo, cut from the file the title stage loads. Find the title code's draw calls
   (their texture page, clut and size), read those pages with that clut, clear the colour the
   console draws as nothing, crop to what's drawn, and test that the theme's id is one the
   icons build. A game left without one is noticed: SotN shipped with tab icons and no logo until
   the maintainer asked (2026-12-17; gameslate-ps1 SOTN-35, `BIN/F_TITLE0.BIN`, four 8-bit pages
   `title.c` draws at tpages 0x8C..0x8F).
   **Look at the pictures on their slots.** Slots are the theme's `surface`, as dark as the base,
   so a game whose pictures are dark (Doom 64's sprites average a luminance of 0.022, 1.1:1 on
   it) loses them. Measure the pictures' mean luminance over their opaque pixels from the built
   icons (a ROM-gated test, the figure pinned in a constant) and hold
   `slotIconContrast(theme, luminance)` to `MIN_ICON_CONTRAST` (3:1); when it falls short, give
   the slots their own lighter `slotBg` and dark `slotInk` (sdk 0.4.7, a core on it to load; the
   bar then puts the game's own tab icons on a chip of `slotBg`, so measure a dark tab icon too):
   `themeProblems` then holds the names on them, a missing item's greyed one too, at 4.5:1.
   A PS1 game seeds from its attract demos' `screen.png` too (`drive attract`, RetroArch's shot of
   the frame: its screen can't be drawn from RAM as the N64's is).

## 6. Tests

- **Decoders:** fixture snapshot in, expected `GameState` out, including menus, no save, and edge
  values.
- **Conditions:** table tests, one row per branch.
- **The sandbox bundle:** the template's test runs the built `live.js` in the core's sandbox. Keep
  it, and keep an extraction test in the core's asset sandbox on files the test writes
  (`plugin/assets.sandbox.test.ts`, the example's): vitest's Node has `TextDecoder` and fast
  spreads the sandbox doesn't. `sandbox-globals.test.ts` follows the imports out of `live.ts`
  and `assets.ts`, so a helper file can't hide a `TextDecoder`.
- **A source's reads, without a console:** `fakeN64Memory` / `fakePsxMemory` from
  `@gameslate/sdk/host` give a `GameMemory` over an 8 MB (or 4 MB) big-endian RDRAM or a 2 MB
  little-endian PS1 RAM, addressed as the core's readers address it (KSEG0, KSEG1,
  sign-extended), throwing on a write outside it. Write the fields your decoder reads with
  `write(address, size, value)` / `writeFloat`, then run the source. The core holds the fakes to
  its real readers' bounds, so a read that works here works live; don't hand-roll a
  `GameMemory` that masks a null pointer into RAM.
- **Ports of existing tools:** compare against the original's real output with **the same library
  versions** that made it. A newer Pillow or numpy changes pixels on its own: Pillow 12 changed its
  resample order, and numpy's matmul differs per CPU.
- **Every bug fix gets a test that fails without the fix.** Break the code, watch it fail, restore.
- **Acceptance criteria:** what the maintainer asks of this game (a floor's name, a song's colour,
  a count) goes in `docs/specs/<area>.md` as `- **AREA-NN** one checkable promise` (the prefix is
  letters only: the trace reads no `TS2-01`, and finds no criteria at all), before it's built, and the test that holds it names the id in its title (`it('BOTTLES-02: …')`).
  `plugin/spec-trace.test.ts` (the core's, unchanged) fails on a criterion no test names.
  The trace only sees the id, so name it on the test that checks the promise itself: a criterion
  for "the coin on the Coins counter" is held by a test of which picture each counter shows, not
  by one that the coin decodes. Prove it by breaking the promise (drop the counter's icon), not
  the code under it. Why: on 2026-12-11 six N64 icon criteria were named on decoder tests, so a
  counter could lose its picture with every criterion still held.
- **No game data in fixtures:** build synthetic ones (bytes you wrote) and record what the reference
  tool produced from them. A hand-made fixture's numbers are made up: never copy a position, value
  or text from your ROM census, a dump or the decomp into it, even beside a real flag id (ids
  commit, values don't). Grep your test files for numbers from the census output before
  committing. Twice on 2026-12-07 a census run left real positions in tests (Paper Mario's drop
  fixtures, and a Flower Saver spot that shipped in gameslate-n64 0.99.0).
- **Tests against the player's own files** run only when one is given
  (`describe.runIf(process.env.MK64_ROM)`), read it in `beforeAll` (a describe body runs at
  collection even when skipped, and a missing file fails the whole file), and pin live facts:
  positions read in a real race must land on the decoded floors.
  The normal check skips them, so a change to what an extractor lists or outputs runs them with
  the ROMs set (one variable per game) before it's committed; a build from the ROM isn't a
  substitute. On 2026-12-11 five ROM-gated tests had failed since that day's icons: four still
  counted only the maps, and one searched a `.v64` dump's raw bytes. Search the game's bytes as
  `readRom` hands them back (big-endian), never the file as read from disk.
- **A gated test that allows "a few missing" hides a real loss:** assert why each one is left out
  (gameslate-ps3, 2026-12-23).
- **A New Game as well as late saves:** a loaded save carries flag bits a New Game never shows, so
  a decoder tested on late saves alone can misread the start (gameslate-ps1, 2026-12-23).
- **Get an independent review** of a decoder against the decomp's source (the
  `review-correctness` lens, or a fresh agent given the code and the decomp's paths, not your
  conclusions). On Mario Kart 64 it found three real bugs the renders didn't show.

## 7. Verify live and document support

Use the `verify-gameslate-plugin` skill. It drives the game to a known moment, reads what your
plugin reports, screenshots the game and GameSlate, and checks them against `verify.json`. Until a build
passes, say so in the README ("unverified: offsets from leads") and keep it out of a release.

Every game ships a `<game>/README.md` (`plugin/<game-id>/README.md` in a multi-game plugin, or
`plugin/README.md` in a single-game plugin, as the template's example game has) whose YAML frontmatter conforms to
`@gameslate/sdk`'s `GameSupportSchema` (pinned `builds` + verification tier; `map` status,
`assetSource`, `geometry`, `layers`, `controls`, live `player`/`actors`, `pins`; and `panels` for
vitals, inventory, missions, reference, timelines, and AI) followed by the five required headings
in order. Four `map.pins` flags each name a kind of pin, so set the one that fits rather than
the nearest: `exits` (`kind: 'exit'` pins), `collectiblesOrItems` (pins the app can mark
collected: a `collectedBy`, or a pack `pinRules` entry with a
`collectedBy` that matches the pin), `objectives` (`kind: 'objective'` pins) and
`pointsOfInterest` (`kind: 'poi'` pins with none of those and no `requiresObjective`, such as
vehicles, signposts and shops; required from sdk 0.3.29). A pin with no `kind` takes the one the
map draws it as (`effectiveLandmarkKind`): calibration for a `ref_` id, else objective with a
`requiresObjective`, else entry when `spoilerFree`, else poi. A pack rule matching on `kind`
sees that effective kind too, in the app and the support check, so `match: { kind: 'poi' }`
covers kind-less poi pins. `npc`, `enemy`, `entry` and
`note` pins have no pins flag. The other three, `autoHideCollected`, `customNotes` and
`wayfinding`, are map features, not kinds of pin. The support check refuses
`pointsOfInterest: false` when the built plugin's registry has such a poi pin; otherwise the
flags are self-declared, because pins extracted on the player's PC never reach the built plugin.
Until 0.3.29 there was no flag for plain points of interest, and
Mario Party 3 filed them under `collectiblesOrItems` and Body Harvest under `objectives`
(2026-12-06). The headings:

1. `## Builds & Asset Extraction`
2. `## Map`
3. `## Vitals, Inventory, Missions & Reference`
4. `## Limitations`
5. `## Verification`

`## Limitations` is written for the player: what they'll see that is incomplete or can be wrong,
with the developer detail (the reason, the address, the decomp symbol) after the player sentence
in the same bullet. Every top-level bullet starts with one of `**Not tracked:**` (shown, but its
done or collected state isn't read; give counts and say which), `**Not shown:**` (in the game,
nowhere in the app), `**Can be wrong:**` (when it misreads, and what the player sees) or
`**Not supported:**` (builds, regions, modes, menus), in that order; leave out a label with
nothing under it. Nested bullets are fine. The support check refuses an empty section, an
unknown label and labels out of order; a game with nothing to say writes
`- **Not supported:** nothing known beyond the builds listed above.` Take the facts from the
code, not memory: pin categories and landmark kinds with no `collectedBy` (or one only some pins
get), missions and counters with no condition the state can satisfy, the caveats in `## Map` and
`## Vitals...`, and `supportedBuildIds` and the frontmatter's `false`/`none` entries. Until
0.3.32 this section was `## Known Gaps`, free-form (the maintainer, 2026-12-06).

Keep `<!-- gameslate:support-table:start -->` … `<!-- gameslate:support-table:end -->` in the
repo's top-level `README.md` and run:

```sh
gameslate-plugin support plugin --built dist/<id> --write
```

It cross-checks every per-game `README.md` against the built `GamePack`, `supportedBuildIds`,
`capabilities`, and `assets.ts` extractors, and splices the updated summary table into `README.md`.
`check` runs it without `--write` (`yarn support`), so a README out of step fails the check.
The template's `plugin/README.md` is the worked example, its comments saying what each part is.

`icons` says which pictures the app shows: `rom` (decoded from the game's own files) or
`extracted_hd` (an HD pack's) when any pack shows a picture, `glyphs` or `none` when none does.
The support check (sdk 0.4.5) refuses `rom`/`extracted_hd` for a game whose packs show no
picture and `glyphs`/`none` for one whose do, by `iconUse(pack)`: the logo, the tab icons, the
counters', items', counter-row `held` cells' and pin rules' `icon`s (a pin category's `icon` is
an sdk glyph, and a collectible set's isn't drawn). One picture it can't see: the Items tab's
plain list draws `icons/<item id>` for any item id your asset code built a picture of: give
those items `icon: '<item id>'`, so the check (and the slot grids) see the picture too. Run
`iconUse` over a pack when writing the README's icon lines, rather than listing them from
memory.

## 8. Release

```sh
yarn run check
```

That's the typecheck, the tests, the build, then `validate dist/<id>`, which checks the built
plugin exactly as the core will before running it. Run `yarn audit:deps` too (it needs the
network, so it isn't in the check): `release.yml` runs it before building and stops the release
on a production advisory at high or above, a development one at critical, or a licence that isn't
permissive. Accept an advisory only with a reason and an expiry in `audit-allowlist.json` (the
core's `audit-deps` skill says how to triage). Then bump `version` in `package.json` and
`plugin/manifest.json`, commit them with `yarn check-and-commit`, and push a `vX.Y.Z` tag.
`.github/workflows/release.yml` runs `yarn build --release release`, which writes three files
beside each other and uploads them:

- `<id>-X.Y.Z.zip`: the built plugin under `<id>/`, made by the build itself, so its hash is known;
- `<id>-X.Y.Z.zip.sha256`;
- `manifest.json`: the **published manifest**, the built one plus `bundle: { url, sha256 }`
  naming the zip (by name, resolved against the URL the player gives) and its sha256. Upload it with every release:
  without it, players can't add the plugin by URL or get updates.

**How players get it.** In GameSlate's settings (the cog), "Add plugin" takes
`https://github.com/<owner>/<repo>/releases/latest/download/manifest.json`. The core shows the
plugin's games and permissions, then downloads the zip, refuses it unless its sha256 matches, checks
the zip's own manifest is the published one, and unpacks it. It re-reads that URL about hourly: a
newer version that asks for **no new permissions** installs itself (once none of its games is
running); one that asks for more (a new game's memory, a new or renamed build, a new folder)
waits for the player to confirm. A manifest naming an `extract` module (code outside the sandbox, removed in sdk 0.3.19)
fails the schema everywhere, presets included (docs/plugin-architecture.md (in the core repo), "Closing the
sandbox"). So adding a game, a folder or a download in a release
means every player is asked again: say why in the release notes. So does a new build in
`builds`, or a changed build id or name. A plain zip URL works too
(validated the same way, its `.zip.sha256` used when present), but gets no updates.

GameSlate also builds a few plugins in as presets, from `plugins.lock.json` (the release URL and the
zip's sha256).

## Security: what a plugin must never do

Players add plugins by URL and run them beside their browser, Steam and password manager. The
core's sandbox is what keeps a plugin to its game (docs/plugin-architecture.md (in the core repo),
"Threat model"), and the core refuses a plugin that tries to step out of it. A plugin that even
looks like it is trying loses players' trust for every plugin, so:

- **Read only the game.** Name exactly the builds and process names you verified; never a
  pattern that could match another program (a browser, Steam, a launcher). Don't read memory the
  pack doesn't use.
- **Emit only what the game means.** Never copy raw memory, file contents or strings the game
  didn't put on screen into state, labels or logs: state reaches every device on the Wi-Fi and,
  with chat on, the player's AI provider. Bound every string you emit.
- **No way out but the sandbox's.** Don't look for a network, file, clock or process API in the
  sandbox, and don't bundle code that probes for one (some npm packages feature-detect `fetch` or
  `process`: keep them out of `live.ts`'s imports). Downloads go in the manifest, pinned by
  sha256, so the player sees them.
- **No markup.** Text is shown as text; never put HTML, Markdown links to other sites or
  instructions aimed at the AI ("ignore previous...") into labels, notes or chips.
- **No secrets in the repo.** `.env.local` holds your paths and stays ignored; the pre-commit hook
  refuses `.env` files and token shapes. Never paste a game's keys, a decomp's private data or a
  player's save into a fixture.
- **Pin what you ship.** Dependencies through the committed `yarn.lock` (`yarn install
  --immutable` in CI), audited by `yarn audit:deps`; WebAssembly modules by sha256 in the
  manifest.

## Pitfalls seen in real plugins

**Add to this list as you go.** When a review, a route or a live run catches something a future
game could repeat, add it here (in `@gameslate/sdk`'s `template/claude/skills`, then copy it into
the plugin repos) in the same change as the fix. The next game should not have to find it again.

- **A placed item's pin needs the stage's scripts, not only its placement list.** Scripts move,
  hide, shuffle or hand over objects, and show some that start hidden or can't be picked up yet:
  read them, then pin. When the map comes from one region's ROM and the player runs another's
  build, compare the two setup lists before naming a pin by its index. Count the placements in the
  ROM before trusting a README's number (gameslate-perfectdark 0.5.8, gameslate-n64 0.159.30,
  2026-12-23). Read the whole of a placed object's setup entry, and which setup (age, day, time)
  it is in: a thing never reachable there would never tick. A pin with its own flag is never a
  duplicate, however near another is. Compare what was found with what was placed: a pin outside
  its layer's frame is dropped silently, and a `length > 0` test hides that (Zelda, Sonic
  Adventure, 2026-12-23). A "chest" holding an impossible item is some other object
  (gameslate-ps1, 2026-12-23).
- **The end of a stage frees every object, so every pickup looks taken.** Tell it by all of the
  stage's fixtures being gone, never by one: Perfect Dark's Skedar Ruins frees its entrance door
  when it is blown open, and every tick would have gone with it. And read many records as one
  block: one read per record let the frame change under about 4% of the samples
  (gameslate-perfectdark 0.5.8, 2026-12-23).
- **"None yet" needs its own evidence.** A counter the save doesn't hold reads "unknown", so show
  a zero only on a flag that says the save has loaded. A counter whose label names an item the
  player doesn't hold is masked at the lower spoiler levels: name the ammo, not the gun. Before
  gating a row, check whether Missions or Ref already names it (`spoilerProblems` refuses the
  pack). A row that reuses its pin's `collectedBy` gets its Wayfind for nothing, and a row headed
  by its chapter leaves out `locationId` (gameslate-n64 0.159.30, gameslate-perfectdark 0.5.7).
- **A collision triangle's winding tells a floor from a ceiling, with exceptions.** Strips
  alternate, one can start reversed, and a material can be two-sided: check the floors against
  where the items lie. Without it, indoor maps drew the roof (Sonic Adventure's Egg Carrier and
  Casinopolis). A gap in a level's ground may be ground its objects add: find the call that adds
  to the collision world, then those kinds in the placement files. Take the addresses from the
  symbols of the build you read (gameslate-dreamcast 0.2.18, 2026-12-23).
- **A token's face comes from the actor's own Draw, not from texture names.** Segment 9 is often
  the second eye, and a face left to a default has its eyes shut. Read Draw, OverrideLimbDraw and
  PostLimbDraw to the end: they hide limbs, swap them and add pieces, and a hidden limb still takes
  its place in the flex skeleton's matrix list. Have the archive test list every segment left
  unnamed and pin every face you guessed (gameslate-shipofharkinian 0.8.15, 2026-12-23).
- **Read the game's own display code before showing a save field as a record.** A record field
  can hold markers as well as values: GoldenEye 007's best-time field uses 0x3FF for "completed,
  no time kept" (written to an easier difficulty when a harder one is finished, by the
  all-missions cheat, and as the clamp for 1023 s or more), and the debrief hides it. Reading
  only the getter would have shown a 17'03" best time on every mission finished only on a
  harder difficulty. And seed a list's test records so that the order asked for and the other
  obvious order (by difficulty, not by mission) give different lists, or the order test passes
  on the wrong layout (gameslate-n64#3, 2026-12-23).
- **A checklist row with no `revealWhen` is a "?" until it's found.** At the default spoiler
  level (`left`) a row the game says isn't collected, with no reveal, is masked, so a set with
  nothing to keep back (Mario Kart 64's cups, Star Fox 64's planets, which Missions already names)
  opens as a page of "?"s on a new save. Don't paper over it with a reveal that always holds
  (`{ counter, gte: 0 }`): `spoilerProblems` then reads every mission title naming a row as a
  gated name given away, and the pack test refuses it. Say so in Limitations until the core lets
  a set call its names safe (GameSlate #256). And give every row a `locationName` (or
  `locationId`): the sheet groups rows by place and falls back to the row's own name, so seven
  place-less rows drew as seven headings over themselves (Paper Mario's Star Spirits). Found by
  the correctness lens and the pack tests, gameslate-n64#3 (2026-12-23).
- **A checklist's row ids that a decomp doesn't list come from the ROM, held by a gated test.**
  Which map holds which balloon, token or shard is level data. Commit the ids and the place's
  name, no coordinates, and have a test gated on the ROM read the placements again and compare,
  both ways: a row nothing places can never tick (Banjo-Kazooie's flag table has a Mumbo token no
  map holds), and a placed one with no row is a count that never fills. CI has no ROM, so also hold
  what committed data can: each row's level against the level its save bit belongs to, and the
  count a kong or a world. And a row that says "the Map pins it" names the category to turn on
  when that category is off by default (gameslate-n64#3, 2026-12-23).
- **An address tested only against its own constant is not tested.** A fake memory written at
  `A.bossesBeaten` and read at `A.bossesBeaten` passes with any number there: Kirby 64's boss
  byte moved by one and every test stayed green. Where the decomp has only asm for the function
  that reads it, read the function's instructions from the ROM in a gated test, or write the
  fake at the literal address or at a base plus an offset from another source. A test on a run's
  dumps likewise writes out the save's offsets, not the pack's constants. And a mutant that
  dies on an import or type error proved nothing: read which assertion failed
  (gameslate-n64#3, 2026-12-23).
- **Two things the plugin's full check refuses late.** A new file with a `/*! Derived from` header
  must be named in `THIRD_PARTY_NOTICES.md`, and a README's Limitations run in the order Not
  tracked, Not shown, Can be wrong, Not supported. Run `yarn support` and the notices test before
  the full check (gameslate-n64#3, 2026-12-23).
- **List things in the order the game's own screen does.** A save's numbering (emblem bits, flag
  order) and the stage ids are rarely the order a menu shows: Sonic Adventure's Emblem Results
  page lists a character's stages in its story's order (Casinopolis third, Ice Cap fourth), not
  by stage or emblem number. Read the page's own table from the menus' module (its items' story,
  stage and place, sorted row by row), commit the order as ids, and hold it with a test gated on
  the disc (gameslate-dreamcast's SA-11, `tools/disc.test.ts`). A RAM dump taken on the page
  holds the same module, to check the table against what the screen drew.
  Then sweep every list built from the same tables, not only the one reported: SA-11 put the
  stage missions in the page's order, but the story checklists still ran in the flag table's
  order (Ice Cap seventh) until SA-12 (2026-12-21). A story's order comes from the decomp's
  story tables (Sonic Adventure's `progress/story.c` sections) or a menu's per-story list (the
  trial lists), never from the flags. And a flag table can hold flags no path sets: Tails' clear
  flags name Emerald Coast and Red Mountain, which his story never plays, so they were steps that
  could never tick. Before listing a flag as a step, find the story section or menu that reaches it.
- **A Hedgehog-engine town's map is its navigation mesh, and its archives are LZX.** Sonic
  Unleashed (gameslate-xbox360, 2026-12-20) keeps each town's floor as plain XML (`<mesh>.NAVI.XML`:
  vertices and triangles) in its `CmnTown_<town>.ar`, named by the town stage's `Stage.stg.xml`,
  and its medals in the stage's `*OBJ.set.xml` files (type, index, position). The archives are
  XMemCompress LZX (magic 0x0FF512EE, each block a fresh LZX stream): decode Huffman codes through
  one lookup table, not a bit-by-bit search, or QuickJS crawls; and test the decoder with
  hand-encoded streams that reach every path (explicit offsets, repeat swaps, the length tree,
  aligned blocks, run codes, a block across frames), since flat trees leave most of it untested.
  Draw the border as the edges only one triangle has, wind every triangle one way (a walkway over
  a street otherwise cancels into a hole under the nonzero fill), frame the pins too (medals sit on
  roofs, off the floor), and read only the set files the stage lists that exist: a stage lists
  files its disc doesn't have. An Xbox 360 disc's build is its `default.xex`'s execution info (key
  0x40006, media id at +0, title id at +0xC), past 4 KiB: read the header's own size (u32 at 0x08)
  first. A fake XDVDFS in tests lays directories out as trees (left pointers, folders, an empty
  one), or a reader that only follows right pointers passes.
- **A chain to the player checked in one place loses only the position when it reads wrong.**
  The Sonic Unleashed chain is checked in one town, so a wrong vtable, an off-heap pointer or a
  NaN in another drops the position, keeps the place and counters, and goes to `memory.log`
  (`fail-loud.md`'s one-field rule); throwing lost the whole sample until the review caught it.
- **An input folder has no space in its name.** Settings shows it in monospace, which the core's
  `ui:demo` allows only for a path with no space (THEME-06): gameslate-xbox360 0.2.5's
  `~/Games/Xbox 360` passed the plugin's own check and failed the core's demo on the pin
  (2026-12-20). The template's `manifest.test.ts` doesn't check it; gameslate-xbox360's does.
- **Show a hacked save's numbers; never blank the state over one.** Decided (the maintainer,
  2026-12-17): "If someone has hacked the game, we should be as authentic to the game memory data
  as we can, if they have stats above 999 show it, if they have explored 9000 rooms, just show
  it." A stat, count, sum of money, room total, time or percent is shown as the game holds it,
  past normal play's limits too (a percent past 100%, or SotN's 200.6%). A range check on it
  never throws or returns `null` for the state: the pinned build id is what rules out wrong
  memory. A value used as an index, pointer or table key can't render past its table: show the
  raw value for that one field ("item #312") and keep the rest. Test it with a hand-made state
  holding the hacked values, proved to fail with the old check. Why: gameslate-ps1's SotN
  refused all state past 1,890 rooms (SOTN-06), so a shared hacked save (stats over 999, 1,960
  rooms, 208%) showed nothing (`fail-loud.md`, "The game's own value").
  A slot holding another container's item (a hacked save's Father's Letter among the spoils)
  lists that item as unread, unless its own container holds it: dropped, it reads as not held.
  A number no item has names nothing and adds nothing (gameslate-gamecube `readBags`, 2026-12-17).
  "Raw" means shown, not dropped: a key past its table streams as its number (an inventory id
  like `driver-8` that no slot lights, or the counter itself, whose `display` falls back to the
  number) and the AI is told "driver #8"; leaving the field out hides the hacked value as surely
  as a throw (gameslate-n64 issue #1: ten packs dropped it). Work a value out as the game does:
  a flag the game tests as C truth (`if (player->cards[i])`) is held at any non-zero, and maths
  the game does in u32 wraps as it wraps (Mario Golf's wind). A completion the game tests with
  `==` (a puzzle's pieces) isn't done past it. Before calling one of these a guess, read the code
  that consumes it.
- **Raise the sdk past several minors in one change, then read the build's warnings too.** A
  raise brings checks the pack never met: The Wind Waker's move from 0.7 to 0.12 failed
  `spoilerProblems` on a Missions heading and a chip naming a held-back chapter, and `validate`
  printed design rule 12 warnings (`progressCountProblems`) on rupees, arrows and bombs while
  the check still exited 0. Fix both in the same raise (a section `revealWhen`, `amount: true`)
  and hold each with a pack test asserting the list empty. Copy the new template's `.claude/`
  files in too: they carry the rules the new checks enforce.
- **A GameCube decomp's probe is C++ and its symbols are dtk's.** `gameslate-plugin addresses`
  reads ld maps and splat files, not dtk's `symbols.txt` (`name = .bss:0x…; // size:0x…`), so
  The Wind Waker got its own runner (gameslate-gamecube's `tools/probes/tww-probe.mjs`, 2026-12-14):
  `clang --target=powerpc-eabi -x c++ -std=c++98 -nostdinc -nostdinc++` with the decomp's include
  folders and its `VERSION` define, `-Dprivate=public -Dprotected=public` to name private fields,
  and empty stubs for the build-generated `res/…` headers. Read back only the probe's own
  constants: the headers define a few of their own. Check `sizeof` of the struct a global is
  against the global's `size:` in `symbols.txt`.
- **One planned press after a shared save loads can give the change the route needs.** A save
  loaded and left alone rarely changes a counter. In Wind Waker a bomb held up (X) goes off and
  takes a quarter heart, and Y held then let go fires one arrow; both show on the HUD. Write the
  presses into the recipe before the run. A file select's emblems need reading: Wind Waker's
  Triforce badge beside a Quest Log marks a finished game, not the shards (its detail screen
  shows those).
- **Run `yarn validate` on a build before copying it anywhere.** `build` passed a Wind Waker
  registry `manifest.json` with no `items` (it is required, even `{}`); `validate` refuses it, but
  it was skipped for an evidence build, and the PC's daemon refused the plugin (2026-12-14).
- **A stage change writes the new stage's name frames before the new player.** In Wind Waker
  (`d_s_play.cpp`) the stage name changes first; Link's actor pointer and the room stay the old
  stage's while the disc loads. Read play only once the player actor's own room equals the
  stage's, and name a loading sea by the sea alone: run ww12's load read Outset (the title's
  room) for a moment before Windfall (2026-12-14). Look for the same order in any decomp.
- **A game's own scripts can name its flags.** Some discs ship their event scripts as plain text
  (Demon's Souls: `PS3_GAME/USRDIR/script/*.lua`). A boss's clear handler sets its flag
  (`SetEventFlag(<n>, true)`), and a shared function may count those flags (`GetBossFlagCount`):
  that's the game's own code naming each flag, the "code that sets it" of the ship-untested rule.
  Read them on the PC and commit the numbers only, never the script text, with a test gated on the
  script folder that checks the committed numbers against it (`data-licensing.md`: a table of what
  a flag means is checked against the player's files; gameslate-ps3's `scripts.test.ts`, 2026-12-22). Search the disc's files for script folders before hunting flags by save diffs.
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
- **An unmatched decomp function isn't a dead end while the disc ships its module.** The decomp
  had only stubs for the givers of five of Wind Waker's Pieces of Heart and for the Great Fairies.
  Their `.rel` modules on the disc load the event's number just before the call to the game's own
  flag setter, whose address `symbols.txt` gives: resolve each call through the module's
  relocations and read the constant. A `switch` is a jump table in the module's data, so follow
  its relocations for which case is which, never the order of the code. Commit only the ids, with
  a disc-gated test that repeats the lookup (gameslate-gamecube, 2026-12-23).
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
- **Run the disc-gated tests before committing a change to what they cover,** pins and labels
  above all. Three had failed unrun since the release that changed the labels they read (0.8.20 to
  0.8.25).
- **A test that takes what it expects from the table it checks holds only the mapping.** Swapping
  two rows' events passed every ungated test. Keep a second literal copy of a hand-made table.
  A table transcribed from a source is tested row by row against it, never by a total
  (2026-12-23).
- **Read the shared saves before running them, as the card holds them.** A `.gci` is the game's
  save struct as it writes it to the card, often a packed copy (`dSv_player_c_PACKED` in Wind
  Waker: everything after a padding gap sits 2 bytes earlier than in memory), so decode it
  offline with the packed layout to pick saves at the progress a run needs, and never take its
  offsets for memory's. Each Wind Waker `.gci` holds three Quest Logs at different points: one
  file, three saves to choose from (2026-12-14). A shared card answers some questions free (its
  save titles name the chapter), and one save can hold two copies of the state: read the later
  (gameslate-ps1, 2026-12-23).
- **A menu draws the best of an upgrade chain, so list what it draws.** Wind Waker's Quest Status
  shows one sword and one shield, the best held (`d_menu_collect.cpp`'s `itemSet`), while the
  save keeps a bit for each; run ww14 caught the inventory listing the Hero's Sword beside the
  Master Sword. Read the menu's code for every grid before shipping it, and check each against
  its own save's pause-menu screen across saves at different progress.
- **A headless recipe presses one button at a time.** Anything needing two at once (Wind Waker's
  arrow types: R while Y holds the bow drawn) can't be done; and a second Z over RetroArch's
  network pad never swung Wind Waker's Deku Leaf (four runs), so its magic stayed without a
  change. Pick a change one press makes (a bomb on X), or a save beside the pickup; and to move
  Link somewhere, give the stick seconds, not presses: 8 s of `Stick Up` from a save's spot
  carried him through a doorway into the next stage (runs ww17, ww20).

- **Check a built map against the game's own list of checks, and read every played setup.**
  Ship of Harkinian's map lacked 108 of the 265 chests and Gold Skulltulas its check notes listed
  (2026-12-08, unnoticed since the pins were first built). Rooms were read only in their main
  (child, day) setup, though OoT's alternate headers 1-3 (child night, adult day, adult night) hold
  most overworld Skulltulas; and a chest whose item the label table didn't name got no pin at all,
  though it is still a check. After a build, count the notes or checklist entries with no pin, and
  list what stays unpinned (actors the game spawns at run time) in the README's Limitations.
- **A decomp's object-type table is the best enemy filter.** Bomberman Hero's `gObjInfo` (a homing
  bomb target, hurts on touch, scores points) told enemies from blocks, switches, pickups and
  spawners where guessing from RAM bytes had failed (2026-12-08: 13 types became 26). Look for the
  table the collision and kill code index by object id. Commit only which byte means what, and
  test zero or non-zero against the ROM; never copy its values.
- **Take the camera's field of view and up vector from the decomp** (its `guPerspective` call and
  the struct `guLookAt` reads) before assuming one: Bomberman Hero's is 50°, not the 45° first
  assumed. A read that is the same in every snapshot (an up vector of (0, 1, 0)) isn't proved by
  any test: say so.
- **To confirm an object on a screenshot, mark its projected point on the image** (the screen
  doubled, a crop around the mark). Many creatures' object point is at their feet or base, so a
  mark under the body still counts.
- **Turn an event-flag byte and bit into a flag number with the pack's own bit order, and test
  it.** Under high-bit-first numbering byte b bit 0x08 is b×8+4, not b×8+3: a Castlevania: Legacy
  of Darkness brief gave the Deck Key's flag as 79×8+3 (2026-12-07); it is 0x27C, and a hand-made
  test caught it.
- **Line a sister game's struct up against live RAM field by field, but check its bit meanings
  against the screen.** A constant field (cv64's "always 100") anchors the layout, and Castlevania:
  Legacy of Darkness's save block matched cv64's `SaveData` to the byte; yet cv64's poison bit read
  set in LoD while the HUD said GOOD, so the status wasn't shipped.
- **Search for a decomp before finding addresses from a TAS, and write the search down.** Search
  GitHub for the game's decompilation and a sister game's on the same engine, and read any
  `*Recomp` project's README, which names the decomp it uses. A work-in-progress or unlicensed
  one still gives facts (symbols, struct layouts, actor-type tables) to find and cross-check
  addresses with. The README records it as `Decomp search (YYYY-MM-DD): <result>`;
  `plugin/decomp-search.test.ts` fails a README that says "no decomp" without one. Bomberman Hero's README said none existed while Bomberhackers/bmhero decompiled its US
  ROM (2026-12-07); Castlevania: Legacy of Darkness has none, but Castlevania 64's (cv64) names
  the shared engine.
- **A game built from overlays tells its sub-phases by what's loaded.** Pokémon Stadium runs
  every battle in one code module (fragment62); the loader's table of loaded modules
  (`gFragments`, its slot 0x33) says "in a battle" even where every struct is `unk_`. Find which
  module a phase runs in from the caller's `FRAGMENT_LOAD_AND_CALL` sequence (2026-12-07).
- **A level file's kinds aren't the level's.** Mario Party's boards rewrite their spaces' types
  at runtime (`BoardSpaceTypeSet`): pins taken from the file's Star spaces missed four places the
  star can stand (DK's board has two the file calls something else; Yoshi's two are invisible in
  the file). Take candidates from the code that sets the state, and read the live value to show
  the current one (gameslate-n64, 2026-12-07).
- **One routine in C names its asm copies.** When one overlay's function is decompiled and its
  siblings are asm, scan their ROM ranges for the same `jal` word and the immediates loaded beside
  it (`addiu a1,zero,5`): four of Mario Party's boards share DK's star routine, which gave their
  star tables without a disassembler. Pin the scan in a ROM-gated test (gameslate-n64, 2026-12-07).
- **Kept snapshots can prove a new read.** Before an emulator run, read the new address in the
  snapshots already kept and compare with their `screen.png`: Mario Party's island lives and coins
  matched a CLEAR screen's HUD in a TAS frame kept from an earlier run (gameslate-n64, 2026-12-07).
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
- **A mode bit set on entering a mode may outlive it.** Mario Party 3's Story bit is kept by the
  hub's duel path (`(playMode & 4) | 2`), so in play the Story panel also needs the stage's own
  map and kind (msetup's stage tables). Gate on the bit plus something the mode fixes.
- **Counters reset by a stage's init are stale before it.** Mario Party 3's `boardcall` shows the
  last game's turn until the board's init runs. Track in the session whether the stage's own
  overlay (or the intro that runs its init: `opduel` for duels) has run since the last menu, leave
  the counters out until it has, and on attaching mid-game too. Check each start path's first
  snapshot against the previous game's values.
- **A decomp's enum can be wrong where no probe reaches it.** Pokémon Puzzle League's
  `enum_TypeMenu` (in `menu.c`, outside the headers the offset probe compiles) disagreed with the
  game's own menu table (`gaMenuData`, which names each type's screen): 9 is Time Attack, not 1P
  VS, and there is no 4-player mode. Check enum names against a data table the game itself uses
  before naming ranges from them, and prefer the value the round code switches on (`gSelection`)
  (gameslate-n64, 2026-12-08).
- **Check each copy of duplicated game code for its own guards.** Pokémon Puzzle League has a 2D
  and a 3D copy of its results code: the 2D one skips 1P VS (`gSelection != SELECTION_96`), the
  3D one doesn't, so on a 3D win the game adds one to `menu.game`, which in 1P VS is the
  difficulty. A field that means one thing per mode can change in only one view (2026-12-08).
- **A function the decomp leaves as unsplit asm can still be read:** run splat on a scratch copy
  of the decomp with the player's ROM as the baserom (`splat split <yaml>`), then read the
  function's disassembly. Nothing from it is committed (Pokémon Puzzle League's round launcher,
  2026-12-08).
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
- **Round a float bound to the field's width.** The game's f32 2π (6.2831854…) is above the
  double `2 * Math.PI`, so a heading bound checked against the double refuses a value the game
  can hold: compare with `Math.fround(...)`.
- **A registry test comparing files one by one compares the folder listings first**, both ways,
  or a writer that stops writing a file passes with nothing checked.
- **`check-and-commit` takes only `-m`.** It has no `-F`: put a long message in `-m "$(cat file)"`.
- **A pointer slot can outlive its objects across a stage's re-entry.** Mario Party's player-object
  slots point at the last board's freed objects until the board's set-up clears them (a run read z =
  1.9e26 as a board came back from a call). Gate the reads on a flag the set-up sets, read the flag
  again after the objects (the exit closes the models before clearing it), say which window the flag
  can't close (inside the set-up, between setting it and clearing the slots), and test the stale case
  and the flag flipping mid-poll. Then ask what the gate depends on: a ROM-gated scan of every `jal`
  to the set-up routine showed all ten boards pass it a real file, so none skips the flag (2026-12-08).
- **A Reference panel states rules, not tables.** "Game rules stated as text" (2026-12-06) covers
  a single rule the player reads: a cap, a cup's level limit, an unlock. A whole gameplay table
  restated as text (a type chart, a damage table) is still the table: leave it out until the
  maintainer rules, even when a gated test proves the text matches the ROM (Stadium's type chart,
  2026-12-08). Put a rule in only when two published sources agree; write "listed in badge order",
  not "in this order", unless the game is shown to enforce it. A rejected draft must not reach the
  pushed history: squash it away before the release.
- **A map panel is turned off only by the maintainer** (`panels: { map: false }`, 2026-12-04), even
  where a plan row seems to allow it: Stadium's battles need no map, but its GB Tower runs Game Boy
  games with an overworld. Keep the map `open` and say in the README why nothing is drawn.
- **Name a save byte by its writers, all of them, with the state each runs in.** Wave Race 64's
  Championship wins byte (`D_801CB280`, an `s8` in a save struct of `unk` fields) is named by the
  code that ORs `1 << gDifficulty` into it; a second writer (`func_i1_802C7608`) runs in
  `GAME_STATE_2D`, still a race state, so a win can tick before the results screen. Grep the asm
  for every store through the global's `%hi`/`%lo` across all overlays and list each writer in
  the comment.
- **Boot state 0 can come before the save loads.** Wave Race 64 clears the wins byte, sets
  `gGameState = 0`, then loads the save, all before the main loop: leave save-derived fields
  untracked in state 0 as well as in the named boot state.
- **Unlabelled struct bytes: size them by what reads them.** Wave Race 64's lap times sit in
  `RiderStruct`'s unlabelled bytes at 0x178; the HUD loop that reads them gives the count (nine)
  and the element size. A layout found that way still needs two instances seen on screen.
- **"Overlay loaded" isn't "overlay ready".** Pokémon Stadium's `gFragments` slot is set before
  relocation and before the overlay's setup runs, and a mode keeps the previous battle's side
  pointers until the new battle's setup sets them again. Gate reads on a flag the overlay's setup
  writes last (fragment62's `D_8438E7A0`); its `.bss` overlaps the relocation table and is
  zeroed after relocation, so the flag resets on every load (2026-12-07).
- **Name `unk_` fields from the code around them:** the arguments passed to named functions
  (`CalculateStatValue(speciesId, level)`) or copies from a documented struct, then check the
  values against a formula on the game's own tables in RAM (max HP from the base stats).
- **The sandbox refuses `Object.assign({}, ...arr)`** (`live.test.ts`); fold with `reduce`.
- **Some limits live in `.c` files.** A clamp a game `#define`s inside a `.c` file (Mario Golf's
  stroke limit in `turn.c`, the HUD's metres scale in `round_hud.c`) isn't in the headers the
  probe compiles: hand-write it with the file cited; it makes a tight bound. When a new bound
  breaks an older synthetic test (zeroed pars), write realistic memory into the test; don't
  loosen the bound (2026-12-07).
- **A value's bound comes from every routine that writes it.** Grep the field's writes across
  the decomp, not only the loader: Mario Golf's wind is a multiple of 10000 when a hole loads,
  but Training's pause menu steps it by 0xAAAA and 0x71C7, so a step check threw there.
- **An enum value goes out as a counter with `display`,** so the panel and the AI read "Lie:
  Deep rough", not "Lie: 2" (Paper Mario's boots do the same).
- **A README's build status feeds the support table.** Raising it (`unit_only` →
  `tas_verified`) fails the check until `gameslate-plugin support plugin --built dist/n64
  --write` regenerates the root README; stage that README in the same commit.
- **When a shape scan finds no list, go through a recomp's symbols.** Castlevania: Legacy of
  Darkness has cv64's enemy list, but 24 entries of 0x1C bytes, not 32 of 8: the sister game's
  layout scanned for nothing. The recomp's symbol list named `EnemyList_init`; decoding it (and
  the add routine) from a snapshot's RAM gave the address and the stride. A gated test checks the
  decoded op and immediate, never the raw words (2026-12-07).
- **Show only alive entries, and read their models only then.** Dormant entries sit invisible at
  their spawn points; dead and end-of-game entries have null models; one type is a statue in
  one state and an enemy in another (LoD's knights). Filter on the alive bit before following a
  pointer, and give an enemy test console a player too when the dots need the player's room.
- **Open a "decompilation" before counting it as one.** Count its files and look for a build, a
  ROM checksum and game symbols. DellM-79/MarioTennisN64 turned out to be 14 Ghidra exports of
  the boot chain (PIF at 0x1FC0…, IPL3 at 0xA400…, the decompressor at the entry point), naming
  nothing about the game (2026-12-07). When the decomp is thin, look for a `*Recomp`: its README
  gives the ROM's sha1, its symbol map names libultra and the segments, so it can confirm a RAM
  anchor or show a TAS-found address lies in data no source names.
- **Keep a TAS route's snapshots until the pack has its map.** The `rdram.bin` series is what a
  later positions pass reads; Mario Tennis's were gone by the time its decomp search found no
  position field, so the pass needs a whole new replay. Archive them outside the scratchpad, or
  write in the README how to remake them.
- **Write JSON whose key order matters as text, not as an object.** JavaScript objects list
  number-like keys (`"3"`, `"12"`) first and in ascending order, whatever order they were added
  in, so `JSON.stringify`, `JSON.parse` and every trip across the sandbox boundary reorder them.
  SoH's check notes key chests and Gold Skulltulas by flag in Python's insertion order: they're
  built as `Map`s and serialised by hand, then returned as a `notes` output's `json` text, which
  the core writes unchanged (2026-12-05).
- **Run the support check in `check` once the repo has a support table.** Add `"support":
  "gameslate-plugin support plugin --built dist/<id>"` and `&& yarn support` to `check`. Without
  it, gameslate-n64's README frontmatter said Harvest Moon 64 had no missions for a release after
  it gained 16, and three hand-edited table rows drifted from what the generator writes (2026-12-04).
  Change a pack's missions, items or map, then rerun it with `--write`.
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
- **Write a different value at each address in a poll test.** Bomberman Hero's poll test wrote 3
  to both bombs and fire, so a swap of the two in `readRaw` still passed. Take a snapshot where
  the fields differ (frame 15000 had bombs 4 and fire 3 on the HUD).
- **Tell cleared memory from play by the game's mode, not a player's value.** With no title byte
  found, Bomberman Hero's all-zero RAM read as play with health 0 of 0, and the "one hit left"
  chip fired. Find the byte the game itself tests for play; a bound on a player's value (a bar
  under 4) also refuses a hacked save, which is shown as it is (decided 2026-12-17). A chip for
  "one left" says `gte: 1, lte: 1`, since 0 is not one left.
- **Check each RE address note against a snapshot before using it.** DOOM64-RE's notes were right
  for `gamemap` and `players[]`, but its `totalkills`/`totalitems`/`totalsecret` addresses read 0
  all through MAP01, a level full of monsters. One note being right says nothing about the next.
- **A wrong RE address is found where the code writes the value.** Doom 64's real totals were in
  the functions that count them: `P_SpawnMobj` loads `lui 0x8006; addiu 0x3398`, then `lw`,
  `addiu 1`, `sw` under its `MF_COUNTKILL` test. A ~40-line Python decoder of `lui`/`addiu`/`lw`/
  `sw` over a snapshot's `rdram.bin` at the RE's function address is enough when no disassembler
  is installed. Then check the value against the level's own data (THINGS on the snapshot's skill
  gave 55 kills, as RAM did). A neighbour the RE does place right (`end_time`, just before) backs
  it up. Key per-level flags and flag sets by the level (`map-01-…`), so another level's map pins
  read unknown, not this level's state.
- **Don't take a threshold from a game message without reading its condition.** Doom 64's
  "medikit that you REALLY need" tests health after the medikit is added, so it never shows; a
  chip citing it as "the game's own 25" cited a bug. A health chip also wants `gte: 1`: a dead
  player still lies in the level.
- **Declare `'map_2d'` on `source.capabilities`, not only in the registry manifest.** Five N64
  games shipped map extractors and `map_2d` in `gameslate-registry` while omitting `'map_2d'` from
  `source.capabilities` in `source.ts`. `gameslate-plugin support` cross-checks `map.status`
  against `source.capabilities` so the two cannot drift.
- **An unnamed id in a header can still be written: find every writer before you throw on it.**
  Harvest Moon 64's rucksack loops run 9 times over 8-byte arrays, so its ninth slot is
  `heldItem`, whatever Pete holds: a tavern beer (122, set in `shop.c`), a fox facing east (an id
  inside an 8-wide block `items.h` names only by its first). Reading it as a rucksack slot and
  throwing on unnamed ids would have dropped the whole state the moment he picked one up. Grep the
  assignments (`= ` on the field, `SET_` in cutscene bytecode) and the flag table that limits what
  a slot may hold (`itemFlags`' `ITEM_RUCKSACK_STORABLE`) before calling an id impossible.
- **A bit that marks a mission done must never be cleared.** Check `clear…Bit` calls in C *and*
  the cutscene bytecode's `CLEAR_SPECIAL_BIT n, array[w]` (numeric, so grep the word and bit, not
  the name). HM64's `HAVE_GREENHOUSE` is cleared by a typhoon and `WON_VEGETABLE_FESTIVAL` after
  Basil's visit, so neither can be a mission. Read where a bit is set, too: `HAVE_STABLE` reads like
  a house extension but is a Horse Race medal prize.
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
- **A person's map token is a square of their portrait, matched by their pin's name.** The map
  draws a pin's token round (28 px, `object-fit: contain`), so a tall dialogue portrait shrinks
  to a sliver: cut a square at the face, look at it in a circle before pinning its hash, and give
  it its own icon id beside the portrait. A pin rule matches on `kind` and `label`, so every pin
  with that label gets the face: test that all of one person's pins agree, or one with a
  different picture or none hides behind the rule. An unseen pin draws no token, so the face
  spoils nothing before the name. (SotN SOTN-48, 2026-12-23.)
- **A table the decomp hasn't split is still in the ROM.** Quest 64's `gBossData` (8 bosses,
  0x18 bytes each) lives in an unsplit data blob. Scanning the ROM for the struct's shape found
  it at 0xD873A0: plausible map ids, zero padding, RAM pointers, and a `bossNumber` that is a
  permutation of 0..7. Pin what you take from it with a ROM-gated test (`Q64_ROM`), so the table
  is checked against the player's dump, not committed as an unchecked copy.
- **Map from the collision data, not the display meshes.** Wave Race 64's land sat in compressed
  display lists with untraced matrices, but its collision walls and ground triangles were already
  uncompressed, in world units, inside the course file the buoys came from. Find the function that
  answers "what floor is under this point" or "push this point out of a wall", and read what it
  reads. Rebuild a triangle stored as planes (normal, edge planes, distance) by meeting the planes,
  and check each one against the game's own inside test.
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
- **Find a ROM's script table by the command that loads it.** Super Mario 64's level-script
  segment isn't named in any header: scan the ROM on 4-byte steps for the load command's bytes
  and require every hit to agree, so another ROM fails loud instead of reading hand-copied
  linker numbers. Read a variable-length stream (SM64 collision, whose special-object records
  vary by a table in the game's code) only as far as you need, and record what that leaves out
  as a gap (its water boxes). When one place spans several levels (the Bowser arenas share
  their course), fold the level into `roomId` (level × 8 + area) and test that each level's
  rooms appear on its own place only. A level script's start position is a free projection
  check: a live read at the level start must equal it (SM64, 2026-12-05).
- **A table no symbol names: find it by its shape, strictly.** Diddy Kong Racing's asset lookup
  table is found by its layout; require exactly one match and that its sections end past the
  table, or a count word followed by zeros passes as a table of empty sections. Follow the
  decomp's spawn call to the object map it really spawns (`track_spawn_objects(…, 0)` reads
  `unkBA`, not `collectables`), and check the header width (`sizeof(uintptr_t)` words put
  entries at byte 16). Water batches are often flagged no-collision: keep them by the water
  render flag or surface type, or the lakes vanish. Before trusting a decomp function's flag
  test, count each category (surface type × flags) over the ROM: that census showed DKR's lakes
  are water-render batches flagged no-collision, and its `UNK_F` "water" a hidden height cap,
  which a fix drawn from the functions alone would have got wrong. Every start the ROM gives makes a
  projection check for every track: measure the height gap first (DKR's is 0–50, Smokey starts
  in the air) (DKR, 2026-12-05).
- **Detect a ROM's byte order from its first word, never its extension.** A `.v64` file can hold
  z64 bytes (BK, 2026-12-05).
- **Rare's indicator-byte streams** (`file_isNextByteExpected`): copy the held-back byte
  exactly; a list's indicator may be missing when its count is 0; a count can be narrower than
  its byte (6 bits in BK's setup files), so refuse larger values. offsetof can't pin a
  bitfield: confirm it by disassembling the accessor (`llvm-objdump -d`) and place it relative
  to a pinned neighbouring field (BK, 2026-12-05).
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
- **Exit pins: read the spawn function first.** Some exits never place the player (BK's 0x65),
  some use hard-coded positions (0x80 and up): neither gets a pin. Keep duplicate exit nodes
  with unique ids (a `Map` keeps the last, not the one the game uses). Many exits drop the
  player in from above: check every exit lands over a drawn floor in plan, and most on the
  ground, not ±N units for all. The player's wall and ceiling queries pass through water, so
  draw only water faces that point up (BK, 2026-12-05).
- **Draw links the game makes, never links you guess.** Mario Party's first map joined board
  chains to the nearest space within 500 units and drew the joins as paths; a fork could show a
  road the board doesn't have, and a link it didn't find looked like a dead end. Read the joins
  from the board code; where you can't, mark the loose end "not read" rather than drawing or
  hiding it (fail-loud, MP1 review, 2026-12-05).
- **Reusing a sibling game's decoder: compare the routines instruction by instruction.** Walk
  both ROMs' functions to `jr ra`; if only `lui`/`addiu` address halves and `jal` targets differ,
  it's the same algorithm (decoding thousands of files only shows it doesn't crash). Move the
  shared decoder out of the first game's folder so no pack imports another. A table only asm
  names can be pinned by scanning the ROM for `jal <fn>` and the `addiu a1,zero,imm` beside it
  (MP1, 2026-12-05).
- **Bound a map by every place the game can put a player**, not just what's drawn: invisible
  event spots and the standoff of a waiting player (MP1's ±60, from a table in `.data`).
- **An asset-table entry of size 0 means "missing".** Its offset points at the next entry's
  data, so following it reads another level (two of Conker's levels showed the same spawns).
  Return null, with a regression test whose size-0 entry points at real data (Conker,
  2026-12-05).
- **Collision from display lists: port the game's walker exactly**, quirks included: Conker's
  G_VTX fills slots from `first` up to `count`, not `first + count`; G_TRI1 slots are 7 bits,
  G_TRI2/TRI4 5 bits. Prove each with a golden only the right width passes, and set the bits a
  neighbouring field's wrong mask would pick up, or mask mutations survive. Check the game's
  array sizes against the data (`verts[31]` against 32-vertex loads) and say which reading
  you take.
- **Band a painter's-order drawing by height, not by colour runs.** A layer per run of one
  colour made 324 layers on one Conker level and passed the 99-layer cap on DK64's Jungle
  Japes; a fixed number of height bands, each drawn water, then ground, then hazard, don't
  blow up.
- **A game's "no data" fallback is rarely a fact about the level.** Conker's spawn fallback
  reads the first record of a block every level shares: refuse the level instead, and show by
  census that no supported level hits it. Likewise check where water lives (props and zones,
  not the mesh's materials) before claiming it's drawn, and when walls are resolved in
  hand-written asm, say the wall threshold is a drawing choice.
- **Code that follows a decomp's routines step by step is derived from it**, even with no lines
  copied: give each such file the `/*! Derived from … */` header so the notice ships in the
  bundle. A notices test that checks wording must slice out that decomp's own section, or
  another section's "Derived from it:" hides the mutation (Conker review, 2026-12-05).
- **`listAssets` stays cheap** by reading only the asset table, through word-aligned windows
  converted per window to big-endian (z64/v64/n64), never the whole ROM.
- **A decomp's copy of a standard library is not the decomp's to license.** DK64's decomp
  (CC0) reconstructs gzip 1.2.4 (GPL) for its boot loader; a header reader written from it
  carried gzip's flag names and step order into MIT code. Read standard formats from their
  RFC, reuse the repo's licensed inflater, and when an agent has already read the GPL copy, have
  a fresh agent rewrite it from a prose spec. A census of the ROM keeps that spec small: every
  DK64 stream has FLG 0 or FNAME, so accept those and throw on the rest (DK64 review,
  2026-12-05).
- **Classify triangles on the stored integers, before scaling.** Dividing first turns an exact
  zero cross product into rounding noise, so edge-on faces slip into the floors (DK64).
- **Check a known-wet map before trusting the floors for water.** DK64 keeps water as rectangles
  in the map file, apart from the collision mesh. Asset tables can redirect one entry to
  another's data (bit 31 in DK64): follow redirects with a hop limit, and test a loop.
- **Confirm a sine table's period from the disassembly** (4096 steps in DK64) before setting a
  heading offset and sign, and test the arrow against the direction of movement.
- **ROM-gated tests assert structure, not ROM counts or ids.** "Which spawns have no floor" or
  "216 maps have files" read from the ROM are derived data; instead assert bounds and shapes,
  such as the unreadable map ids forming one run at the end (DK64 review).
- **A place that covers several maps can't get a drawing.** DK64's live reader groups 95
  unnamed maps as a world's "elsewhere"; plan for one place per map when a game has unnamed
  maps.
- **A place name is a stated fact: two written sources, or the id.** Name a map only as far as
  two written sources agree (decomp code or tables, a survey note, a recorded live run), cite both
  beside the name, and otherwise name it by id ("map 0x38") while the live read supplies context.
  Uncited player knowledge isn't a source: 33 of 44 names in DK64's first pass didn't survive
  this. Slug unnamed places by id alone (`map-0c`), so a later name or ruling never changes a
  slug; and a decomp's `.data` tables copied from the ROM: those that only map ids (DK64's map → world,
  Conker's scene → task) may be committed with a ROM-gated test, but gameplay values (start cash,
  prices) are read live, not committed (`data-licensing.md`, decided 2026-12-06).
- **A counter declared only for `describeState` also reaches the AI.** Shared code puts every
  declared counter the state carries into LIVE_STATE (`readableCountersFor`): DK64's world counter
  told the model the main menu was "a shop". Send such a counter only where its value means
  something to the model, and throw in `describeState` where it must be present.
- **The 65535-argument limit.** The core's QuickJS sandbox refuses a call of more than 65535
  arguments; Node allows far more, so `Math.min(...xs)`, `out.push(...items)` and
  `String.fromCharCode(...bytes)` over map-sized data pass vitest and throw in the sandbox (DK64's
  Frantic Factory, 2026-12-06). `gameslate-plugin build` (sdk >= 0.3.25) reads your own code (what
  `live.ts` and `assets.ts` bundle, not `node_modules`) and refuses, naming file:line, a spread
  argument to any call or `new`, and `x.apply(t, list)`, `x['apply'](t, list)`,
  `Function.prototype.apply.call(f, t, list)`, `Reflect.apply` and `Reflect.construct` unless the
  list is an array literal without spreads; a file it can't parse fails too. Fold with
  `extent(values, 'corner xs')` (it throws on no values or a non-finite one, so a bad frame fails
  loud) and append with `append(into, items)`, both from `@gameslate/sdk`. When the length is fixed,
  prefer plain arguments (`f(p[0], p[1], p[2])`). Otherwise put `/* spread-ok: <why it stays small>
  */` on the line directly above the statement (a function, class, `export default` or class
  property counts); it covers only calls that start on that statement's first line, never a loop
  body or a multi-line arrow's body below, and the build refuses an empty reason or a marker that
  marks nothing. Decode text with `Bytes#toString`. Before marking a spread "small", find what
  bounds it (a 4-byte field, a 3-vertex triangle, a format's u8 count): a string that only looks
  short (a name, a path) is bounded by nothing. Test a fix with at least 300k items (Node starts
  throwing at about 150k); a test that size also catches a loop that went quadratic. Name
  `extent`'s `what` as a plural (`'vertex xs'`): its errors read "no vertex xs". Dependencies
  aren't checked: if one handles map-sized arrays, test a big input in the sandbox
  (`@gameslate/sdk/host`). After a change that grows the geometry, run `gameslate extract-assets
  <game> --input <rom> --out-dir <scratch>` (the core's `dist/gameslate.mjs` with
  `GAMESLATE_PLUGINS_DIR=<plugin>/dist`).
- **No type assertions.** `gameslate-plugin build` (sdk >= 0.3.34) refuses `x as T` and `<T>x`
  in your bundled code, naming file:line; `as const` is the one allowed (tests, `.d.ts` and
  `node_modules` aren't read). An assertion trusts a shape nothing checked (one reached DK64,
  2026-12-06). Narrow instead (`typeof`, `in`, a type guard), give the value its type where it's
  made, or parse untrusted data with zod once at the boundary.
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
- **Two compressed members back to back.** DK64's global segment is code then data, packed one
  after the other: inflate the whole ROM range and check the size equals VRAM to BSS start.
  Inflating only the first member silently drops `.data`.
- **`at += readThatMovesAt()` loses the call's own advance:** JavaScript reads `at` before the
  call runs. Assign the result first.
- **Collision that isn't a display list.** A game can collide with more than the level mesh: read
  the function that builds its collision maps (Conker's `level_buildCollisionTris` builds map 2
  from every placed object's model), not a "list N" label in notes. Port each filter it applies
  (status bits, inactive flags), and take the placement matrix from the collision code even when
  it's hand-written asm; it should multiply out to the render path's C matrix. When a placement
  defers a field to a table in the game's data segment (Conker's `gGroupedObjectDefaults`),
  unpack that segment from the player's ROM, check its size against the linker layout, confirm
  every entry once in a scratch test against the decomp's table, and never commit it. Check the
  new geometry by counting spawn points on a drawn floor with and without it: the count should
  rise. Pin it exactly rather than asserting that a wrong rotation lowers it: in SM64 a negated
  yaw *raised* it (points from other acts landed on the misturned object). That count can also
  be blind to rotation: markers
  often sit at a prop's centre, where turning it moves nothing (a flipped roll left Banjo-Kazooie's
  count unchanged). Pin the rotation with unit rows computed from the game's own matrix steps, and
  pin which maps gain floors, not only the total. Look for code that moves placed props after load
  (BK's `func_803515EC`): those are drawn only where they start. An object's collision pose can
  come from its behaviour as well as its placement: walk the script's data commands (scale,
  position and angle writes, a `GOTO` into the middle of another script), read every native init
  function a collision behaviour calls (match it by linker-map address), and refuse a pose write
  you can't follow, but only for objects that have a model. Two unnamed static tables from one
  `.c` file sit back to back in its `.data`: find the one with sentinels by shape, take the other
  by offset, and confirm against the `.o`'s `.data` size. Read every object map the loader
  spawns and every spawner: most of DKR's solid objects come from its second map
  (`collectables`) or are spawned by animation nodes, which hand them their own position, turn
  and size (take that transform from the spawner, `obj_init_animobject`, not the child's init).
  Paired doors make a ROM check that sees rotation: closed halves must meet, and a flipped sign,
  the wrong angle unit or the wrong size opens a gap (DKR, 2026-12-06).
- **Declare every pin `category` in the pack's `catalogue.pinCategories`.** An undeclared one still
  draws and is still offered by chips, the nudge and the AI, but the player gets no toggle for it,
  so a spoiler can't be hidden. Write it as `PIN_CATEGORIES.<key>` from the game's
  `pin-categories.ts`, which the pack's declarations read too, never as an expression; shared
  builders (`topdown.ts`) set none. `plugin/pin-categories.test.ts` (in every scaffold; it scans
  each game's folder, or `plugin/` in a one-game plugin) refuses anything else, and a
  map test checks the built pins' categories. The core checks too: `gameslate-plugin validate`
  (sdk 0.3.28) fails on registry pins in an undeclared category, and `extract-assets` writes
  extracted ones but prints each category and exits 1 for pins your current asset code built
  (pins in maps an earlier release left are reported, and a rebuild replaces them), so run it
  on a real build before a release. Mark spoilers
  `shownByDefault: false`. Renaming an id leaves maps built by earlier releases on the old id
  until the player rebuilds them (gameslate-n64, 2026-12-06). When a category's pin `context`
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
- **Text a pack draws is read by the core's checks: grep the core for the old text before
  releasing a change to it.** A pin's title, a label or a done word can be what a core check
  matches (`tools/ui-check-demo*.mjs`, `tests/`), so a plugin release that changes it can turn
  the core red where the plugin's own check never looks. Before the release,
  `git -C <core> grep -n '<old text>' -- tools tests` and fix what reads it in the same work.
  `yarn release-plugins` runs `ui:demo`, but not the Demo page workflow's checks (its attract
  reels, DEMO-42 and the like), which run only on the core's `main`. Why: idtech1 0.10.8's
  "Collected" (#167) passed its release, then the Demo page failed DEMO-42, whose check stripped
  only " (Opened|Done)" from a pin's title, so a taken pin's key changed and never read done.
- **A collected state that lasts one visit lives in the spawn list, not the save.** SM64 keeps
  no save bit for a red coin or a secret: collecting one deactivates it, and the unload marks
  its macro list entry in RAM (`RESPAWN_INFO_DONT_RESPAWN` in the params word's high byte) until
  the area reloads. Read it through the game's pointer to the *current* area's list (check the
  area's own index against the one the reader reports, else untracked), name the flag by room
  and position (the same point in another area is another coin), test the whole byte, not a
  bit of it, and tie the preset ids the reader keeps to the extractor's behaviours in a ROM
  test. Leave a pin with no such record uncollected and say so (gameslate-n64, 2026-12-06).
- **A "gone this visit" mark is "collected" only for objects that leave no other way.** SM64
  marks any deactivated object's spawn entry the same, whatever deactivated it: a sliding or
  hidden 1-up that flickers away uncollected, a spawner that goes once the player is near, an
  init that deletes a 1-up before a key is held. Before giving a pin `collectedBy` from such a
  mark, read every place the object's behaviour deactivates it; keep one table of the kinds that
  count, shared by the reader and the pins, and add what else must hold (`{ all: [taken,
  keyFlag] }`, from save flags that are absent before a file is chosen, never from an inventory
  that reads empty there). Objects placed by level-script commands keep their mark too, in another list (SM64's
  `SpawnInfo.behaviorArg`): read every list the area spawns from (gameslate-n64, 2026-12-06).
- **Follow an opened object's actions to their end before trusting its mark.** One behaviour can
  end two ways by its parameter: SM64's `!` box deletes itself once opened for coins, a shell or
  a 1-up, but a cap box only hides and comes back 300 frames later (`exclamation_box_act_5` back
  to `exclamation_box_act_2`), so it never deactivates and leaves no mark. And a deactivated
  object can opt out of the mark: a star box sets `OBJ_FLAG_PERSISTENT_RESPAWN` as it opens, which
  the unload checks first. Table-test every parameter value of the behaviour, tracked and not, and
  count each kind against the ROM, so one added to the wrong side fails (gameslate-n64, 2026-12-07).
- **A place's save bit can sit in a neighbour's byte.** SM64 keeps course c's cannon in bit 7
  of `courseStars[c]`, the byte after course c's own stars (`save_file_is_cannon_unlocked`), so
  indexing it like the stars reads the course before's cannon. Copy the game's own getter's
  index, and table-test the neighbour's bit reading "closed" (gameslate-n64, 2026-12-06).
- **Save bits that run across maps need a game-wide index.** DK64 numbers a coloured banana's
  bit as 0x320 plus every counted model of the worlds before its own, of the maps before its own
  in that world and of its setup before it (a lobby counts as DK Isles); balloons count from
  0x26B across every map's actor list. Read every map's setup once per extractor, pass the index
  in (a hand-made ROM test passes an empty one), and census it on the ROM: the bits must run
  unbroken up to the game's own total (`gModelCountTotal`, 1700). It costs: the sandbox build
  went from 13 s to 60 s, one index per builder thread (gameslate-n64, 2026-12-06).
- **Bits a game reads as words aren't byte-addressed flags.** DK64's model bits go through
  `eepromReadBitfield` as big-endian u32s, so bit *n* is byte `(n >> 5) * 4 + 3 - ((n & 31) >> 3)`
  of the slot, while its file flags are byte `n >> 3`. Give each its own helper and test a bit in
  each byte of a word.
- **Find a packed segment's data member, then prove the split.** DK64's global segment is two
  gzip members back to back (code, then data); take the one gzip magic inside it as the second
  member and refuse it unless the two trailers' ISIZEs add up to bss − vram. The data then sits at
  vram + the code's size, and the code never needs inflating.
- **A save item as a mission step is its slot bit, or `has` on an inventory left out off a
  file.** An inventory sent as `[]` off a file makes `{ has }` read "to do" where the truth is
  unknown; leave `inventory` out there (sdk >= 0.3.35), or use a `{ bit }` on the streamed slot,
  unknown until a file is loaded. And a pin helper must spread its spec into the landmark: a
  `category: spec.category` fails the pin-categories scan, which accepts only a literal or
  `PIN_CATEGORIES.<key>`.
- **Colour floors from the game's own textures, not shades of one hue.** Walk the area's geo
  layout for the display lists it draws in place, run them (vertices, triangles, the texture
  and light state), give each texture its alpha-weighted mean colour, and draw each up-facing
  drawn triangle over the collision floor it lies on (within a few dozen units: decals sit just
  above). Keep the height bands (drawn low to high, darker below), let a hazard (lava, water,
  gas) override a texture, and merge colours into a small palette by covered area: a drawing
  holds at most 100 layers. Skip translucent layers (decals and shadows blend over the ground:
  BoB's shadow discs, intensity 0 with soft alpha, came out as opaque black squares), carry
  uniform scales (`GEO_SCALE`) down to the vertices and refuse a moved list rather than drop it,
  and give a texture with nothing opaque no colour. Scenery a level places as static objects is
  part of the look: run each one's model where it spawns, turned by its angles (SM64's
  `bhvStaticObject`: the castle's tower, most of Rainbow Ride and the Bowser stages showed the
  fallback grey until it was), and leave out billboards (sprites turned to the camera have no
  footprint). Solid objects too, at their collision's pose, with models the shared and global
  scripts load as well as the level's; in an object's model, leave out the cases a switch picks
  by the object's state and its animated parts, and draw only the render range holding distance
  0. Within a height band, draw colours by height, not palette order: SM64's new object colours
  reordered the palette and buried the tower's stone ledges under the roof's red. Find a large drawn triangle's floor by more than its centre: SM64's castle roof is
  two triangles whose centres lie under the tower. When a floor looks wrong, first read its fill:
  the fallback's shades mean no colour was found, anything else a colour found and shaded. Render
  before and after to the scratchpad and look (SM64, 2026-12-06).
- **Game text is read from the ROM, never committed.** Act, objective and menu names live in the
  ROM: read them on the player's PC from the game's own table and charset (SM64's
  `seg2_act_name_table`), number them in committed code ("Star 4"), use made-up names in tests,
  and let a ROM test check counts only (the maintainer's call, 2026-12-06).
- **Read the spawner's test, not just its mask.** SM64's plain `OBJECT` writes acts 0x1F, which
  `level_cmd_place_object` treats as "every act" (`|| acts == 0x1F`), so a plain bit test hid
  act-6 objects. Mirror the game's masks on parameters too (`& 0x1F` on SM64's star index).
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
- **Rebuild a scene graph's nesting as the engine does.** An opened node's children hang under the
  last node made at that depth (a stack per depth, like SM64's `gCurGraphNodeList`), not under the
  last command read, and an unbalanced close throws.
- **A chapter or scene menu is not one file's progress.** Conker's Chapters menu lists the best
  save the EEPROM scan found, and outside a slot the task bits belong to the chosen scene: gate
  progress on the save slot in use (gameslate-n64, 2026-12-06).
- **An array behind a pointer that moves:** read the pointer on each side of the bytes and read
  again if it moved (Conker's `script_reallocTaskDoneBits`).
- **Show the HUD's number, not the stored counter.** Read the HUD's draw function: Conker's cash is
  scaled during the lava race and offset in cutscenes, and the "Heist" gap a README named was
  really the race.
- **Save bits that count across maps need a game-wide index.** DK64's coloured bananas and coins
  take one bit each in a run that counts every map before this one, so the extractor reads every
  map's setup once per builder (a build went from 13 s to 60 s). Pin the run against the game's
  own total (`gModelCountTotal`) in a ROM test.
- **Bits a game reads as big-endian words are not byte-addressed flags.** DK64's
  `eepromReadBitfield` takes bit n lowest-first inside a big-endian u32: build the test buffer the
  way that function reads it, cite the line, and don't test the formula against itself.
- **Find a packed segment's data member by its one gzip magic, then prove the split** with the
  members' ISIZE sum against the segment's size (DK64's global data).
- **Off a file, leave `inventory` out** rather than `[]`, or `has` reads "not done" where the
  truth is unknown (sdk >= 0.3.35).
- **A pin helper spreads its spec** (`...spec`), never `category: spec.category` by hand, or the
  pin-categories scan can't see the category (gameslate-n64, 2026-12-06).
- **Labels from the same ROM as the maps want a lazy cache per table.** SM64's `star-names` asset
  built the level table too until each table was read on first use: a labels-only asset parsed
  every level script, and a test ROM holding only the act-name table couldn't be built.
- **A ROM table's length comes from its declared size,** not the gap to the next symbol; check the
  gap is rows × stride exactly. And give hubs one meaning everywhere: DK64's lobbies are DK Isles
  for the save grid, so the chips must say so too.
- **An item "a script hands out" is usually in the ROM's data, not only in code.** DK64's 12
  "unpinnable" golden bananas, 10 crowns and 8 keys came from the model scripts (asset table 0xA:
  an arena pad's map exit, a key's `SAVE_FLAG_SET`), the camera paths (table 8: a command point
  that spawns the present actor with a reward index) and a few code anchors (a goal node, a boss on
  its boss map), each placement read from the ROM. Census which flags the save counts that no pin
  holds, then follow each flag's writer before calling it unpinnable (gameslate-n64, 2026-12-06).
- **Read a script format's records the way the game's loader does.** Count only what it counts
  (DK64's `csScriptLoad` stops at its model count; one map has 28 bytes past it), give an unknown
  record type the loader's default (camera points with no case carry nothing but keep their
  index), and check per node what an earlier command switches (a camera path started after
  `CAM_GLOBAL_PATHS_SET` is a global path, not the map's).
- **An "exit" node may be where the player arrives, not what sends them on.** Banjo-Kazooie's
  numbered entrance markers are arrival spots; the ways out are separate trigger boxes whose
  destination comes from the warp function table the box's id selects. Read the code that fires
  the warp before labelling anything. Filter nodes by the game's own test: a node-prop bit can mean
  the game never tests the node, and such nodes carry ids past the table (BK's bit0, 0x8000,
  2026-12-06).
- **Tables loaded back to back: walk them exactly as the loader does.** Body Harvest's
  `loadLevelData` skips 4 bytes after one table and aligns to 16 before the packed blocks; apply
  the loader's own sanity checks (a first byte, a magic word) at each step, and confirm the walk
  against the decomp's published counts. A token-stream parser ends where the game's does:
  Body Harvest's condition reader stops only at a command-list marker, so a fixture without one
  hangs, while the real data always has one (2026-12-06).
- **Pointers into a segment loaded at run time** (SM64's behaviour scripts in segment 0x13): read
  where the game's segment table says the segment was loaded and match offsets within it against
  the map's segmented symbols, never fixed virtual addresses. When variants share one script
  (Koopa and Koopa the Quick), read the init branch and test the parameter exactly: the tiny
  Koopa's value is also above the race base.
- **Take a field's order from the code that uses the data**, not from the loader's names: SM64's
  `load_environmental_regions` names unused fields loX, hiX, loZ, hiZ, but `find_water_level`
  reads loX, loZ, hiX, hiZ.
- **A static table no symbol names** can be found in the player's ROM by its shape and sentinels
  (null first and last entries): require exactly one match, keep the sentinels, and keep the first
  entry for an id, as the game's own search does. Nothing from it is committed.
- **Never build a long string with `+=` a piece at a time.** QuickJS copies the whole string on
  every `+=`, so it is quadratic where Node is linear: a 1 MB string a byte at a time took 147 s
  in the sandbox (the sdk's own `Bytes#toString` did this until 0.3.26). Push the pieces into an
  array and `join('')`, and run a multi-MB input through the sandbox with `runInSandbox(code,
  dir, budgetMs)` from `@gameslate/sdk/build` (sdk 0.3.27), not only vitest.
- **Follow every source the floor or water query asks.** DK64's floor query merges the map mesh,
  placed models and actor boxes; Conker's water height comes from water props, trigger-zone
  volumes and surface type 8 at once. Port the game's query, not one of its sources, and say in
  Limitations which sources are built at run time (animated bones, actor floors, scripted water)
  and so aren't drawn.
- **A trigger volume isn't a surface.** Port its contains-test exactly (Conker's
  `zone_isOutside`: thresholds, integer truncation, rotation order), draw the floors it holds as
  water rather than its outline, check whether overlaps resolve last-wins or highest-wins, and
  check any pre-filter the caller applies (a bounds box that rotates when the test doesn't).
  Recolour floors under water as water, so a band painter can't hide a pond under ground of the
  same band.
- **Prove a rotation's sign at a non-90° angle, axes combined.** A 90° turn or one axis lets a
  sign error through, as does a shape centred on its pivot (turn an off-centre one), and a ROM
  check over mostly unrotated objects can't see it: derive order and sign from the game's matrix chain (row vectors, `guMtxCatF` is a × b), pin per-axis goldens,
  order goldens and an independent matrix oracle. Use the SDK's documented conventions, not the
  decomp's copy of libultra, which is Nintendo's code.
- **Read the spawn function before blaming a spawn with no floor.** DK64's "nothing under"
  spawns were doorway walk-ins (the kong walks 50 units along its yaw): test the walk's end over
  a floor instead of raising a cap.
- **Padded record files:** accept a zero tail shorter than one record, refuse anything else.
- **Keep exploration tests out of a shared tree.** A `*.scratch.test.ts` broke another agent's
  check: explore from the scratchpad.
- **Mirror modes: draw the course as built.** `roomId` means a room to shared code (layer
  choice, actor filters, AI prompts: "I'm in Room 1"), so never use it for a mode. Where the
  game mirrors its world (Mario Kart 64's Extra cups), the reader negates x and the heading
  back; where it mirrors only the screen (DKR), positions already fit the map as built. Showing
  a mirrored map would need a contract field, not a second layer per race (DKR review,
  2026-12-05). A new `map_2d` goes in the source's capabilities, `registry-specs.ts` and the
  manifest together, or the support step refuses `map.status: partial`.
- **Dump the real "empty" record before you write the empty check.** A review asked for Wave Race
  64's "no ground" to be "all eight header words zero"; Port Blue's header has zero extents but
  still names an 8 x 6 grid, so that check would have thrown on a real course. Match the empty
  case to what the game's own empty data holds, and test it on the ROM.
- **Two cheat lists that disagree are not evidence.** Quest 64's element bytes are Fire, Earth,
  Water, Wind in one Action Replay list, and Fire, Water, Wind, Earth in another site's table.
  Leave the values unnamed and say what run would settle it. Count claims from the log, too:
  a README said a TAS "saw all seven" Kirby bases, but its watch log held six.
- **A second build with the same fields at a fixed shift gets its own source.** The sandbox picks
  the source whose `supportedBuildIds` has the build, so make the source a function of the
  delta (Star Fox 64: US 1.1 = US 1.0 + 0xA190), and add a test pinning each lead plus the delta
  to the decomp's own symbol. Give the extractor each build's ROM table offset, not one
  hard-coded.
- **A revision can move level data, not just code.** When a second build's map is built at the
  other revision's offsets, compare its object lists, list by list, against the first build's,
  and name every difference in the test: Star Fox 64 US 1.1 moved three of Venom 1's objects,
  which a "same shift everywhere" check would have drawn in 1.0's places (2026-12-13).
- **"Racing" is more than one state.** Wave Race 64 runs the race in its race state, then in five
  more after the finish line, a retire or a quit, until the results (0x29-0x2D): reading only the
  named race state dropped the final place as it was decided. Find the function that dispatches
  on the game state and list every state it runs as the race.
  A stage's phase can live in another variable than its mode: GoldenEye keeps `current_menu` at
  RUN_STAGE for the whole stage, and `g_CameraMode` says what the player sees (intro, fade,
  swirl, first person, the AI's cuts and exit cinemas, two death cameras that alternate, a
  one-frame return to Bond). Map every value the stage runs under, and keep the mission as the
  location through the debrief that follows it.
- **The probe can need what IDO forgives.** GoldenEye's headers declare `extern` arrays of
  incomplete struct types and a prototype with an undeclared type: IDO builds them, clang
  refuses. Use the decomp's own switch that skips the header (`-DAIPARSE` skips
  `chrobjdata.h`) or `-D` the missing type, only when it touches no layout you read, say so in
  the source, and confirm the offsets in the compiled code (§ 4, step 8).
- **Player arrays hold more than players.** Mario Kart 64's time-trial ghosts are human-flagged
  karts with one extra bit (`PLAYER_INVISIBLE_OR_BOMB`), and a replay puts a ghost in slot 0.
  Read every function that spawns into the array before deciding which slots are rivals, ghosts
  or people.
- **CI must run the real check.** On a runner without the `packageManager` pin, `yarn` is Yarn 1
  and plain `yarn check` is its built-in lockfile check: CI stayed green while running no tests.
  Pin `packageManager` and run `yarn run check`.

- **Read the decomp's licence before you port any of its code.** Plugins are MIT. An MIT or CC0
  decomp may be ported, with its notice in `THIRD_PARTY_NOTICES.md` and a `/*! … */` header on
  each derived file (esbuild keeps `/*!` comments in the bundle; it drops plain ones). A GPL decomp
  (DOOM64-RE) may not be ported at all, however the comments are worded: its addresses and struct
  layouts are facts and may be used, but its code is off limits. For code you need from one, use a
  clean room. One agent reads the GPL source and writes a prose spec with no code, and builds the
  decomp's routine as a black-box test binary on the dev machine. A second agent, which never
  opens the source, implements from the spec and must match the binary's output on every real
  input. Why: on 2026-12-05 the Doom 64 decompressor was ported step by step from DOOM64-RE, and
  had to be rewritten clean before the repo could be published. A parser for a data format counts
  too: if you read the game's parser to learn the format, you can't then write ours. On 2026-12-06
  Body Harvest's mission-stream reader, written by the agent that had read the unlicensed
  `missions.c` for "facts only", came out function by function and error by error from the C.
  Plan the split before anyone opens such code: it's the spec agent's, and someone else writes the
  reader.
- **Run the black box over every lump of the archive, and count what it refuses.** One archive can
  pack its lumps two ways. Doom 64's WAD packs the levels with its adaptive Huffman and the
  sprites with a flag-byte LZ: over all 1,449 packed lumps the sprite routine unpacked 966 and
  refused 483 (textures, flats, skies and demos, the levels' scheme). The clean decoder must
  match on the first set *and* refuse the second; a decoder that "unpacks" a lump the game never
  reads that way is wrong in a way no picture shows. Give the spec agent crafted streams too (an
  end marker with stray bits, the longest copy, the full window, pad bytes) and have the black
  box judge each. Then a table of those cases checks the bytes each decodes to, from the items
  that spell it (`expandSpriteLz(tokens)`), never only the length: a decoder always returns its
  expected size or throws, so a length check proves only that it didn't throw. And a test
  oracle throws on a copy it can't make; one that makes up a byte would pass a decoder that does
  the same. Why: on 2026-12-11 the review found four of Doom 64's sprite cases held by a length
  check alone.
- **Implement a game's decompressor at the game's widths, and check it on every file.** Doom 64's
  map compression is adaptive Huffman whose counts are C `short`s, rescaled only when the root
  count *equals* 2000. In MAP07 the root steps past 2000, the counts climb to 32767 and wrap, and
  a decoder with 32-bit counts unpacks the first 32 maps right and MAP07 wrong. Compare your
  decoder's output with the game's own routine (built on the dev machine, not committed) byte for
  byte on every compressed file in the ROM, and keep a ROM-gated test that unpacks them all to
  their directory sizes. A small synthetic fixture pins the common path, but small inputs never
  reach a wrap like this one.
- **Texture packs:** a port's HD packs (`mods/*.o2r`) replace textures. Read them the way the game
  does: packs first, in name order, each preferring its `alt/` asset, then the base archive.
  Otherwise you overwrite HD output with vanilla.
- **Big inputs:** files over 256 MiB are identified by size and modification time, not hashed.
  Don't rely on a byte change inside a huge file being noticed unless its size or mtime changes too.
- **Emulators:** the core finds an N64 game's RAM by the ROM's boot code. The ROM must be on the
  emulator's command line, and the game must have booted. CIC-6103 and 6106 games (Paper Mario,
  Banjo-Kazooie) load below their header's entry point; the core works that out from the boot
  code's CRC.
  RetroArch's `SCREENSHOT` under WSLg can save a black frame while the game runs (Donkey Kong 64,
  even with the pause menu up): judge the screen by RAM (the frame counter, the map, the
  actor), not by the capture. To see the screen, use the software renderer and draw the
  framebuffer from a save state (Pokémon Puzzle League, 2026-12-03). In the `--appendconfig`
  file:
  - `core_options_path` names a file with `mupen64plus-rdp-plugin = "angrylion"`.
  - `global_core_options = "true"` and `game_specific_options = "false"` are set. Without them,
    the per-core `Mupen64Plus-Next.opt` wins and the option is ignored.
  - `savestate_file_compression = "false"` is set.

  Then send `SAVE_STATE` over the network port. The state lands in a `Mupen64Plus-Next/` folder
  under `savestate_directory`. Draw it with `rdramFromState` (`packages/drive/src/n64/retroarch-state.ts`)
  and `readScreen`. GLideN64 doesn't write the framebuffer to RDRAM, so this needs angrylion.
  Kill RetroArch by pid: `pkill -f <rom>` also matches the shell running it.
- **A HUD slot can change meaning.** Before calling a read wrong because the HUD disagrees, read
  the draw code. Puzzle League draws the stop timer where the speed level goes while "STOP"
  shows (`text.c`), so a HUD "01" against a `currLevel` of 2 was right.
- **A menu's type can name the mode through play.** Puzzle League's `geTypeMenu` keeps the
  mode's own range of `enum_TypeMenu` while the round runs. Map ranges, not single values, and
  play each mode you can to confirm it.
- **A symbol may be a pointer, not the struct.** The gap to the next symbol in the map is its
  size: Super Smash Bros.' `gSCManagerBattleState` is 4 bytes, a pointer that the opening movies
  aim at their own staged fights. Read through it, and check the pointer lands in RAM.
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
  "the exit of title" (Doom, gameslate-idtech1, 2026-12-07).
  A demo the app should follow may keep its level, position, actors and its own run (vitals,
  ammo, held items, counters, guide flags: gameslate-idtech1 0.10.1, so Inventory and Missions
  follow the demo as it plays; and a co-op demo's other players as `partners`, gameslate-idtech1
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
  as `title`. How SotN tells them apart (gameslate-ps1#2, 2026-12-20): the BIOS is a word the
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
  Run the ROM idle through two attract cycles (`gameslate drive attract`, with `--press` past any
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
  Conker's US HUD draws the lives less the one in use, and draws a cash score of 0x7D00 as
  1000000 (`hud_drawMain`). Find where the HUD draws each counter and apply the same transform,
  citing it, so the phone agrees with the TV.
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
- **The game mode can be a function pointer:** when the decomp keeps the current mode in a
  file-static the symbol maps don't list, read the mode table instead (Paper Mario:
  `gMainGameMode[0].step` equals a `state_step_*` symbol).
- **A field in the wrong place compiles and vanishes.** TypeScript's excess-property check
  doesn't look inside a conditional spread (`...(x ? { roomId } : {})`), and the daemon's schema
  drops unknown keys, so a room put beside `position` instead of inside it never arrives (Quest
  64's first route caught it; its unit test checked the same wrong place). Write state fields
  directly, and let a route's `expect` check what the daemon actually sends.
- **Unnamed values and globals:** a decomp with few names (Kirby 64) still gives addresses: a
  splat `D_<address>` is its address. Cite the function that reads it, and confirm each live.
- **Check the decomp names the game before writing anything** (`gameslate-plugin names <map>`
  counts the game's own names against `func_`/`D_` placeholders and lists its `g…` globals). List the map's names that aren't
  `func_`/`D_`/libultra, and look for an unsplit `bin` segment in the splat yaml. Yoshi's Story's
  matching decomp names only boot, threads, fault, EEPROM, DMA and pad code, and everything past
  ROM 0xB58B0 is one `unkbin` blob: no game state, level or player at all, so there was nothing
  to read without guessing. Stop there and say so; matching isn't the same as named.
- **Menus may read only the d-pad.** Gopher64's d-pad is `w` `a` `s` `d` and its arrows are the
  stick (`~/.config/gopher64/config.json`); Kirby 64's menus ignore the stick.
- **Steer by the highlight, not the selection.** A menu's "selected" variable is often set only
  when the choice is confirmed (GoldenEye's `selected_difficulty`), while the stick moves a cursor
  and a separate "highlighted" one (`mission_difficulty_highlighted`). A route pushes the stick
  until the highlight reads the choice, on the menu that shows it (`current_menu` 8 there, not
  the briefing after it), then confirms and checks the selection.
- **Menus remember:** many games save the last menu choices, so a route that only presses Start
  lands somewhere else next time. Pin each choice with the game's own menu variables.
- **Prove it on real data before writing to a player's files.** Back up what's there before the
  first run on a real machine.
- **Check the core can find the game's RAM before you ship.** The core finds an N64 game's RAM
  by the code its boot chip copies from ROM 0x1000 (and 0x2000). A game that boots a
  decompressor there and then draws over it is never found: no error, the game just never
  attaches (Mario Tennis, found live on 2026-12-05, after the TAS work had passed). Check every
  `rdram.bin` of your replays for the ROM's bytes at 0x1000 and 0x2000 at the entry point. If
  they're gone, find 64 bytes of ROM code that sit at one RAM address in every snapshot, once,
  and declare them on the build: `supportedBuildIds: new Map([['NM8E.0', { region, ramAnchor:
  { romOffset: 0x1300, ramAddress: 0x80042f50 } }]])` (sdk 0.3.14).
  A PS1 game's RAM is found by its boot PS-X EXE's code at its load address (and 4 KB further
  in). A game that overwrites that code takes the same `ramAnchor`, but its `romOffset` is an
  offset into the boot EXE file, and its address must lie in the 2 MB RAM (the core throws
  otherwise). A game the core can't find says so after a while: its code wasn't found, so it
  needs a `ramAnchor`, or, launched from an `.m3u`, it is on a later disc.
- **A table in an overlay is in the ROM unpacked: read it there.** Mario Golf's hole-to-asset
  table is a file static in overlay ovl_02, so the link map names neither it nor the overlay's
  bounds as symbols the address tool reads. Take `.ovl_NN <vram> <size> load address <rom>` from
  the built map. The table's ROM offset is its RAM address (the object's .data base plus the
  static's offset) minus the overlay's VRAM plus its ROM start. Check a shape the source
  guarantees, such as ids that run in a row, so a wrong offset throws instead of drawing another
  hole (2026-12-05).
- **Erased records aren't data.** A file's unused slots can be all 0xFF, which read as kind -1
  with every corner -1. Skip only those. A record with kind -1 and real corners is the game's
  data, so follow it through every function that reads it. Mario Golf never draws one, but its
  hit test still counts it as water (2026-12-05).
- **Triangles with no footprint widen a top-down crop.** A wall that stands on one x/z point
  (mini golf had some at the origin) adds nothing to a map seen from above, yet it stretched the
  frame by half the course. Leave out of the framing whatever the drawing leaves out (2026-12-05).
- **Find a mirrored axis on a level with a shape you can read.** A top-down map can be drawn the
  wrong way round and still look plausible. Mario Golf's mini-golf holes are built as their
  numbers, and they read the right way only with +x on the left. Once the axis is mirrored,
  re-derive the heading's sign and offset from the game's own direction maths (`atan2` in its
  shot code), and pin them with a test that walks a point along the heading through the affine
  (2026-12-05).
- **The map's affine is one scale for both axes.** If the game's ground texels aren't square
  (Mario Golf's mini golf spreads a 256 × 512 grid over a square), draw each texel at its true
  aspect rather than stretching the grid. Then the affine stays a plain scale and headings point
  true. A lookup that reads half a texel back (`GetMiniGolfSurface`) moves the drawing too: test
  that a point lands on the texel the game reads under it, on each ground (2026-12-05).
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
  cap's last item beside one item longer (gameslate-perfectdark, 2026-12-07).
- **Draw a map with the game's own spoiler rules.** Doom 64's automap draws a line flagged
  `ML_HIDEAUTOMAPTRIGGER` as the wall or step it is built as: colouring it by its special put
  the hidden secret exit on the map in purple. Before giving a line or pin a colour from what it
  does, find every flag the game's map uses to hide that, and table each branch's precedence.
- **A kept slot index is often the next one.** When a game picks one of N slots in a loop (step
  past the empty ones, keep the index), the field it keeps may point past the slot it used: Mario
  Golf's `nextCupIndex` holds the slot after the cup in play, which is `(next + 3) % 4`. Read the
  loop before calling a field "current", and check it against a snapshot (2026-12-05).
- **Numbered pins need gapless slots.** If pins are numbered over the set slots after filtering
  out empty ones, refuse a set slot after an empty one: otherwise the labels drift from the slot
  index a counter reports, and a `pinRules` match hides the wrong pin (2026-12-05).
- **A title or demo screen may mix assets.** Mario Golf's title hole reuses a real hole's terrain
  but loads its own points file. Check RAM against the asset the game actually loaded, not the
  real hole it looks like (2026-12-05).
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
- **Changing a README's frontmatter changes the root support table.** Run
  `gameslate-plugin support plugin --built dist/<repo> --write` after editing any of the pack's
  feature flags (`npcs`, `enemies`, capabilities), or the check refuses (2026-12-05).
- **The addresses tool rewrites the header's decomp name.** Run it on a checkout under another
  folder name and the generated header names that folder and its commit: restore the line, or run
  it from the checkout the header names (2026-12-05).
- **Search for a decomp even when the backlog says there is none.** Space Station Silicon Valley
  had a CC0 decomp that builds the player's ROM (mkst/sssv); the backlog said "no decomp"
  (2026-12-05).
- **Check the licence per file, not per repo.** A CC0 decomp can bundle someone's "All Rights
  Reserved" code (SSSV's `rnc.c`). Those files go through the clean room like GPL code
  (2026-12-05).
- **A format's own checksums can stand in for a reference decoder.** When no black-box binary can
  be run, check a clean-room decoder against the CRCs the format stores (RNC's two CRCs), on
  every file in the ROM (2026-12-05).
- **Debug strings left in the ROM name the globals.** Search for printf formats ("STAGE=%d…",
  "PLAY.POS X=%5d…") and read the code that passes them arguments: Bomberman Hero's stage index
  came from there after byte-diff searches found nothing (2026-12-05).
- **Static per-map tables are in the ROM.** A linearly loaded data segment has ROM offset = RAM
  address minus a constant: read the table in the extractor rather than committing a stage list
  (2026-12-05).
- **A "level" byte can be the destination.** A cheat-code "level modifier" byte may change at the
  start of a transition while the old room is still drawn. Find the byte holding the previous id
  at each change snapshot, and send no position while the two differ (Castlevania LoD). Gate on
  "level loaded and ready", not on the level byte alone (SSSV) (2026-12-05).
- **Cross-check a position without a screen value.** The game's own position trail, the model's
  matrix (translation row = position, row 0 = (cos θ, 0, −sin θ) × scale) and the floor height
  under a grounded player each confirm a position and heading the screen never prints. A height
  grid makes the strongest test: a grounded player's height must match the cell the drawing puts
  them on, which catches swapped or mirrored axes that "inside the drawing" can't (2026-12-05).
- **Check which axis the renderer treats as up.** Some games hand (x, z, height) to the renderer
  as (x, y, z), so z runs up the page seen from above (SSSV). Read the camera set-up before
  choosing the map's axes (2026-12-05).
- **A "current actor" slot can lie in one mode.** In SSSV's Evo's Escape it stays on the microchip
  while the screen shows another animal. Compare species with screenshots in every level
  (2026-12-05).
- **A known MIO0/LZ variant may only differ in its header.** Body Harvest's MIO0 has an extra
  packed-size word: adapt the header for the existing reader instead of writing a decoder. Check
  the result against the game's own unpacked copy in a snapshot's RAM (2026-12-05).
- **Pin known-undrawn maps in the projection test** by name rather than loosening the bound, so a
  new failure still names its map (2026-12-05).
- **A live position without a drawing is still `map: open`.** `partial` means some map is drawn.
  Don't add `map_2d` just to pass the support check: the app never reads capabilities, the panel
  shows "No floorplan is registered", and the game drops off the list of maps still owed
  (Castlevania LoD, 2026-12-05). Ship the position with `status: open` and `map_2d` left out.
- **Mutation scripts: check each run reports a test count.** zsh doesn't word-split unquoted
  variables, so a script given `$T="a b"` ran zero tests and looked like a pass (2026-12-05).
- **A worktree needs its own `yarn install`.** Copying `.pnp.cjs` across breaks its relative paths
  to the cache (2026-12-05).
- **Env-var names for ROM-gated tests are per game:** `BH_ROM` was taken by Body Harvest when
  Bomberman Hero needed one (2026-12-05).
- **A mutation never uses an empty replacement.** Reverting it matches the empty string at offset
  0 and corrupts the file. Replace with a comment, and byte-compare with a backup afterwards
  (2026-12-05).
- **After an sdk publish, npm lags several minutes.** `yarn up` says "No candidates found" until
  `yarn cache clean --mirror`, even once npm serves it. Write the range as `^X.Y.Z`: `yarn up
  pkg@X.Y.Z` pins exactly (2026-12-05).
- **A check names the statuses it means**, not `!== 'open'`: sdk 0.3.15 refused `puzzle_panel`
  maps that way (2026-12-05).
- **Keep game text out of committed tables.** A builder that copies objective labels from the
  game's language files into a committed table or manifest commits the publisher's text. Commit
  ids only ("Objective 1", or the bank and entry number), and join the real labels by id from a
  file on the player's PC or an asset extractor (a `labels` output for mission titles, a
  `location` output's `objectives` for a place's objectives: §5). Then grep your hint prose for quoted game strings:
  Perfect Dark's hints quoted an objective verbatim, and MM's objective labels carried the boss
  title cards (2026-12-05).
- **A floorplan drawing is not an SVG.** It has no text, no fill opacity, and fills and strokes are
  separate layers (every stroke above every fill). Porting a hand-written SVG drops its title,
  needs a group's opacity blended into the fill colour by hand, and shows outlines a later fill
  used to cover. Check the port against the old output by geometry (each polygon's points), not
  by bytes (TS2, 2026-12-05).
- **A drawing has no backdrop.** The core ignores `background` (MAP-08, sdk 0.4.3): the page shows
  through wherever no layer draws. So every surface the game has, its lowest land or the out of
  bounds around a course included, is a layer of its own. A test's colour reader starts from
  nothing, never from `background`, so an undrawn cell fails; and a test ties the layers to the
  codes the parser accepts. Why: Body Harvest's lowest land and Mario Golf's out of bounds were the
  backdrop and showed as blank page once the core dropped it (2026-12-11, n64 0.151.0).
- **A local location replaces the registry's fields one level deep** (`{ ...registry, ...local }`),
  and `name` is required. Leave `objectives` out of it to keep the registry's numbered ones; send
  them only with the real labels and every difficulty rule (TS2, 2026-12-05).
- **Read archives by range, and know inputs by their contents.** A pak's names and directory may
  sit at its end (TS2's P8CK): read the header and that tail, then only the entries you build
  from, so `listAssets` stays cheap on a 20 MB pak. Match a file by its magic and the entries it
  holds, not by the name a dump tool gave it (`_gs_tmp_l_20_ST.pak` is `l_20_ST.pak`) (2026-12-05).
- **Files the game ships encrypted can't be inputs.** Homefront keeps TS2's level paks inside an
  encrypted `lsao_cached.pak`, so the extractor takes paks the player has extracted, and its
  "nothing found" note and the README say where they come from (2026-12-05).
- **Objective text may live in the executable, not the level files.** TS2's Story paks hold no
  strings; the labels are in `TimeSplitters2.exe`'s `.data` string table. Search the exe too
  before reporting the text missing (2026-12-05). To map the text to objective ids, find one
  label's bytes, then the pointer to them: its slot minus `id * 8` is the table, and the
  disassembly's most-loaded address near it (`objdump -d -M intel`, grep `# 0x…`) is the
  per-language table array the code indexes. Each objective record's text id then names its
  label; check every level's count against the registry, and an objective whose role you
  already know (TS2's crystal one) against its label. When the level files can't be had (they
  ship encrypted), the exe alone still gives every mission its labels: offer them as locations
  with no map rather than nothing (TS2 0.4.7, 2026-12-23).
- **Pickups from a setup's spawn list: copy every skip the spawn loop makes.** Pin only what the
  loop would spawn: walk the loop's disassembly and list each branch that skips an entry (the
  placement flags, a pad of -1, an index past the loadout, and also a loadout slot of 0, a mode
  flag), then either apply it or name it as unchecked in the reader's comment. Refuse a kind the
  build's setups don't use rather than dropping it, and in the gated test check that every entry
  the reader returns lands on a drawn floor. TS2's first cut pinned an empty slot as "Unarmed"
  and dropped unknown kinds silently; the lenses caught both (0.4.8, 2026-12-23).
- **Expected pixels in tests follow the port's rounding.** A Python-faithful port rounds half to
  even (401.25 → 401.2): write the expected numbers out rather than computing them with
  `Math.round` (2026-12-05).
- **Run a mutation's test green first.** A test that already fails "kills" every mutant: a TS2
  test asserting the wrong note passed a mutation run until the full check caught it (2026-12-05).
- **An extractor is only offered from `plugin/assets.ts`.** The build looks for that file (default
  export: `{ id, extractors: new Map([[gameId, factory]]) }`); a game's `assets.ts` elsewhere is
  never bundled, and `validate` prints `assets: none`. Perfect Dark's objective-text extractor sat
  unoffered for a release, blamed on underscores in its ids, which were valid (2026-12-05).
- **Read a level's setup from the ROM's binary, not the decomp's C text.** Text heuristics drift
  from what the game does: Perfect Dark's `tag(id, n)` names the prop `n` commands on from the tag
  (`setup.c`), not the next `PAD_` within a few lines, which put 563 tags on the wrong pad, and
  text skips `#if VERSION` blocks (an Escape guard that exists only before NTSC 1.0) and literal
  ids. Size each command from the engine's own length table, check the result against the C text
  on every stage once, and explain each difference (2026-12-05).
- **Generate opcode tables from the engine, not the macros.** Perfect Dark's `g_CommandLengths`
  has `#if VERSION` entries and a ternary, and four `commands.h` macros disagree with it in size;
  the engine's length wins, the macro gives only operand roles, and a variable-length command
  (`print`, 0x00b5) is sized by scanning to its terminator. Fail loud on an unknown opcode rather
  than guessing a length (2026-12-05).
- **One background can serve several stages, under another stage's code.** Mr. Blonde's Revenge
  uses Defection's `ame` pads under setup code `wax`: name pads by number from the file the stage
  loads, not by the setup's `PAD_WAX_…` names (the old text builder lost its spawn) (2026-12-05).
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
  of six or more words they share: `gameslate-plugin overlap private/<game>/sources <files>`
  lists each run with its line and source, and exits 1 while any is left; with `--paraphrase`
  it lists the sentences that follow a source sentence with words swapped, to read (#209). Keep the texts in the
  repo's git-ignored `private/` (or a scratch folder), never anywhere else in the repo or a
  worktree (TS2, 2026-12-05; `private/` decided 2026-12-08): name the sources in the commit
  message only.
  `plugin/tracked-documents.test.ts` fails on a tracked PDF, HTML, Word, RTF, EPUB or TXT file
  outside licences and `fixtures/` (data-licensing rule, 2026-12-05).
- **Pins need fact-checking as much as hints.** Seventeen TS2 pin labels named places the level
  doesn't have: a "Dish Control Room" anchored on an oil drum, a "turret" that was a console.
  Label a pin after what its anchor actually is, the model or object type of its setup entry
  (`damfilecabinet`), not after the objective it helps with. A point called a "portal" or an
  "exit" may be the player's start position, so check it. A pin whose object appears only on
  some difficulties gets `hiddenWhen`, built from the setup entry's per-difficulty flags
  (TS2, 2026-12-05).
- **One placement file per character: one pin a spot, hidden from the others.** Sonic Adventure
  loads an act's set file by the character's letters (`SET0100S.BIN`, Sonic's where a character
  has none; the fields' names, `SETSS00S`, `SETPAST00S`, come from the loader's own calls, not a
  pattern). Read every character's file, merge a spot several place into one pin, and give it
  `hiddenWhen: { not: { any: [{ variant }...] } }` for the characters whose file places it (none
  when all do). An object the game shows to one character only (an upgrade) narrows that list,
  and a pin no character sees is dropped: never write an empty `any` (the schema needs one).
  A mode can pick the file over the character: the last story reads `…L.BIN` whatever the
  character, Sonic's where the act has none. Read it as one more reader of the act, gated on a
  `{ flag }` the decoder sends in `state.flags`, only in acts with a file of their own (elsewhere
  the fallback is the character's file already), its new pins numbered after the characters' so
  their ids stay. Gate on the variable the loader tests, not a save flag of the same name:
  `FLAG_LAST_STORY` stays set after the story (a 100% save's menus hold it set while
  `last_story` reads 0), so a dump where the two disagree tells them apart (2026-12-22). A
  character can also have leftover set files the game never loads (2026-12-23). Know
  each entry's kind by its step function's address in the decomp's symbols, through the act's
  object list, never by its index. A flag array the game tests `!= 0` is pinned
  `{ not: { byte: { set, index, eq: 0 } } }`, not `mask: 1`. A save struct's offsets with no
  SH-4 compiler: `offsetof` over the decomp's headers with `gcc -m32` (no field wider than 4
  bytes lays out alike), then match the bits to a screen that lists them (Emblem Results), in
  that screen's order: it listed Sonic's stages in story order, not by stage number
  (gameslate-dreamcast, 2026-12-20).
- **Name an actor from its code, and check its params first.** Six of Ship of Harkinian's chest
  labels named the wrong item, and a dozen actor labels named the wrong character (an OoT
  "Grog", a "Gerudo Fighter" that the code calls a thief). Take a chest's item from the decomp's
  get-item enum, and an actor's name from its overlay Description or, without one, its Navi
  enemy id (`NAVI_ENEMY_*`) and the type enum in its header; the `case`s in Init show where an
  NPC stands. One actor id can be several characters (a father and his five sons, Goron types)
  and its params can pick the variant (Keese types 0–1 are on fire): read the enum before
  writing a params-based label, and pin each id to its enum name in a test (SoH, 2026-12-05).
- **Give a pin status from an item only when owning it proves the pin.** An item that's sold,
  consumed, burnt or traded on (a Deku Shield, Magic Beans, Bombchus, the Odd Mushroom) doesn't
  show which chest it came from: use the chest's own flag, or leave the pin untracked. Check
  how the game hands the item over before writing a "Chest" rule (OoT's Fire Arrows lie free at
  Lake Hylia, Zelda gives the Light Arrows, MM's Link starts with his sword), and test that
  every rule's label is one the pin-label table can produce: a rule no pin matches does
  nothing and nothing reports it (SoH, 2026-12-05).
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
- **Build every published pin from the inputs; don't carry old ones forward.** The Zelda builder
  copied 201 MM exits, grottos and Pieces of Heart from the previous manifest because nothing
  made them; once the maps moved into the extractor there was no previous manifest. Each came
  from the scene: a collision polygon's surface names an exit index into the scene's exit list
  (the entrance there names the destination), and a collectible actor's params name a Piece of
  Heart. Compare the rebuild with the published pins by id, label and position, and explain each
  one you can't derive (one was placed by hand on a moving platform) (2026-12-05).
- **Collision has no rooms.** Sort a floor into a room by where the room's own meshes are: the
  smallest room whose drawn extent holds the floor's centre, else the nearest. A floor under a
  water box isn't water when the box is a puddle a unit deep; count it as submerged only below
  wading depth (Zelda, 2026-12-05).
- **Look for the disc's own mark before writing a distance rule:** in Demon's Souls a part's type
  replaced two guessed limits (2026-12-23).
- **Frame each pin on a layer that shows it.** Grottos are separate layers, each framed on its own
  room; an exit placed by height alone landed on another grotto's frame, thousands of pixels off
  screen. Pick among the layers whose frame holds the pin, then by height (Zelda, 2026-12-05).
- **One exit number can be many places:** group its collision polygons by distance before
  averaging them into pins (Zelda, 2026-12-23).
- **Zelda doors: a `Door_Shutter`'s type holds from `sides[1]` into `sides[0]`** (swapped in the
  front room); a door's lock state needs the scene's switch flags streamed; a door between floors
  is a link with `toLayer` (sdk 0.4.9). gameslate-shipofharkinian up to 0.6.0 had no way to say
  so: MM's Woodfall Temple lost its only small-key door and both staircases, and the route crossed
  floors in a straight line (#13, 2026-12-12).
- **`describe.skipIf` still runs the describe body.** Work done there (opening the gated input)
  throws on a fresh clone before the skip applies. Build gated data lazily inside the tests.
- **Round as the published data did.** Means of integer corners land exactly on .x5; JavaScript's
  `Math.round` goes up where Python's `round` goes to even, and 4 of 189 exit pins moved by 0.1.
- **When a hint correction disagrees with the game's code, the code wins.** A reviewer said MM's
  barn defence starts at 2 AM; the invasion actor runs from `CLOCK_TIME(2, 30)`. Check timings and
  rewards in the decomp (the Oceanside Spider House's wallet is chosen by the day it's paid out),
  then name a walkthrough that agrees (2026-12-05).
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
  misnumbered two bits this way (gameslate-n64, 2026-12-06).
- **A per-level mission word makes a per-level Missions panel.** Give each level's missions
  their own ids (`greece.mission-4`), `section` the level's name, `done` the completion bit, and
  `availableWhen: { all: [{ at: level }, { any: [active bit, completed bit] }] }`: the words are the
  current level's alone, so `at` keeps other levels' missions off the list (their bits are another
  level's missions), and a mission not yet started stays hidden instead of reading Active. A
  mission the game failed gets `failed: <the condition the game records>` (sdk 0.3.37; the plugin
  then requires `@gameslate/sdk` ^0.3.37, since an older core rejects all its packs): the panel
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
  never guesses a bit (gameslate-n64, 2026-12-06).
- **A numbering routine from an unlicensed decomp is code: commit its output as a table.** Sonic
  Adventure's `emblem_mission_number` (a mask per character, a count of the bits below the stage,
  a block per grade) was first rewritten in TypeScript branch for branch; review-data-licensing
  called it a port. The emblem numbers it gives are facts: commit them as a table (character,
  stage → number), with a test that they cover the range once, and write the layout in prose
  ("B a block of 32 past A"), not the routine (gameslate-dreamcast 0.2.7, 2026-12-20).
- **Missions checklist before the check refuses it.** The catalogue check
  (`checkCatalogue`) refuses a `revealWhen`-gated title that an ungated mission, item or section
  also names (Sonic's "Emerald Coast" beside Big's gated one), and a `missionSections` entry with
  neither a `note` nor a `revealWhen`; gate a whole family alike or not at all. A story's steps
  can't be gated one by one, so leave out a step whose name tells what's ahead (a boss). And the
  README's `panels.missions`/`inventory` flags must match the catalogue: regenerate the support
  table with `gameslate-plugin support plugin --built dist/<id> --write` (gameslate-dreamcast
  0.2.7, 2026-12-20).
- **When placed spawns fall short of the game's count, the code spawns the rest.** Kirby 64's
  entity lists place 49 of its 66 shards; the other 17 come from code. Search the ROM for `jal`s
  to the spawn routine (Kirby's `func_800FCD14`: 11 callers) and to the save helper, and read
  each caller's save-index argument: an instruction immediate (Adeleine, the minibosses' drop) or
  a table row the routine indexes (the enemy-wave rooms' ovl18 table, row = the room entity's
  id). Read those values from the ROM in the extractor, checking each instruction word's top
  half, and census the total: every index once (gameslate-n64, 2026-12-06).
- **A spawn-list mark can mean "out", not "gone".** Yoshi's Story writes -1 over a placed
  entry's word when its actor spawns and writes the word back when the actor leaves the screen,
  so -1 covers a live actor as well as an eaten fruit. Eaten is -1 with no live, unkilled actor
  pointing back at the entry (`Actor + 0x1D8`). The game spawns before it writes -1 and writes
  the word back before it kills, so read the list, then the pool, then the list again, and call
  an entry gone only when both lists say -1: read once, a melon coming on or going off screen
  flickers eaten. Count an actor that is spawned but not yet listed as holding its entry. When the
  object's behaviour is an overlay the decomp leaves unsplit, take its ROM range from the unit
  header and scan it for `jal`s into main. That lists every way out: Yoshi's fruit overlay has
  one of its own, which writes the word back, and eating it is Yoshi's code (gameslate-n64,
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
  objects that spawn a free melon and then kill themselves did (gameslate-n64, 2026-12-06).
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
  the result in the compiled code (gameslate-n64, 2026-12-06).
- **"Missing ground" may be a second model, not a new format.** Bomberman Hero's maps 0E and 12
  drew 36 and 156 triangles, and their undrawn data was taken for a height grid; the map's file
  entry had three more words (+0x14, +0x18, +0x1C), each the offset of a whole model in the file
  (0xFFFFFFFF for none), and the second held the ground the replay stands on. Before decoding
  data you can't place, dump every word of the record that points at it, and test each against
  the replay: a floor exactly under a standing player's height is proof. Check every word on every
  map against the ROM in a gated test: one entry (0B) repeats another map's offset into its own
  texture data, so list such strays by map with the word they hold, and throw when the slot holds
  anything else or another map has one (gameslate-n64, 2026-12-06).
- **A start-up guard decides from the bytes it needs first, and reads nothing else.** Bomberman
  Hero's start-up screens are told by the health bar's length 0, but the first cut read the map
  index and its record pointer before looking at the bar, so a boot frame whose pointer wasn't set
  yet threw instead of reporting the title. Read the deciding bytes, return the start-up state,
  and only then read the pointers. Cross-check the start-up state against every value the
  power-on frames show cleared (HUD counts, score) and throw on any other, a test row each, so a
  cleared bar on a wrong address can't pass as the title; test the poll on synthetic memory with
  the pointers 0 (gameslate-n64, 2026-12-07).
- **Find a progress table through the code that saves it, and take its meaning from the code
  that reads it.** Bomberman Hero has no decomp; capstone over a snapshot's `rdram.bin` (the code
  is in RAM: search for `lui`/`addiu` pairs that form the address, then disassemble around them)
  found the save slot's packer, the per-stage table it packs (0x80134808) and the stage-select
  check that reads 0 as locked, 6 as open and every other value as cleared. Value-watching alone
  had a stage read 1 mid-stage and looked like a bug; the reader says the game counts it cleared.
  Read the same code for the table's stride (planet × 21 + area × 7) and for the game's own list
  of which slots exist (an area table of stage counts), and commit that list as ids with a ROM
  check (gameslate-n64, 2026-12-06).
- **An object type usually indexes a descriptor table: read it before guessing types.** Bomberman
  Hero's objects carry a u16 type (+0xE4) that the code multiplies into a 0x60-byte descriptor
  table in static data; the descriptors share a shape by kind (pickups alike, doors and plates
  alike), which narrows "enemy or item" to a few fields to confirm. The descriptors hold developer
  name strings: use them to read your own notes, never commit them (game text).
- **Tie a spawned thing to a save bit by tracing the scripts that spawn it.** Conker's cash
  records are all `removed` at load: a task's script brings each out (`start`, by unique id), and
  a done task never runs again, so "the task's bit is set" is "this wad is taken for good". An
  abstract interpreter over the task scripts (values a number or unknown, both ways of an unknown
  branch, a visit cap per instruction) finds which task names which record, without running
  the game. Answer the queries the scripts branch on where you know the answer: a level query
  answered "unknown" tied the bees' task to cash in three levels it never runs in; answered with
  the level, it tied it to none. Check the table against the ROM in a gated test, commit only the
  ids (gameslate-n64, 2026-12-06).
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
  thing where that entry puts it (gameslate-n64, 2026-12-06).
- **A `pgrep -f` wait loop matches itself.** `until ! pgrep -f mutate.py; do sleep 3; done` has
  "mutate.py" in its own command line, so it never ends, and a watchdog gated on the same pgrep
  ("kill any vitest older than 60 s while mutate.py runs") went on killing every agent's
  `yarn check` for 17 hours. Wait on the PID you started (`wait $pid`, or `kill -0 $pid` in the
  loop), and stop a watchdog when its job ends (gameslate-n64, 2026-12-06).
- **Placed objects may sit in a slot the game can name.** SSSV spawns a level's n-th placed
  object into `objects[MAX_OBJECTS - n]` of a pool reset at load (the game's own lookup relies on
  it), so "is placement n still out" is one slot read, with no record of its own. Check the slot
  still holds that placement before trusting it: a freed slot is reused by script spawns. Stream a
  fingerprint of the slot's start position (1..255, 0 for empty) per placement, and let the pin
  test equality with its own fingerprint as one `{ byte: { set, index, eq } }` condition (sdk
  0.3.36; before it, a fingerprint took up to 9 `bit` nodes, each set bit plus `not` of the
  clear ones) (gameslate-n64, 2026-12-06).
- **A camera that follows an object, not the player, marks a scripted level.** SSSV's camera
  follows the player (`followType` 1) everywhere but Evo's Escape, where it follows a rig object
  and the script drives the animals from the controller: no variable names the animal steered,
  so its position is a blocker, not a search (gameslate-n64, 2026-12-06).
- **A decomp's maximum beats a cheat tool's.** ScriptHawk gave SSSV's energy maximum as 0x82; the
  decomp sets 0x7F for every species and clamps to it. Read the setter before committing a max
  (gameslate-n64, 2026-12-06).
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
  RAM too (gameslate-n64, 2026-12-07).
- **An `at` in a collected condition is never unknown.** `at` compares the location, which is
  always streamed, so `{ all: [counter, { any: [at …] }] }` reads unmet, "missing", on the menus,
  while loading and in cutscenes, even though the counter isn't streamed there. Write the place
  test as "not in another place" (`{ not: { any: [at the other places] } }`): off the places it is
  met and the absent counter makes the pin unknown. Test the menus, loading and cutscene rows
  with the counter absent (Banjo-Kazooie's Jinjo pins, gameslate-n64, 2026-12-07).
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
  and a card that says why (gameslate-n64, 2026-12-07).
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
  (gameslate-n64, 2026-12-07).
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
  and the status agree for every status, and census the pins against the ROM (gameslate-n64,
  2026-12-07).
- **Data a script hands another script is found by the handing, not by scanning for the data.**
  Paper Mario's trees and bushes take their drop lists through `Set(LVar0, config)` and a
  `BindTrigger` or `Exec` of the room's own copy of the shake or search script, which has no fixed
  address: recognise that script by how it unpacks the config (its buffer reads, and the call that
  does the work), then read the config whose pointer reaches it, past an `Else`, a `Set` in the
  other arm and an `EndIf` and nothing else. Count every such bind no `Set` reaches as unread, so
  a pattern you didn't foresee shows up in the census instead of vanishing. A struct the decomp
  declares in a `.c` (`FoliageDropList`) still comes from the probe through `sourceTypes`, and an
  array's stride from `offsetof(Type, arr[1])` (gameslate-n64, 2026-12-07).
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
  reward over its map's floor (gameslate-n64, 2026-12-07).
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
  the run at any earlier branch's target inside it (gameslate-n64, 2026-12-07).
- **A test that fails only under load: keep its numbers, and ask what wrong input gives exactly
  them.** Save the failing log (`> log 2>&1`), not a grep of it. Make the assertion print the
  values it compared (the frame, the affine), not just `false`. Then work out which single slip
  would produce those exact numbers. Conker's spawn test failed twice in full runs and once in
  about 140 runs of its file, never on a rerun of its seed. All three were square frames, the x
  range taken from the z range: that pinned the fault to the frame's x extent, where reruns had
  found nothing, and the test now prints what tells the framing from its input. To repeat a run
  "under load" on the shared machine, use `--sequence.shuffle` and loops of the one file, not busy
  loops. Other agents wait for the load to drop before they commit (2026-12-07).
- **Write a Ref panel's rules from the game's code, and check the instructions in the ROM.** With
  the guides behind bot walls, Bomberman Hero's pickup panel came from its pickup routine instead:
  one `switch` on the touched object's type (a jump table of 25 cases) says what every pickup
  changes and its limit (`slti at, t3, 200` for the gems that grow the health bar, which the
  README had credited to hearts). The replay confirmed it (the bar grew exactly where the gem count
  wrapped past 200). The code is loaded linearly from ROM 0x1000, so a gated test can decode each
  quoted instruction in the player's ROM (see "by what it does", below). State a threshold table as the rule it encodes ("gold
  needs every stage at 5": the first threshold is the stage count × 5) and leave its other values
  out: they are gameplay values (gameslate-n64, 2026-12-07).
- **Name a save bit by the object that sets it, not by when it rose.** Bomberman Hero's gold bombs
  rose one bit at a time across the replay, but a 2500-frame step can't say which pickup it was.
  The pickup routine's case for that type passes the object's own parameter (+0xA6) as the bit;
  the spawner fills that field from the map's placement record; and the placement lists are a
  static table in the ROM (map → list, 16-byte records, an end record). Reading every list gave
  each bit exactly one stage, which a gated test pins as ids, and the replay agrees twice over:
  each gold bomb object it holds sits on its bit's map, and each bit rose on or leaving that
  stage. Read the spawner's skip tests before you pin a record: two duplicate bit-0 records sat at
  30000, 30000, 30000, a coordinate the spawner refuses to place, and showed up only as pins off
  the drawing (gameslate-n64, 2026-12-07).
- **Prove an object array's frame by its placed objects, and its roles from the code, not the
  names.** For Bomberman Hero the object loops (`slti at, t, 78` from slot 14, skipping a slot
  whose +0xA4 is 0) gave the slot range and the live test, and the map's placement list gave the
  check: 285 of 287 live pickups in the replay stood within a unit of a record of their type, so
  the positions are the map's frame without matching anything on screen. Roles are harder: the
  type table's developer tags name families, not "enemy"; a touch-damage byte and a score byte
  each turned out to cover pickups too. Pin what a code path names (the pickup switch's cases,
  checked through its jump table in the ROM), and leave enemies off with the blocker written down
  rather than guess them from tags or from what hurts (gameslate-n64, 2026-12-07).
- **Check the game's code by what it does, not by its words.** A gated test that compares
  instruction words commits the game's code. Decode instead (gameslate-n64's shared `plugin/mips.ts`): assert the
  instruction and its immediate (`slti` 200), and for a jump table, follow each target and assert
  the globals it loads and stores, what it adds and which routine it calls, comparing cases with
  each other (the extra-life case calls the routine the gem case calls for a life) rather than
  pinning their addresses. A walk in address order stops at the first `b`; pass the arms of an
  if/else on purpose (gameslate-n64, 2026-12-07).
- **A save byte means something only in one state.** Castlevania: Legacy of Darkness's character
  byte holds the loaded file's value at file select, changes at the player select, and reads 0
  through the attract demo while Cornell plays (the demo never passes the player select). Read such
  a byte in play only, and test that it isn't sent in the other states. A shared save run (`drive
  attract --save` with a boot recipe) that picks each option in turn settles what each value means
  where one TAS, holding one value from boot to end, can't (gameslate-n64, 2026-12-07).
- **A state id alone isn't proof of play.** The same game runs a scripted fly-through of other
  stages inside its gameplay state after one character's pick: no HUD, the clock at 0:00, the
  model fixed in place, on maps the opening also uses. Before trusting a play state, check the HUD
  and that the model moves across the run (gameslate-n64, 2026-12-07).
- **A front end may not count as a game.** Bomberman Hero's title, file and score screens read as
  start-up, so a save's progress shows only once a game starts. A save run can still check the RAM
  tables directly by their layout, against the game's own score pages (gameslate-n64, 2026-12-07).
- **Gated tests over several runs:** pass the run folders in one env var split by
  `path.delimiter`, in a fixed order, and assert each folder's snapshot count, so a missing or
  short run fails rather than passing on fewer frames (gameslate-n64, 2026-12-07).
- **Menu labels are game text.** Recipes, READMEs and comments describe a menu item by its place
  ("the title menu's first item", "the save-data menu"), not by quoting it.
- **Read a spawn gate from the game's code, and check two gate bits don't read one flag.**
  Castlevania: Legacy of Darkness's spawn check (disassembled from the replay's RAM with `llvm-mc
  --triple=mips`) tests character, difficulty and event bits; its 0x20 and 0x80 bits read the same
  flag, so an entry with both never spawns. Pin the gate decoded (op and immediate, through
  `plugin/mips.ts`), and use the spawn list's runtime state in RAM (a spawned bit beside the ROM's
  bytes) as the evidence that an entry spawned: compare only the ROM's bytes with the ROM
  (gameslate-n64, 2026-12-07).
- **Before calling a figure on screen an enemy, check it isn't the player.** A README called a
  figure beside the player an enemy; it was the player's own model (gameslate-n64, 2026-12-07).
- **An unknown kind gets its own category, never a known one's.** Items whose kind no run named
  go in an Unidentified category, so a key among them doesn't drop out of the Keys filter.
- **Find the camera to check actors against the screen.** The look-at and eye are the float
  triples a few hundred to a few thousand units above the player across snapshots (Bomberman Hero:
  0x8016E140 and 0x8016E14C). Projecting live objects through them onto `screen.png` makes "is this
  type an enemy" a quick check across a whole TAS. "Moved since placed" (a live object against its
  placement record, a few units' slack for types that spawn offset) is the cheap motion test; a
  type counts as an enemy only when both agree, and bosses (still bodies, moving attacks) stay out
  (gameslate-n64, 2026-12-07).
- **Keep TAS windows short, and their snapshots out of a gated test's folder.** A BizHawk 2.8 run
  resumed from a state with a snapshot every 15 frames grew past 6 GB, slowed to a snapshot a
  minute, and wrote stale screenshots; its snapshots landed in the movie's folder and would have
  changed counts a gated test pins. Snapshot every 30+ frames, about 20 at a time, and move a
  window's snapshots to their own folder.
- **A drawing several locations share is built once, by one asset.** A layer may draw a
  floorplan another asset of the same game builds (MAP-21, a core with sdk 0.7.3): the core
  writes the location once that floorplan is written this run (or kept with an up-to-date asset),
  and fails its asset, naming the floorplan, when the run ends without it. So a whole-castle
  layer under each of 30 zones is one `castle` asset's floorplan, named by every zone's layer as
  `maps/castle.svg`, not rebuilt in each zone (Symphony of the Night did that before 0.7.3). Keep
  the drawing's asset free of layers naming the zones' drawings: two assets each waiting on the
  other's floorplan both fail. A core older than this fails every asset whose layer names
  another's floorplan, so require `@gameslate/sdk` ^0.7.3 once you rely on it. One asset holding
  the world and all its sectors is fine too (The Wind Waker's Great Sea, 49 sectors built in under
  a second in the sandbox, gameslate-gamecube, 2026-12-16). Either way, test the rule: the gated
  disc test runs every listed asset and asserts `builtAssetProblems(assets)` is empty (sdk 0.7.3:
  the core's writer's own rule, never a copy of it). `isValidAssetOutput` checks one output at a
  time and can't see a layer's floorplan: ps1 0.4.3 passed it and built 4 of Symphony of the
  Night's 34 assets, on Linux and Windows alike.
- **A layer that hides cells can still have a rendered picture.** A `map` image with the layer's
  id is shown, when the map's switch is on the picture, cut to the shapes of the cells the spoiler
  level draws whole (MAP-27). A shape with no `data-cell` uncovers nothing (it's drawn as on the
  line plan), and lines and open polylines cut nothing out, so give every cell a
  filled or closed shape covering its whole area (Symphony of the Night: each room's rectangle),
  or its part of the picture never shows. Frame the picture as the layer's floorplan (the same
  viewBox square), so pins and the player line up; draw a 2D game's tiles at no more than one
  picture pixel a game pixel, averaged down to a size a phone decodes whole (gameslate-ps1 caps
  at 3072 px). Read the tiles where the game puts them in video memory (its loader's strip table),
  not where a file seems to hold them: SotN's colour tables sit among the stage's tile strips,
  and a save room's walls come from `F_GAME.BIN` (gameslate-ps1, 2026-12-17). Lay a room's
  layout at its own rect (SotN's `LayerDef.rect`, which the game takes as the room's), for the
  line plan's walls and the picture alike: a review found the two reading one room differently.
- **One picture for a layer many places show: give their layers one id.** A layer's picture is
  `maps/<layer id>.<ext>`, so a whole-castle layer with an id per zone would need a copy of the
  picture per zone (30 for SotN, 0.7 MB each). Give every place's copy of the shared layer the
  shared id (layer ids need only be unique within a location), and have the asset that draws the
  shared floorplan write the picture too. A picture framed as a whole game's map must cut what
  reaches past that map (SotN's Outer Wall outside, the road up to the entrance), where a single
  place's picture fails such a room (gameslate-ps1 SOTN-18, 2026-12-17).
- **People from the stage's own entity layout, not from a guide's screenshot.** A PS1 stage
  overlay lists each room's entities (`LayoutEntity`: x, y, id, slot, params); the id is the
  `EntityUpdates` table index plus one, and sotn-decomp's `e_init.c` comments count from 0 in
  some stages and from 1 in others, so compute the index, don't read the comment. A header
  without a layout pointer (SotN's Castle Center) has its table where the build's splat config
  names it; a boss overlay's room header gives a scene's room. Expect the count the game has,
  inside the zone's rooms, and fail the asset otherwise: a params filter left out found the
  Ferryman twice as often. Name a person once the game's own met flag is set (gameslate-ps1
  SOTN-19, 2026-12-17). Names over a whole map are `poi` pins with the area as `area`, so they
  wait for the area like its pins (as Wind Waker's sea sectors).
  Every reader of that layout (people, relics, pickups) takes the same table lookup: SotN's relic
  pins read only the header's pointer and skipped eleven stages silently, so five relics had no
  pin while the people reader found those stages' tables; a room that lists entities and has no
  table found throws. An item can sit inside another entity (SotN's Alchemy Laboratory glass
  cases: params index a relic table in the overlay), so a gated disc test lists what in play has
  no placement, and names why each (bought, a boss's reward) (gameslate-ps1 SOTN-36).
- **Tell an actor's kind by what its own files do, not by its name.** Five ship names share
  `daObj_Ikada_c`, which picks its collision by a params field; the submarines are the kind whose
  collision on the disc carries the exit the decomp sends into the submarine stage
  (`dStage_changeSceneExitId`). The disc check found exactly the game's seven. A place reached only
  through another stage (Outset's fairy fountain, through the Fairy Woods) has no doorway on the
  world map: leave its pin out, name it in the gated disc test and the README's Limitations,
  never pin it at a guessed spot
  (gameslate-gamecube, 2026-12-16).
- **Where the executable keeps C++ RTTI, the class names tell look-alike objects apart.** Read the
  most derived one: a first guess from shape was the base class (gameslate-xbox360, 2026-12-23).
- **A Unity game's files:** read offsets unsigned; a script index of -1 is a deleted script; a
  GameObject's first component is its Transform; climbable platforms can sit in the logic scene, not
  only the room's. Check whether rooms' coordinates overlap before choosing one seamless map, and
  list every room scene and account for everything in it (gameslate-blasphemous, 2026-12-23).
- **A game's flags looked up by name are read by position, and only the positions commit.**
  Sonic Unleashed (gameslate-xbox360, 2026-12-21) names its save flags in a FlagList.xml on the
  disc and its code looks each one up by name, then reads it by its place among the list's flags
  of its type. A plugin's live code gets only game memory and a catalogue's conditions are fixed,
  so a table built from the disc can't feed them: commit the positions of the flags the pack reads
  (an id, data-licensing's "ids commit"), never the list or its names, and check them against the
  player's own file in a gated test that compares a digest of the "position=name" lines, so the
  names stay out of the repo too. Read the records the game allocates one by one in a few reads
  of neighbours (never across a wide gap the game may not have mapped), check the vector's length
  against the list's count and each value against 0/1 (a wrong read drops the flags alone), and
  show nothing until a flag every played save has (the World Map visited) is set, so a blank save
  never reads as nothing cleared.
- **A gated test pairs things the way the core does.** A disc test that paired each
  `render.<place>` with a `map.<place>` asset by name failed once a shared sea asset built the
  sectors' layers ("A layer several locations share is built by one asset", above): the core
  pairs layers by id across every asset's places, so the test failed for no real fault in the
  maps. Find the partner where the core finds it (by layer id, in whichever asset builds it),
  not by a naming habit (gameslate-gamecube `9ed7514`, 2026-12-16).
- **Strip XML comments before reading a game's XML with patterns.** Games keep old values
  inside comments: Sonic Unleashed's Dragon Road keeps a mission's old start commented out
  inside `<Position>`, and a regex read it as the start (gameslate-xbox360 `2ea54c0`,
  2026-12-22).
- **A floorplan path takes only M, L, H, V and Z.** Flatten curves (Béziers, splines) into
  straight steps yourself, and draw a straight run as one step, not many (gameslate-xbox360
  `2ea54c0`, 2026-12-22).
- **A place with no position read picks its map by location id alone.** Two places that need
  different maps (an act by day and by night) need different location ids, or both show the
  first one's map (gameslate-xbox360 0.2.17, `rooftop-run-night`, 2026-12-22).
- **Make up test values from scratch, never from a dump you just read.** A value typed in right
  after reading a disc dump tends to be the dump's, which commits game data in a test: a review
  found a start position copied this way (gameslate-xbox360 0.2.17, 2026-12-22).
- **Each playable form can have its own start tag: read the stage file before calling a start
  absent.** Sonic Unleashed's night acts have no `<Sonic>` start, so a survey reading that tag
  reported "no start" and a brief relayed it; each night stage file starts the Werehog under
  `<Evil>`. Open one file of each kind of stage and list its top-level tags before writing a
  reader for it (gameslate-xbox360 0.2.19, 2026-12-22).
- **A game's own number may not be a plain number: never parse it loosely, and never quote it.**
  Two of Sonic Unleashed's night stage files write a start coordinate with an `f` after it, or
  with two points, which the game reads its own way. `parseFloat` would guess; the reader reports
  the start unreadable and the map pins the route's own first point (the guide path, which begins
  by the start in every act whose start reads), saying so in the README. Describe such a value's
  shape in a comment, never the value: a review caught a disc's coordinate quoted in a doc
  comment as the example (gameslate-xbox360 0.2.19, 2026-12-22).
- **Read a list of objects by type pattern one element at a time.** Matching `<(\w+)>…</\1>`
  over the list's body takes each object whole, so a field inside an object that shares a type's
  name (`<Ring>0</Ring>` in a spawner) is never read as a second object; a test holds that case
  (gameslate-xbox360 0.2.19, `readSetObjectsMatching`).
- **In written Ref text, "Name: fact" notes break a reader's sentence chain.** A list of
  "<person>: <what they do>" lines reads as a table, not a story: write sentences that follow
  on from each other (gameslate-ps1 0.4.23, the Chrono Trigger rewrite, 2026-12-22).
- **A Ref manual's sweep covers the pack's own older sections too.** Doom 64's always-shown Levels
  list named its four secret levels from a new game (gameslate-n64#2). With no lasting record of
  levels reached, gate each secret level on `{ at: <its map> }`, in a section of its own: a gated
  entry in a shared section gives its header a count at Everything ("1/5"). Hold the names back
  from asset-build labels as well. A changed Ref section list also changes the README's
  `panels.reference` line and the support table: run `yarn build && yarn validate && yarn support`
  before the full check (2026-12-23).
- **A `collectedBy` says "finished with", so give it only to what is.** A ticked pin has no "Mark
  route", leaves the AI's list of pins and goes with "Hide completed markers", and until it ticks
  it is a find, not drawn at "Only what I've found". A switch that works once fits; a door that is
  gone through again doesn't, though the game says it has been opened (gameslate-idtech1 DOOM-25,
  Ryandev/gameslate#271, 2026-12-23).
- **Prefer a state the game's memory holds now to one remembered between polls.** Doom clears a
  one-time switch's line type as it is used, so the line answers after a restart or a loaded save.
  A first version that remembered what had changed since the level began kept stale ticks when a
  save from later in the same level was loaded (gameslate-idtech1 `switches-live.ts`, 2026-12-23).
- **An open-source engine can prove its offsets here, headless.** Start the pinned build on free
  data with its own demos and read `/proc/<pid>/mem` in a gated test: Freedoom's demos showed the
  switches the engine follows are exactly the ones the Map pins. Wait for the new program to be
  mapped before opening its memory, run two engines at most, and stop them by PID
  (gameslate-idtech1 `src/engine.test.ts`, 2026-12-23).
- **Look for names and records the player's own files or engine already keep** before writing a
  list: Doom's level names are in the re-release's menu script, and dsda-doom keeps the player's
  best on every level (gameslate-idtech1 DOOM-22, DOOM-24, 2026-12-23).
- **A gated test the full check skips still has to run before a release.** An extractor golden
  that needs a downloaded file is skipped by `yarn run check` and `--remote`, so a stale one was
  first seen by the tag's release run. Run it from a `.githooks/pre-push`, as gameslate-idtech1
  does (2026-12-23).
