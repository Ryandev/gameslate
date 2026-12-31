---
name: build-mabel-plugin
description: Build a Mabel plugin for a game, from choosing how to read its state through memory addresses, packs, asset extractors, tests and release. Use when adding a game, reading a new value from a game, or making a plugin's map assets.
---

# Building a Mabel plugin

A plugin teaches Mabel one or more games. It runs in Mabel's sandbox (QuickJS: no files, no
network, no Node APIs) and gets only what the core hands it: a game's memory (`GameMemory`) for live
state (plus `memory.log?.(...)` for session-deduplicated diagnostic lines), and the player's own files (`InputFile`s) for assets. Work through the steps in order. Don't
skip verification: a wrong address that looks plausible is worse than no address.

**Fleshing out a game? Start from its open list,** what it lacks, by name:

```sh
yarn mabel-plugin open-list plugin --built dist/<id> --game <game-id> --maps <built maps>
```

`--maps` holds one folder a game (`extract-assets --out-dir`); without it, no pictures.
First what a player would miss: logo, pictures of bosses, enemies and people, controller, overworld map.
Find an unknown total in the game's data (`count`: `of`, `from`). "Not in this
game" isn't "not drawn yet".

**Before anything else, is it a game we support?** Single player, no anti-cheat, and nothing for playing
against other people (PvP, ranked or competitive network play). Co-op is fine. Check whether it has
anti-cheat, in any mode, and whether other people can turn up as opponents, and write down what you
checked. A plugin never shows a human opponent's position, health or items.

## Read the file that applies

The pitfalls, and the sections that only some games need, are in the files beside this one.
Read each when its line says, not before. They cite sections by the numbers here (§1 to §8):
§3 is in this file, `collectibles.md`, `collected-state.md` and `spoilers.md`; §4 in
`addresses.md` and `decomp.md`; §5 in `assets.md`, `maps.md`,
`drawn-maps.md`, `height-shading.md`, `actors.md` and `rom-maps.md`
(§5, item 20, the theme, is in `assets.md`); §6 in `tests.md`. A new lesson goes in the file it
belongs to, and here only when every plugin needs it.

**By step:**

- `addresses.md`: Read for any game whose state is read from memory, before you look for or write down an address.
- `reading-state.md`: Read before you write the decoder: phases, menus, stale values, saves and what the HUD shows.
- `collectibles.md`: Read when the game has checklists, pins, collectibles, item grids or mission steps the save records.
- `collected-state.md`: Read before you decide from a save bit, a spawn mark or a freed object that something is collected or done.
- `spoilers.md`: Read before you name anything the player may not have met: missions, checklist rows, headings, pins.
- `maps.md`: Read before you draw a map, place a pin on it or build routes, from any source.
- `drawn-maps.md`: Read before you paint a map's picture from the game's own tiles, textures or models.
- `height-shading.md`: Read before you shade a map's ground by height, relative to the player.
- `actors.md`: Read before you read the game's actor list, or put enemies or people on a map or in the Ref.
- `assets.md`: Read when the plugin has `assets.ts` or committed map data: extractors, pictures, game text, the sandbox's limits, the theme.
- `tests.md`: Read before you write the plugin's tests.
- `ref-manuals.md`: Read when you write a walkthrough, a Ref manual or hint text.
- `ref-gating.md`: Read with `ref-manuals.md`, before you gate any part of a manual on the player's progress.

**By console or engine:**

- `decomp.md`: Read when a decompilation of the game, or of a sister game, exists (or you are about to search for one).
- `n64.md`: Read for an N64 game: cheat-list addresses, TAS replays and attract demos, overlays, how the core finds its RAM.
- `rom-maps.md`: Read before you decode a ROM or disc: its tables, packed data, collision, textures.
- `ps1.md`: Read for a PS1 game. Its build ids are in `addresses.md`.
- `ps3.md`: Read for a PS3 game.
- `xbox360.md`: Read for an Xbox 360 game.
- `dreamcast.md`: Read for a Dreamcast game.
- `gamecube.md`: Read for a GameCube game.
- `native-ports.md`: Read for an open-source port that runs as its own program (Ship of Harkinian, 2 Ship 2 Harkinian, dsda-doom).
- `doom-engine.md`: Read for a Doom engine game. Its ports are native ports too (`native-ports.md`).
- `unity-mono.md`: Read for a Unity or Mono game.

## Before every release

1. **Review** everything since the last tag: `/review v<last>..HEAD` (`.claude/commands/review.md`;
   without slash commands, apply each `.claude/agents/review-*.md` yourself). Fix every high
   finding: committed game text, traced positions or table values, unknown shown as 0, an
   untraced address.
2. **`yarn audit:deps`**, and accept nothing without a reason and an expiry (§8).
3. **Pins traced**: every `image` build's `sha1` is from `mabel drive sha1` or `disc-check` (or a run's
   `run.json` `dataTrackSha1`), named in full in the game's README on a line saying so (§4, "Pin
   the build"; `plugin/pin-provenance.test.ts` checks the line).
4. **Labels match the evidence**: each build's `verification` is the run the README's
   `## Verification` names, as the console's row in `memory-offsets.md` requires (§7); nothing
   above `attract_only` for a console without a row. A `shared_save` game names
   each save there, with where it was found and its sha1 (`plugin/verification-evidence.test.ts` asks for one).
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
   `plugin/manifest.json` only for a feature the sdk README marks "requires `@mabelguide/sdk`
   ^0.14.0" or later, to that version. Never set it to the sdk you build with: an older core
   would refuse a plugin that uses nothing new. A core older than 0.14.0 refuses a manifest with
   the key, so the schema refuses a `minSdk` below 0.14.0: older features need no `minSdk`.
8. **Notes for players**: `release-notes/<version>.md`, written before the tag, says per game what a player
   notices (`.claude/rules/commits-and-releases.md`); `node tools/release-page.mjs check <version>` passes.
   The release stops without them. A game the manifest doesn't list has no heading there; `mapsSince` moves with the version.

## 1. Pick the state source

Decide before writing code, and write the decision in the README.

| The game is… | Read state from | Addresses come from |
|---|---|---|
| an open-source port (Ship of Harkinian, dsda-doom) | its process memory | `offsetof` / `sizeof` from its own headers, compiled for its ABI |
| a console game in an emulator (N64) | the emulated RAM (the core finds it; big-endian, KSEG0 `0x80…` addresses) | a decompilation built **byte-identical** to the player's ROM; else a TAS replay's snapshots against the screen (`memory-offsets.md`) |
| a console game in an emulator (PS1) | the emulated 2 MB RAM (the core's psx platform finds it by the boot EXE's code; **little-endian**, KSEG0 `0x80…` or KSEG1 `0xA0…` addresses) | a decomp building the boot EXE byte-identical (an `offsetof` probe for `mipsel`); else leads (GameShark, RA) checked against a TAS replay's snapshots in BizHawk where TASVideos has a movie for the build, an attract run's where it hasn't (`memory-offsets.md`, the PS1 row) |
| a console game in an emulator (GameCube) | MEM1's 24 MiB in RetroArch's Dolphin core (the core's gamecube platform finds it by Dolphin's shared-memory object; **big-endian**, cached `0x80…` addresses) | a dtk decomp's `symbols.txt` and an `offsetof` probe of its C++ headers for `powerpc-eabi`, confirmed on screen with shared saves (`memory-offsets.md`, the GameCube row; mabelguide-gamecube's Wind Waker is the worked example) |
| a Unity game on Mono (`Managed/Assembly-CSharp.dll`) | its classes and fields by name | `memory.mono.find()`; `memory-offsets.md`, "Unity games on Mono" |
| a closed PC game | its process memory | leads (LiveSplit autosplitters, RetroAchievements code notes), verified live, read by signature (`memory.scan()`) |
| protected by anti-cheat (VAC, EAC) | **nothing** | don't: use its mods or console, or skip it |

## 2. Scaffold

```sh
yarn dlx -p @mabelguide/sdk mabel-plugin init my-plugin --id my-plugin --name "My Plugin"
```

Then `yarn install && yarn run check`. `check` runs the typecheck, the tests, the build and
`validate`, and it's what CI runs. Commit only through
`yarn check-and-commit -m "type(scope): description" <path>...`, which runs the check and commits
just those paths only when it exits 0: a commit chained with `;` after a check killed with 129
went in anyway (mabelguide-n64, 2026-12-06). Two traps: when a parent folder has its own
`package.json`, give the new folder an empty `yarn.lock` before `yarn install`; and `init`'s
`git init` may name the branch `master`, so rename it (`git branch -M main`) before the first push
(mabelguide-blasphemous, 2026-12-23). You get:

- `plugin/manifest.json`: the plugin's id, name, version, `sdkApi`, and `games[]`;
  `name` heads the plugin's card in Settings, so it's what the player knows it as: a console
  plugin names the console in full ("Nintendo 64", "PlayStation", "GameCube"), a game or port
  plugin names the game or port ("Doom", "Perfect Dark"). No bracketed note and no bare
  abbreviation: "N64 (emulator)" and "PlayStation (PS1)" were renamed (the maintainer,
  2026-12-14), and `plugin/manifest.test.ts` fails on either. How it's read (the engine, the
  emulator) goes in the README;
- `plugin/live.ts`: the plugin module, with its packs and memory sources. Put the decoder in
  `plugin/decode.ts` and the offsets in `plugin/offsets.ts`, both imported by `live.ts`. When a
  plugin supports multiple games (like `mabelguide-n64`), give each game its own folder
  `plugin/<game-id>/` (`source.ts`, `pack.ts`, `addresses.ts`, `map.ts`, `assets.ts`, etc.) and
  keep only `manifest.json`, `live.ts`, `assets.ts` and shared helpers at `plugin/` root. The
  bundler follows the imports. Before a new game's first commit, list the functions it and the last game both declare: the same
  body goes once in a shared file, not in three `source.ts` (Super Mario Sunshine, 2026-12-31).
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
  rise above its cap. With new files, run `yarn eslint <folder>` and `yarn build` before the first
  `check-and-commit`: the caps skip them, and only the build finds an unbounded spread,
  in a game no list names yet too.
  A new scaffold is at 0/0, so keep it there. After fixing warnings, `yarn
  lint:caps --update` lowers the caps; commit `lint-caps.json` with the fix. Caps never rise. A
  cast goes away through a zod parse or a type guard, never through a different cast. Why: until
  2026-12-11 the template had no lint, and a plugin scaffolded from it shipped `as` casts the
  core refuses;
- CI (`yarn install --immutable`, then `yarn run check`; the release workflow runs the whole
  check before it publishes), and `.claude/skills/`: this skill and `verify-mabel-plugin`;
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
  `machine-paths.test.ts`, `pin-categories.test.ts`, `next-step.test.ts` (Next names nothing held back),
  `list-counts.test.ts` (a count is of as many as its list), `verification-evidence.test.ts` (a `shared_save` game's README names its save), `caveats.test.ts` (a README has `## Caveats`, or the line saying every value read was seen, and "(untested)" stands nowhere else), `marks-held.test.ts` (every step, quest, boss and chest list that ticks is named in `plugin/held-marks.ts`, the list your disc or cartridge test loops over), `sandbox-globals.test.ts` (no
  `TextDecoder` in what `live.ts` and `assets.ts` reach), `decomp-search.test.ts`,
  `tracked-documents.test.ts`, `spec-trace.test.ts` with `docs/specs/README.md`, and
  `tools/verify-specs.test.ts` with `verify/README.md`;
- `.env.local.example` and `tools/local-env.mjs` (the core's, unchanged): machine settings come
  from the environment or the git-ignored `.env.local`, never a default in tracked code. Name a
  player's file `<GAME>_ROM` (a ROM, an executable, an archive) and a snapshot folder
  `<GAME>_SNAPSHOTS` (a TAS or attract series), list each in the example with a made-up path, and
  gate the test that reads it on it. mabelguide-n64's tests read about 40 such variables while its
  README named 8 (2026-12-12).

Each manifest game has:

- `id`, `title`, and optional `aliases` (short names a player may type);
The build fills in the code files' hashes. Never edit those by hand.

**Against an unreleased SDK** (you're changing the SDK too): `yarn pack` in the SDK, then depend
on the tarball (`"@mabelguide/sdk": "file:../mabel-sdk.tgz"`). With Yarn's PnP, `link:` skips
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
- Use `format: 'duration'` for times kept in milliseconds (shown as 1'23"456), `format: 'playtime'` for time played (8m 31s, then 2h 24m 58s; sdk 0.48.0), give an item
  `count` (a counter id) when the player holds several, and set `hideMissing` on a `counters`
  layout whose counters exist only in some modes (Dr. Mario's other bottles). Needs sdk 0.3.13.
- The Inventory panel's top row of key and token counts is the catalogue's `counterRow` (sdk
  0.3.36): `count` cells name a counter, `held` cells a condition (a boss key's flag), shown
  Yes / No (sdk 0.3.38; a dash before). Nothing shows there unless the pack declares it.
- Show each count once on the Inventory tab. The vitals bar already draws the health and magic
  counters, so a `counters` layout leaves them out; a counter goes in the counter row or a
  layout, not both; and no count card sits over a slot grid of the same things (a "Triforce 3"
  card over the eight shard slots, which count themselves). `validate` warns on the first two
  (sdk 0.5.13, ITEMS-26); the third only a look at the panel finds. Why: The Wind Waker showed its
  Triforce three times (a card, the grid, a checklist of "First shard" names behind the card)
  and its hearts and magic twice, and 22 other packs repeated a count (2026-12-15).
- Experience to the next level is `expToNext` (what's left) and `expStep` (the whole level), the same
  ids in every pack, named in the catalogue's `levelProgress` (`minSdk` 0.33.0). 0 left with `expStep`
  still sent reads as "Ready for level N+1" (a level is due); 0 left with no `expStep` reads as "top
  level", so at the real cap send `expToNext` 0 and leave `expStep` out. In a game that levels up
  by itself a moment after the EXP, send nothing in that moment: "Ready" is for a level the player
  must take.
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

**What to put in a pack** (Mario Kart 64 and Star Fox 64 in mabelguide-n64 are worked examples):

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
- **Reference and chips:** tables the game's code defines (cups, points, routes), in your own
  words; chips that ask about the current location.
- **Facts come from the code that decides them.** A game can show one number and check another:
  Star Fox 64's HUD flags a medal at 200 hits on Macbeth, but the level's end checks 150, and
  that's what the save records. Read the function that writes the save.

## 7. Verify live and document support

Use the `verify-mabel-plugin` skill. It drives the game to a known moment, reads what your
plugin reports, screenshots the game and Mabel, and checks them against `verify.json`. Until a build
passes, say so in the README ("unverified: offsets from leads") and keep it out of a release.

Every game ships a `<game>/README.md` (`plugin/<game-id>/README.md` in a multi-game plugin, or
`plugin/README.md` in a single-game plugin, as the template's example game has) whose YAML frontmatter conforms to
`@mabelguide/sdk`'s `GameSupportSchema` (pinned `builds` + verification tier; `map` status,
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
in the same bullet. After each feature, search it for the feature's words: "pictures not shown" stood in the
commit that showed them (Pikmin 2, 2026-12-31). Every top-level bullet starts with one of `**Not tracked:**` (shown, but its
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

Keep `<!-- mabel:support-table:start -->` … `<!-- mabel:support-table:end -->` in the
repo's top-level `README.md` and run:

```sh
mabel-plugin support plugin --built dist/<id> --write
```

After changing Ref sections or Items, build, then run `yarn support --write` and update the pack
README's `panels` line, or the full check refuses the commit. Run it after prettier, not before: prettier breaks the support table
(2026-12-23).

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

**How players get it.** In Mabel's settings (the cog), "Add plugin" takes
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

Mabel also builds a few plugins in as presets, from `plugins.lock.json` (the release URL and the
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
game could repeat, add it here (in `@mabelguide/sdk`'s `template/claude/skills`, then copy it into
the plugin repos) in the same change as the fix. The next game should not have to find it again.

- **Two things the plugin's full check refuses late.** A new file with a `/*! Derived from` header
  must be named in `THIRD_PARTY_NOTICES.md`, and a README's Limitations run in the order Not
  tracked, Not shown, Can be wrong, Not supported. Run `yarn support` and the notices test before
  the full check (mabelguide-n64#3, 2026-12-23).
- **Raise the sdk past several minors in one change, then read the build's warnings too:** a raise brings checks the pack never met, and `validate` prints
  design rule 12's (`progressCountProblems`) while the check still exits 0. Fix them in the same raise, hold each with a pack test asserting the list
  empty, and copy the new template's `.claude/` files in (The Wind Waker, 0.7 to 0.12).
- **Run `yarn validate` on a build before copying it anywhere.** `build` passed a Wind Waker
  registry `manifest.json` with no `items` (it is required, even `{}`); `validate` refuses it, but
  it was skipped for an evidence build, and the PC's daemon refused the plugin (2026-12-14).
- **`check-and-commit` takes only `-m`:** a long message is `-m "$(cat file)"`. In a cherry-pick, solve the conflicts and run
  `git cherry-pick --quit` first (it keeps the files). Read `git log` after it: a wrapper ending in `tail` said 0 with nothing committed.
- **A README's frontmatter feeds the support table.** `check` runs `mabel-plugin support plugin --built dist/<id>`, or the two drift for a release; after a
  change of build status, missions, items or map, run it with `--write` (without the folder it only prints its usage) and commit the root README too.
- **Code that follows a decomp's routines step by step is derived from it**, even with no lines
  copied: give each such file the `/*! Derived from … */` header so the notice ships in the
  bundle. A notices test that checks wording must slice out that decomp's own section, or
  another section's "Derived from it:" hides the mutation (Conker review, 2026-12-05).
- **A decomp's copy of a standard library is not the decomp's to license.** DK64's decomp
  (CC0) reconstructs gzip 1.2.4 (GPL) for its boot loader; a header reader written from it
  carried gzip's flag names and step order into our code. Read standard formats from their
  RFC, reuse the repo's licensed inflater, and when an agent has already read the GPL copy, have
  a fresh agent rewrite it from a prose spec. A census of the ROM keeps that spec small: every
  DK64 stream has FLG 0 or FNAME, so accept those and throw on the rest (DK64 review,
  2026-12-05).
- **No type assertions.** `mabel-plugin build` (sdk >= 0.3.34) refuses `x as T` and `<T>x`
  in your bundled code, naming file:line; `as const` is the one allowed (tests, `.d.ts` and
  `node_modules` aren't read). An assertion trusts a shape nothing checked (one reached DK64,
  2026-12-06). Narrow instead (`typeof`, `in`, a type guard), give the value its type where it's
  made, or parse untrusted data with zod once at the boundary.
- **CI must run the real check.** On a runner without the `packageManager` pin, `yarn` is Yarn 1
  and plain `yarn check` is its built-in lockfile check: CI stayed green while running no tests.
  Pin `packageManager` and run `yarn run check`.

- **Read the decomp's licence before you port any of its code.** The plugin has the licence in its
  `LICENSE` (a new scaffold starts as MIT). An MIT or CC0 decomp may be ported, with its notice in `THIRD_PARTY_NOTICES.md` and a `/*! … */` header on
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
- **Prove it on real data before writing to a player's files.** Back up what's there before the
  first run on a real machine.
- **Check the licence per file, not per repo.** A CC0 decomp can bundle someone's "All Rights
  Reserved" code (SSSV's `rnc.c`). Those files go through the clean room like GPL code
  (2026-12-05).
- **A worktree needs its own `yarn install`.** Copying `.pnp.cjs` across breaks its relative paths
  to the cache (2026-12-05).
- **After an sdk publish, npm lags several minutes.** `yarn up` says "No candidates found" until
  `yarn cache clean --mirror`, even once npm serves it. Write the range as `^X.Y.Z`: `yarn up
  pkg@X.Y.Z` pins exactly (2026-12-05).
- **A numbering routine from an unlicensed decomp is code: commit its output as a table.** Sonic
  Adventure's `emblem_mission_number` (a mask per character, a count of the bits below the stage,
  a block per grade) was first rewritten in TypeScript branch for branch; review-data-licensing
  called it a port. The emblem numbers it gives are facts: commit them as a table (character,
  stage → number), with a test that they cover the range once, and write the layout in prose
  ("B a block of 32 past A"), not the routine (mabelguide-dreamcast 0.2.7, 2026-12-20).
- **A `pgrep -f` wait loop matches itself.** `until ! pgrep -f mutate.py; do sleep 3; done` has
  "mutate.py" in its own command line, so it never ends, and a watchdog gated on the same pgrep
  ("kill any vitest older than 60 s while mutate.py runs") went on killing every agent's
  `yarn check` for 17 hours. Wait on the PID you started (`wait $pid`, or `kill -0 $pid` in the
  loop), and stop a watchdog when its job ends (mabelguide-n64, 2026-12-06).
- **Never add an `rm` for a path you didn't make,** even one you think isn't there: a PS1 agent's
  command carried one for a folder in the home folder, and only a permission check stopped it
  (2026-12-24).
- **Menu labels are game text.** Recipes, READMEs and comments describe a menu item by its place
  ("the title menu's first item", "the save-data menu"), not by quoting it.
- **Hand back what the work taught,** beside what it made: each thing that went wrong, and the test or
  line that stops the next game's agent meeting it.
