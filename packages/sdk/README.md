# @mabelguide/sdk

Build plugins for **Mabel**, a second-screen companion for PC games: a daemon on the gaming
PC reads the game and streams it to a web app on phones and tablets (map, inventory, missions,
AI hints).

A plugin teaches Mabel one family of games. It only **decodes**: the core attaches to the game,
runs the plugin in a QuickJS sandbox, validates everything it returns, and owns the UI.

## What's in the package

| Import | For |
|---|---|
| `@mabelguide/sdk` | Game state, catalogue (items, missions, collectibles, pins), conditions, map and asset schemas, `Bytes`, `yaz0Decode` |
| `@mabelguide/sdk/plugin` | The plugin contract (`GamePlugin`, `GameMemory`, `AssetExtractor`, `PluginModule`), `seqlockSample`, and the sandbox adapters |
| `@mabelguide/sdk/host` | (Node) the core's own sandbox and checks, for testing a built plugin the way the core runs it |
| `mabel-plugin init` | Scaffolds a new plugin repository: an example plugin, a test in the core's sandbox, CI |
| `mabel-plugin build` | Builds a plugin folder into what the core loads |
| `mabel-plugin validate` | Checks a built plugin exactly as the core does: manifest, contract, hashes, and its code loaded in the sandbox |
| `mabel-plugin verify` | Runs the game to a known moment (an emulator save state) and checks what a local Mabel daemon reports, plus the emulator's own memory reads, against a `verify.json` |
| `mabel-plugin addresses` | A game's address table from its decompilation: globals from its symbol maps (less a revision delta when it builds another revision), struct offsets, sizes and constants from a clang probe of its headers |

New plugin repos also get two agent skills in `.claude/skills/`: `build-mabel-plugin` (from
choosing a state source to release) and `verify-mabel-plugin`.

## Start a plugin

```bash
yarn dlx -p @mabelguide/sdk mabel-plugin init mabelguide-mygame --id mygame --name "My Game"
cd mabelguide-mygame && yarn install && yarn run check
```

`init` makes the folder a git repository (or uses the `.git` already there), stages the files
and turns on the pre-commit hook: the scaffold's own tests scan what git tracks.

## A plugin folder

```text
manifest.json   id, name, version, sdkApi, games (where their files usually are, and any downloads), credits
live.ts         default export: { id, packs, sources }: game data and memory readers
assets.ts       optional, default export: { id, extractors }: maps and meshes from the player's files
wasm/*.wasm     optional: WebAssembly modules for hot loops, built by the repo's own toolchain
```

```bash
mabel-plugin build ./my-plugin --out ./dist/my-plugin --tested-with 2.3.0
mabel-plugin validate ./dist/my-plugin
```

For a release, `--release <dir>` also writes `<id>-<version>.zip`, its `.sha256`, and the published
`manifest.json` naming the zip and its sha256 (`bundle`). Upload all three: players add the plugin in
Mabel's settings by the manifest's URL (for GitHub,
`https://github.com/<owner>/<repo>/releases/latest/download/manifest.json`), and Mabel checks it
for updates. An update asking for new permissions (another game's memory, another folder, another
download) waits for the player's consent; any other installs itself. All of a plugin's code runs in
the sandbox: there is no `extract` module any more, and the build refuses an `extract.ts`.

For closed-source games, `memory.scan({ pattern: '48 8B 05 ?? ?? ?? ??', offset: 3, kind: 'rip32' })`
finds an address by a byte pattern in the game's own code (once per session, exactly one match),
so the plugin survives patches. It is optional: check `memory.scan` exists (cores before 0.3.6,
and emulators, don't have it).

Catalogue counters can declare a `role` (`health`, `magic`, `armor`, `keys`) and `format:
'percent'` so the core's AI and chips find them; declare your `variants` (`{ id, label,
shuffled? }`) for every `variant` your decoder emits.

`live.js` and `assets.js` run in the core's sandbox, built for a neutral platform: no Node APIs,
no file system, no network. Read the game through `GameMemory`, the player's files through
`InputFile`, and bytes with `Bytes`. Return data (states, drawings, pixels, meshes, notes); the core
validates it and writes every file.

The sandbox refuses a call of more than 65535 arguments, where Node (and so vitest) takes far more:
`Math.min(...xs)`, `out.push(...items)` or `String.fromCharCode(...bytes)` over a map's worth of
data passes the tests and fails in the core. So `mabel-plugin build` refuses a spread argument,
and `x.apply(t, list)` (also `x['apply']`, `apply.call`), `Reflect.apply(fn, t, list)` and
`Reflect.construct(C, list)` with a list that isn't an array literal, in the plugin's own code,
naming the file and line; a file it can't parse fails the build too. Fold and append by loop with
`extent(values, what)` (`{ min, max }`; throws on no values or a non-finite one) and
`append(into, items)` from `@mabelguide/sdk`. A spread whose length the code fixes (four header
bytes, a triangle's corners) stays with `/* spread-ok: <why> */` on the line directly above its
statement (a function, class, `export default` or class property counts as one). The marker covers
the calls that start on that statement's first line, including those of a statement nested there
(`for (…) f(...p)`), and nothing on later lines: not a loop body, not a multi-line arrow's body. A
marker needs a reason and must mark something. Dependencies under `node_modules` aren't checked
(they can't be marked).

The build also refuses a type assertion (`x as T`, `<T>x`) in that same code, naming the file and
line, as the core's ESLint does: `as const` is the one allowed. Narrow the value, or parse it with
zod. Tests and `.d.ts` files aren't read.

A file the asset code needs from the web (a port's source at a pinned commit) is a download in the
game's manifest entry: `downloads: [{ id, url, sha256 }]`, an exact https URL. The core fetches it
when a build for that game starts, checks the hash, and hands it to `listAssets` / `buildAsset` as
the input `downloads/<id>`; the player sees it among the plugin's permissions.

## Versions

A new change adds its bullet as `packages/sdk/changes/<ticket>.md` (`- **NEXT** (MAP-191, #517): …`), not here; the lead moves those files' bullets under the new version at publish (`docs/specs/sdk-changes.md`).

`0.5.x` to `0.68.x` speak plugin contract (`sdkApi`) 5: new versions add tools and optional fields, never change or remove what the contract has. The core refuses a plugin built for another contract.

- **0.68.0** (MAP-651, #1521): a part the plugin lists without `locations` counts as building the place
  whose id is its own, so that place is built first while the player is in it. A part that names any
  keeps exactly those, and an id that is no place's keeps its listed order. Nothing to change in a
  plugin; `buildsPlace` (`@mabelguide/sdk/assets-core`) is the one rule
- **0.68.0** (REPORTS-61, #1596): what a screen is told of a game whose reading stopped (`ReadingStopped`) may carry `retryInMs`: the
  milliseconds until Mabel tries again, or null when it won't until the game is started again. The core sets it; a plugin has nothing to change
- **0.68.0** (REPORTS-63 to 66, #1627): a poll has 1 s of the thread's own work (`SANDBOX_LIMITS.pollMs`), and the start and the end of a session and a pack's views 250 ms of it, no longer of the clock, so a game that keeps the PC busy stops no good
  plugin. 3 and 2 seconds by the clock end one that hangs (`pollWallMs`, `callWallMs`). A poll past its second is never let pass, though it ended by itself, and one over 250 ms is in the log. Mabel's readers rest after each poll for as long as it worked. A late poll whose plugin may restart at once isn't told to the page. `GuestLimits` needs `callWallMs`, `PluginSandbox` takes a `worked` clock
  beside `now`, and `onProblem` is given a fourth argument: whether the reading goes on by itself. A plugin has nothing to change
- **0.68.0** (REPORTS-55): a plugin that reads well for two minutes in a row waits 30 seconds again after its next stall, not up to 15 minutes. Nothing to change in a plugin
- **0.68.0** (UPDATES-43, #1539): types for the app's own Settings → Updates, so a plugin has nothing to change: Mabel's own part may carry `checkFailed`, the last check's fault, while its `status` still says that a version didn't install or was put back
- **0.68.0** (PLUGINS-112): types for the app's own Settings → Plugins, so a plugin has nothing to change: a waiting update carries `shown`, the hash of what its card was drawn from, and Update sends it back in place of `sha256`
- **0.68.0** (REMOTE-46): the template's `tools/remote-check.mjs`, its `.d.mts` and `plugin/remote-check.test.ts`: a connection lost while the PC's record of a check is read is asked again, four times in all. A plugin repo made before this takes the three files by hand
- **0.67.0** (QUEST-103 to 106, #1487): an entry of the actor notes may carry `namedWhen`, beside or in place of `seenWhen`: while it holds, the
  enemy's name, picture, places and drops may show, with no tick, no ring and no part in the "met/listed" count. Use it where the story opens an
  entry and the game keeps no record of a meeting; `seenWhen` keeps meaning met. `actorNamed(facts, state, ctx?)` says whether either opens it, and
  `liveLabelsHeld` asks it; on the title screen it now holds back every such name, as QUEST-10 says. The notes' schema is strict, so a plugin using the field sets its `minSdk` to 0.67.0: an older core refuses the whole file.
- **0.67.0** (QUEST-108, #1499): an entry of the actor notes may carry `absentUntilNamed: true`: until `seenWhen` or `namedWhen` lets it be named, Ref's
  list has no "?" tile for it and counts it nowhere, and a chip only such entries have is not offered; at the Everything level it shows. Use it where the "?" itself tells too much, as for a boss.
  The notes' schema is strict, so a plugin using the field sets its `minSdk` to 0.67.0: an older core refuses the whole file.
  An entry with neither condition is refused, as nothing would ever name it. In a list with `namesSafe` the field does nothing. `ActorFactsSchema` checks this across the entry's fields, so it is no longer a plain object schema: `.shape`, `.extend` and `.pick` are gone from it.
- **0.66.0** (MAP-638, #1449; not said in its own notes): the count behind "Tap a way out" takes in a way out that only names a floor (`opensFloor`), so a game's share, and with it its score, may rise. Write the README's block again with `mabel-plugin support --write`.
- **0.67.0** (PLUGINLOAD-36): live code runs no WebAssembly module, since it runs on the app's own thread, where one can't always be stopped; asset code does as before. `mabel-plugin validate` refuses live code that names one, and `PluginSandbox` and `PluginLimits` take no modules or cap for them
- **0.67.0** (PLUGINLOAD-32): a poll, the start of a session and the views of a pack are ended from outside too, half a second past their 250 ms. A sandbox isn't restarted in a stopped engine: open the plugin again in another. A plugin by game does so by itself, and a game whose code ran on twice stays off until it ends
- **0.67.0** (PLUGINLOAD-34, REPORTS-57): each of a load's two steps, running the file and `describe`, has 8 seconds of work, in place of 3, so a slow PC no longer refuses a good plugin with every
  game in it. What a plugin may cost is unchanged: `mabel-plugin validate` refuses one past 250 steps or 4 million letters. Code that never ends is stopped after the 8 seconds, or after about 15 by the clock when it is stuck in one step of the engine, such as a regular expression
- **0.67.0** (TEMPLATE-37, #1513): the template's `ci.yml` and `release.yml` run on Node 24. The core opens plugins with Node 22.19 or later, and 22 could be older. A plugin repo made before this changes `node-version` to `'24'` in both by hand.
- **0.67.0** (LINUXINSTALL-74, UPDATES-40 to 47, #1316): types for the app's own Settings → Updates, so a plugin has nothing to change: `LinuxUpdatesPartSchema` (how an update on Linux went, and what was asked for), `installedNotes` (what is new in the version that runs), `PLUGIN_CHECK_FAILURE_WORDS`, and `fromIndex` on a listed plugin that came from the app's own list and so has no update switch of its own.
- **0.66.0** (SUPPORT-12): a game's stars are always rounded down, half a star for every whole 10% of its score: 80% is 4
  stars, 78% is 3.5, and 5 is 100% with a playthrough. Write the README's block again with `mabel-plugin support --write`; a game may lose half a star by it. `STAR_CUTOFFS_PERCENT` and `MIN_STARS_ABOVE_ZERO` are gone: `PERCENT_PER_HALF_STAR` is the one number.
- **0.66.0** (TEMPLATE-34, TEMPLATE-35, #1249): `mabel-plugin validate`, and so a plugin's `yarn run check`, refuses a build that is too heavy to load: the app
  stops a plugin that takes 3 s, with every game in it, or the one game whose own file does. Running out of memory is refused the same way, and a game's own file that can't be run is named. It counts the sandbox's own steps (250 at most) and the letters of the description (4 million at most), never the time, so a busy machine
  changes nothing, and prints both for every build. A refusal names the game that most likely costs the most, and the condition it writes out most often: write one that many rows use once, in the
  catalogue's `conditions`, and name it with `{ ref: '<name>' }`. Every plugin released so far passes, and a plugin repo copies nothing.
- **0.66.0** (SPOILERS-87, #1432): `namesMatcher(names, shown?)` takes a second list, the names that may be shown, and a held-back name standing inside a longer one of them ("Fry pan" in a "Thick fry pan" told of) no longer holds a text back; the longest name at a spot decides. A held-back long name still hides its text, a short one standing alone elsewhere in the text still does, and a name in both lists is held back. `shownNames(input)` gives that list from the same input as `unseenNames` (`UnseenInput` takes `visitedAreas`, the areas the player has been to). Called with one list, the matcher is as before.
- **0.66.0** (RELPAGE-20 to RELPAGE-25, #1433): `tools/gated-tests.mjs` keeps its record game by game. One game's failing test no longer costs the others their record, and a game with
  a failure is refused until a run of all its tests passes on that tree, with none skipped. A run with an error outside every test records nothing and fails. With a file changed while it ran, a run records nothing and says so; only `--only-gated` fails for that, so you can work on other files during a plain check. `node tools/gated-tests.mjs run --only-gated --games <id>,<id>` runs only the games a release changes and adds them to the record of the same tree.
  A plain `yarn run check` with no disc set leaves a good record as it was. A "Not run" line may be written after the run: the record's tree leaves out `release-notes/`, so a disc or
  cartridge test that names that folder is refused. Settings read with `findLocalEnv('X')` are named when a test skips for want of them, and each game gets a line at the end. An older repo
  that has the 0.65.0 tool copies `tools/gated-tests.mjs`, `tools/gated-tests.d.mts` and `plugin/gated-tests.test.ts` from the template and nothing else; copying them changes the tree, so
  its next release needs a run of its own. A release already out keeps its record: nothing reads it again.
- **0.66.0** (PLUGINS-105, #1434): `mabel-plugin qr <pluginDir> [--out <file.svg>] [--check]` draws the QR code of the plugin's repository address into `docs/qr.svg`. The code holds exactly `https://github.com/<owner>/<repo>`, read from the `repository` field of the plugin's `package.json`; any other form is refused with one fixed sentence. `init` writes the file, the template's README shows it, `yarn run check` fails when it isn't the code the address gives, and the release workflow ends each release's page with it. A plugin repo made before this copies the template's `package.json` `repository` field and `qr` script, the README section, the `check:run` step and the release workflow's "Add the QR code" step, then runs `yarn qr`.
- **0.66.0** (SUPPORT-55, #1435): `mabel-plugin open-list` also shows what a `yes` still lacks: a `yes` starts at 80%, and the rest was never
  shown. After the open features come "Yes, with something missing", each with its count and the missing ones by name, and "Yes, with
  no count or no total", a line for each that nobody knows all of, with what would settle it. The first line counts all three. Run it again on a game you thought finished, with
  `--maps`: pictures are counted only from built maps. No mark, star or exit code changes, and `support.json` needs nothing new.
  For code that calls the sdk: `openListLines` takes `openList(record, found, { hasMaps })` in place of `openFeatures(record, found)`.
- **0.66.0** (MAP-644): a plugin whose registry data has a shared floor (`sharedLayers`) naming anything but a file of the
  game's own `maps/` folder is refused when it loads, as a place's floor already was.
- **0.66.0** (PLUGINLOAD-35): a plugin has 80 MB while its game is read, in place of 64, for now; `mabel-plugin validate` refuses one that takes more than 85% of it to open, and says how much it needs and that a file for each game is the way out
- **0.66.0** (PLUGINLOAD-27 to 31): what a plugin describes has a limit: 8 million characters, 500,000 values, 100 levels, 50 program names and 500 builds for a source, and a 2 MB manifest. While a plugin loads, its asset code has 64 MB and none of its WebAssembly modules is called: call them in the build. A refusal names the first thing wrong
- **0.66.0** (PLUGINLOAD-35): `mabel-plugin validate` always ends: live code that never does is refused with its time as the reason, also code that the engine can't interrupt, such as a regular expression that tries every way to match a text
- **0.66.0** (PLUGINLOAD-25): code that fills its memory is stopped at twice its limit, whatever it fills it with, and reads as `over-memory`; before, large strings and arrays
  went far past it and held the load longer than its time. Every plugin released so far fits, so a plugin has nothing to change.
- **0.66.0** (PLUGINLOAD-26): the time limit of a load holds whatever the code does, and asset code is asked its games within its load's 10 seconds. An engine stopped this way takes no other plugin: `engineStopped` says so, and the next plugin needs another from `loadQuickJs`
- **0.66.0** (PLUGINLOAD-34): a load's 3 seconds (10 for asset code) are counted in the thread's own work, not in the time that passes, with 15 seconds of that behind them: a busy PC no longer refuses a good plugin
- **0.65.0** (MAP-637 to MAP-643, #1409, #1421): a way out may carry `opensFloor`, the id of the floor it leads to: a floor of the place in its `opensPlace`, or with none of its own place. When the map is read, a floor that place does not have fails by name (`placeLinkProblems`: the pin, the floor and the place). A tap on such a way out shows that floor (or opens that place on it) with no card, as a tap on a way out to a place does, and the ways out there that name the floor just left light for a moment; it makes no route and no floor tag. `map.stairLinks` counts it. Optional: a plugin that uses it sets `minSdk` to 0.65.0, since an older core drops the field and the tap opens the card, or the place on a floor of its own choosing. Where the walk data links the same way, the link and the way out both name their `cell`: one that names the same floor and the same `cell` as a drawn way out has no floor tag of its own, and a second way from that cell to that floor needs a pin too.
- **0.65.0** (TEMPLATE-33, #1411): `liveLabelsHeld(catalogue, samples, { level?, actors? })`, exported by `@mabelguide/sdk/testing`: holds each live enemy's and person's label in a sample state against the names the pack's own pages keep back in that state (Ref entries, walkthrough steps and, when given the actor notes, enemies held by `seenWhen`), and names each label that gives one away (a boss the Map names from the first step into his room while Ref still hides him). An enemy whose Ref entry opens in the same state is not flagged; it also says when it found no live mark and when no state has a boss waiting. A plugin feeds it the states its decoder tests already make; the template does not run it by itself. An actor with a name and no `seenWhen` counts as held back in every state, unless the pack's `actorNotes.reference.namesSafe` is true. A test asserts that `problems` is empty and reads `said`.
- **0.65.0** (GAMECODE-30, GAMECODE-31, GAMECODE-32, GAMECODE-33, GAMECODE-34, GAMECODE-35, GAMECODE-36, #339): `mabel-plugin build` writes a file for each game of a plugin that has a `live/` folder (a `<gameId>.ts` for each game its manifest lists, each a default export like `live.ts`, and no `live.ts`). Each game's `live-<gameId>.js` bundles only what that game imports (code two games share is in both files) and the small guest, and the built manifest has no `code` and gives each game a `live` with its file, its sha256 and the sources and pin categories the file describes when run in a sandbox (`describeBuiltGames` in `@mabelguide/sdk/host`). A plugin with no `live/` folder builds exactly as before. The built manifest needs `minSdk` 0.63.0 or later in the plugin's own `manifest.json`: the build refuses it otherwise. `live/` is a reserved name from now on: a plugin with both `live.ts` and a `live/` folder is refused, and so is any other `.ts` in `live/`. Not for a release yet: `validate` and `support` don't look at the packs of a plugin by game, and the template's tests need a `live.ts`.
- **0.65.0** (RELPAGE-17 to RELPAGE-19, #1390): the template has `tools/gated-tests.mjs`: `node tools/gated-tests.mjs run --only-gated` runs the tests that need a disc or a save and records which were skipped, and a release whose skipped ones are not named in its notes (`Not run: <game id>: <why>`) is refused. A release also needs that record, made on its exact tree; `Not run:` excuses only skips. An older repo takes the release tools with it (`release-page`, `release-notes`), the two `.gated-tests*` lines of `.gitignore`, and `check:run` from the template's `package.json`.
- **0.65.0**, known limit (#1428): a plugin whose live code imports a helper that shares a file with a schema (`evaluate` among them) still bundles zod, so 0.64.0's small guest reaches few real plugins yet.
- **0.64.0** (TEMPLATE-31, TEMPLATE-32, #339): the sandbox guest (`exposeToHost`) no longer holds zod: it reads the core's three answers with small readers of its own, and
  what it does with a pack (`packToData`, `packViewsFor`, the mission labels and the view context) is in modules that import no schema. A plugin that only calls
  `exposeToHost` bundles to 16,654 bytes, not 253,186 (128,840 of them were zod), and a game's sandbox needs about 32 KB of memory to load and describe, not
  about 1,400 KB (measured on a one-game plugin, in 8 KB steps). Nothing to change in a plugin. **What an author gains by not using zod in `live.ts`:**
  a plugin that imports `zod` itself still works, and still pays for it once (about 129 KB of its `live.js`, built again in every game's sandbox);
  one that checks its own data by hand keeps the whole saving. The build still refuses an sdk `...Schema` imported as a value.
- **0.64.0** (ITEMS-103, ITEMS-104, #1403): `mabel-plugin validate` warns of a list of things to find that nobody can open (no counter that Inventory draws opens it, nor a row of a list that can be opened), and prints for each game how many lists it looked at and how many can be opened (`unreachableListProblems`, `listReachLine`; a refusal once `UNREACHABLE_LISTS_REFUSED` is switched on). The `missions.collectibles` count now counts only lists that can be opened, so a game whose every list is out of reach counts none. A record that says `panels.missions.collectibles: true` for a game whose every list is out of reach is now refused by `mabel-plugin support` (its message says how many lists can be opened): set it to `false`, or give a list its counter in Inventory. A list that is for the Map only has no way to say so yet, so it is warned of, not refused.
- **0.64.0** (DISC-23, #1354): in the disc status (`DiscStatusSchema`), `reads` is on each of `otherForms`, the file types of the games that look in its folder, and no longer
  on the status itself. Nothing to change in a plugin.
- **0.63.0** (FILES-45, FILES-46, FILES-47, #1182): a manifest with `minSdk` 0.62.0 or later may not ask for every file of a folder: a `files` pattern whose whole
  file name is `*` (`*`, `Bin64/*`, and the any-folder form) is refused naming the pattern, and so is a location with neither `files` nor `extensions`. Patterns that
  name a start or an end (`level*`, `*.pak`) are allowed. A plugin made for an older sdk keeps loading, and its page still puts "every file" first.
- **0.63.0** (TEMPLATE-27, TEMPLATE-28, #1280): the plugin template carries two more checks: `plugin/caveats.test.ts` (a listed game's README has
  `## Caveats` with entries before `## Limitations`, or the line "Every value read was seen on screen.", never both, and the markers "(untested)",
  "(not seen)" and "(no run)", or a bullet starting "not seen" or "no run", stand nowhere else) and `plugin/marks-held.test.ts` with `plugin/marks-held.ts`
  and `plugin/held-marks.ts` (every step, mission, chest list and Ref or item-guide entry that ticks is named, by kind and id such as `mission:<id>`, by what
  the game's own disc or cartridge test holds). A new repo's README ships `## Caveats` with its one value "(untested)": the "seen" line is for a person to write after looking. Older games stand on a list in the repo's own `plugin/held-marks.ts` (`GAMES_WITHOUT_CAVEATS`, `MARKS_NOT_HELD_YET`), empty in a new repo, so a sync never touches them.
- **0.63.0** (SUPPORT-38 to SUPPORT-41, #1284): `countedMarks` counts the marks a pack alone can settle (`markForShare`: 80% is `yes`, 10% is `partial`), and `compareWithCount` holds a record to them.
  A record that marks `yes` where the pack shows only `partial` fails, naming the id, for the six ids the check already compared (`items.carried`, `missions.main`, `missions.side`, `missions.collectibles`, `missions.timeline`, `chat.suggestions`): fewer than three suggested questions, or a walkthrough with no main missions, is `partial`.
  Eighteen more ids are counted, and a mismatch there is a note on the check's result (`notes` of `checkPluginSupport`, which `mabel-plugin support` doesn't print yet), not a problem. `APP_GIVES_IDS` lists what the app marks `yes` in every game (`map.follow` and `map.notes`; a game's file says whether its map turns).
- **0.63.0** (SUPPORT-11, SUPPORT-24, SUPPORT-30 to SUPPORT-37, #1284): a feature is worth its group's weight over all
  the group's features, and one a game lacks (`na`) leaves the total with nothing scaled up, so a record
  with `na` can score a little differently. **After moving to this sdk run `mabel-plugin support plugin --write` once**: the
  percentages in a plugin's READMEs are made again, and the check refuses the old ones. A feature's entry may carry a `proof` (a test by file and
  name, or a look by day, place, device, who and plugin version), optional so older records load;
  `markWithProof` and `applyProofs` read it, and the score does not use them yet.
- **0.63.0** (CHAT-32, CHAT-33, CHAT-34, CHAT-35, CHAT-36, CHAT-37, #1310): a written hint may carry `requires.when`, a condition
  (the same the rest of a pack uses) that only `met` shows, and an empty `locationIds` then means anywhere. An empty `locationIds`
  with no `when` is refused when `hints.json` is read, saying it would never show (it used to show nothing without a word).
  `mabel-plugin validate` names a `when` that reads an item, counter, mission, flag set or variant the pack lacks.
  **A plugin whose hints use `when` sets `minSdk` to 0.63.0** (`HINT_WHEN_SDK`): an older core drops the field, and a hint with places listed
  would show at the wrong moment; validate says so. New exports: `HINT_WHEN_SDK`, `conditionReferenceProblems`.
- **0.63.0** (SUPPORT-49 to SUPPORT-52, #1346): an entry of `support.json` can carry its `count`: `have`, `of`, `from` (where the game's own total comes from) and `missing` (by name).
  A `yes` or `partial` on a share needs its count on the full list and for the 31 new ids; with no known total it is `partial` at most. Older records read as before.
  `mabel-plugin open-list plugin --built dist/<id> --maps <built maps>` prints what each game doesn't have yet, counted and by name: start there to flesh out a game.
  `countFullList`, `findPinPicture` and `bossNotesKeys` are the count and the app's own picture matching.
  `mabel-plugin support plugin --built dist/<id> --maps <built maps>` refuses a mark higher than the maps show; without `--maps` it names the marks it didn't check.
  `open-list` exits 1 when a mark is higher than the code finds.
  Both refuse a `--maps` folder that isn't there. With `"featureList": 2`, `support` refuses a mark the pack alone shows is too high, where an older record gets a note (`notes`, not printed by the command yet).
- **0.63.0** (SUPPORT-44 to SUPPORT-47, #1346): the full list of what a game can have, `FULL_FEATURE_LIST`: 97 features, the 66 of `FEATURE_LIST` and 31 more
  (the game's logo, an overworld map, pictures of the bosses and the characters, and so on), each with a plain sentence, how it is counted and when "not in this game" is fair.
  A `support.json` may answer any of the 31 beside the 66, and nothing asks for them; `"featureList": 2` says it answers all 97, and one left out is then refused.
  The stars still read the 66: `fullListPercent(file)` gives the score on the full list, to compare.
  On those, "not in this game" gives a reason from a fixed list (`NOT_IN_GAME`), word for word, and the check refuses one where the code finds the thing.
  A game whose fights start by chance says so for the Map's enemy features (`fightsByChance`), with a proof.
- **0.63.0** (MISSIONS-77, #1373): a timeline entry (`ui.timelines`) may leave out `status`: it is drawn plain (no pill, not dimmed) and
  "hide completed" never hides it, for a list of values only, such as a game's best results. **A plugin whose entries leave out `status`
  sets `minSdk` to 0.63.0**: an older core refuses the whole view. An entry with a status is drawn as before.
- **0.63.0** (TEMPLATE-29, TEMPLATE-30, #339): `@mabelguide/sdk` is marked `"sideEffects": false`, so a plugin's `live.js` no longer bundles (and builds in the sandbox) every sdk module it never uses: the template's shrinks from 387,665 to 256,139 bytes. The plugin build now fails, naming file, line and import, when live code imports an sdk `...Schema` as a value (types, `assets.ts` and `zod` are fine). A plugin that does so removes the import; the core already validates every answer.
- **0.63.0** (SUPPORT-54): `mabel-plugin support <games> --built <dist> --maps <folder>` follows the links of the maps built there. It refuses a link that
  leads to no pin of its own floor, which opens nothing in the app (a way out names its place in `opensPlace`), and says by name each way out to a
  place with no built map. Nothing changes for a player's maps. The skill says how to compare each way in with the floor it opens.
- **0.63.0** (DISC-23, DISC-24, #1314): a game may list `region` and `otherRegions` (serials of the discs of other regions, from a fixed list of regions), with `minSdk` 0.62.0; the disc status says a disc in a form Mabel cannot read, or of a listed other region, is named for what it is, with the file types the games' own inputs declare (`reads`) and a count of files not named (`notNamed`).
- **0.63.0** (GAMECODE-01, GAMECODE-03, GAMECODE-04, GAMECODE-10, GAMECODE-11, #1249): a plugin may give each game a file of its own: the manifest has no `code`,
  and every game has a `live` (`file`, `sha256`, the facts of its sources and the pin categories of its pack). `mabel-plugin build` doesn't write such a plugin yet: it
  still makes one `live.js`, and a later version will write both. **A plugin that
  uses it sets `minSdk` to 0.63.0**: an older Mabel says "needs a newer Mabel" and keeps the version it has. `openGame` reads a game's file once, runs the bytes it
  hashed, and refuses a file that describes another plugin, another game, or other facts than its manifest holds. Mabel loads such a plugin without running any of its code, opens a game when it is found running or its pack is asked for, keeps at most two of a plugin's games open (16 MB each), and names a failing game by its manifest id in problem records (GAMECODE-07, 12, 13, 19, 21). The host adds `OpenGames`, `sourcesByGame` and `inspectByGame`, and `GamePlugin` an optional `open()` that only the core sets.
- **0.63.0** (GAMECODE-05, GAMECODE-06, #1249): a source's facts (`SourceFactsSchema`) are one type that needs no sandbox,
  with limits counted in characters (a reason 300, a program name 100, 50 hints, 20 unsupported entries, 100 games, 20 sources a game).
  Another plugin reads a program only when one of its sources names it in `executableHints` and has at least one `supportedBuildIds`.
- **0.63.0** (PADREF-11, PADREF-15): a sixth pad, `snes`, the Super Nintendo's, which an entry or section names as `pad: 'snes'` (buttons `L`, `R`,
  `dpad`, `select`, `start`, `X`, `A`, `B`, `Y`). **A plugin that names it sets `minSdk` to 0.63.0**: an older core refuses the pack. The GameCube, Dreamcast,
  PlayStation and Xbox pads are drawn again, each traced from a picture of the real one (`THIRD_PARTY_NOTICES.md`); every button's id is as it was.
- **0.63.0**: 0.62 was never published. What names 0.62.0 as its least sdk is in this one.
- **0.61.0** (SETTINGS-880, SETTINGS-881): Mabel reads a Super Nintendo cartridge with the SA-1 chip: the chip's own 2 KB at 0x003000 and the
  cartridge's RAM (up to 128 KB) at 0x400000, by the console's own addresses, beside work RAM. An older Mabel refuses such a cartridge, so a
  game that needs them asks for this sdk by `minSdk`. A cartridge with a Super FX chip is still refused.
- **0.61.0** (GAMECODE-02): `liveFileFor(manifest, gameId)` names the file that runs for a game, with its sha256. It answers with the plugin's one file today.
- **0.61.0**: the template's rules and skills carry the lessons of 30 and 31 December, with what proves a value on the Super Nintendo
  (`memory-offsets.md`); `yarn plugins:claude --write` brings them to an existing repo.
- **0.60.0** (TEMPLATE-24): `unreadConditions(catalogue, state, { places, sharedLayers, sentElsewhere })`, exported by `@mabelguide/sdk/testing`: what a pack's
  conditions, and its places' floors and pins, ask that the reader's state doesn't say. Such a condition is `unknown`, never "no", so a
  pin meant to go stays and a row reads "not tracked" for good. The template's live test asserts there is none.
- **0.60.0** (TEMPLATE-25): a new plugin repo's check runs `checkCatalogue`, `spoilerProblems` and `themeProblems` on every game folder with a `pack.ts`
  that `live.ts` doesn't list yet, the repo's `src/` included, and fails when it finds no pack to look at. A game that draws some names on purpose runs `spoilerProblems` in a test of its own.
- **0.60.0** (TEMPLATE-23): a new plugin repo's check fails when a build is labelled `shared_save` and the game's README names no save, in its
  Verification section, with where it was found and its full sha1. The disc's own sha1 doesn't count.
- **0.59.0** (MAP-603, MAP-604, MAP-605, #1152): a map layer may carry `closeUp`, a close picture for each of its cells (`from`, and per cell a `box` in the floor's viewBox units and 1 to 3 `images` of rising size, each with its id and own pixel size), drawn by a later core in the place of the flat drawing once the Map is zoomed in; the registry refuses a `from` not over 1 or over 6, a cell id that is not one, no image or more than 3, images not in rising size, and a box with no size or outside its floor's viewBox; `builtAssetProblems` names a picture id no asset builds as a map image, or built at another size. An older core drops the field and draws as before.
- **0.59.0** (MAP-621, MAP-622, MAP-623, MAP-624, #1169): a map layer may carry `roomShift`, a record by room number (a key of `rooms`, written as `3` or `-2`, never `03` or `-0`) of `[x, z]`, how far that room is moved, in the room's own units (as the position's `x` and `z`), before the floor's own affine is applied, for a game that reports a room's number and a spot in the room's own units (`position.roomId`, an actor's `roomId`). `worldToMapPoint` and the Map's projections move a position that names its room by its shift, then place it as any spot; on a floor with the field a room it lacks, or none named, is not placed (the arrow, trail, live enemies and people, partners), and a pin, note or route point is placed by the world as before. A caller of `worldToMapPoint` on such a floor checks `behindCamera`: for a room the floor doesn't list it returns NaN `u` and `v` with `behindCamera: true`, though no camera is involved. The player's spot moved by their room's shift is a point in the world the pins are in, so a route from the player, a distance, a bearing and a note on the player use it: `playerWorldPosition(layer, position)` gives it (the position itself on a floor without the field, none for a room the floor lacks). `mapPointToWorld` is unchanged (a tap cannot know the room). The registry refuses a key that is not a whole number, a shift that is not two finite numbers, and a room that is not one of the floor's `rooms`. New: `roomPlaceOn` (gives the moved spot or `unplaced`), `playerWorldPosition`, `roomShiftProblems`, `RoomShiftSchema`. An older core drops the field and would then draw the arrow in the wrong place, so a plugin that uses it asks for this sdk by `minSdk`; a floor without the field is drawn exactly as today.
- **0.59.0** (TEMPLATE-21, TEMPLATE-22, #1188): `@mabelguide/sdk/testing` exports `unseenRows(catalogue, story?)`, for a plugin's own
  tests: it plays the pack with every item held and every mission and Ref entry done, and gives a line for each Missions or Ref row
  that the strictest spoiler level still draws as "Not seen yet" (a row titled with the name of a thing not held stays "?" for good).
  Each row is judged with its own reveal and its own `done` holding, in every story it belongs to (a game with `variants` is played
  once for each), and a row its `when` leaves out is not read. It throws on a condition it can't make hold and on a `story` naming a
  variant the catalogue lacks. The template's next-step test asserts it is empty for every pack, so a plugin whose tests import it
  needs this sdk version in its devDependency, and no `minSdk`. Never import it from `live.ts`. The sdk also exports `missionFacts`
  and `referenceFacts`, the facts the Missions and Reference pages read a row with.
- **0.59.0** (TEMPLATE-19): `mabel-plugin build` also checks a game folder that `live.ts` and `assets.ts` don't import yet
  (one with a `pack.ts`, `source.ts`, `assets.ts` or `extractor.ts`): what the sandbox would refuse in it fails the build and
  names the game. Nothing of the folder goes into the build.
- **0.59.0** (REPORTS-57): a plugin's `describe`, called once as it loads, is held to the load's time budget (3 s) and
  no longer to a live poll's (250 ms), so a plugin with many games isn't refused on a busy PC. A poll keeps 250 ms (1 s of its own work since 0.68.0).
- **0.58.0** (CHAT-20 to CHAT-22, #1153): what there is to use in a room, for the built-in chat. A
  catalogue may name the kinds (`roomThings`: `id`, `name`, `workedBy`, `does`, `note`, the words
  `states: { used, unused }`, `moves` for one that rises and sinks, and `reference`, the Ref entry that says how it is worked), and a floor
  of a built map may place them (`things`: `id`, `kind`, `room`, `world`, `when`, `usedWhen`,
  `revealWhen`, `changes`, the ids of the things in the same room it changes, and, on a door,
  `barredBy`: what stands in its way while that is used, and `until`, what moves it). A question then
  carries those of the player's room, with whether each is used now, how far it is and which way. A
  placed thing holds no words: they are the catalogue's. Nothing of it is drawn on the Map. **A plugin
  that sets either sets `minSdk` to this version, 0.58.0** (0.57.0 is published without them): the schemas are strict, so an older core refuses
  them.
- **0.58.0** (MAP-595, MAP-596): `selectMapLayer` no longer holds a floor the map doesn't have (a floor left over from another place is replaced at once); the Map in the web app makes a held floor choice again when the hold ends. A plugin changes nothing.
- **0.58.0** (REPORTS-56): `PageProblemBodySchema` also takes `map-not-drawn` with a `reason`
  (`MapNotDrawnSchema`), and a page's `ProblemRecord` may be one. Core-internal: a plugin never sees it.
- **0.57.0** (PAIRING-137 to 139): a paired device in `PairingView` may carry `givenName`, the name
  typed for it, beside `name`, the PC's guess; `PairingRenameBodySchema`, `DEVICE_NAME_MAX` and
  `deviceLabel(device)` go with it. Core-internal: a plugin never sees it.
- **0.57.0** (FILES-34 to 42, SETTINGS-857): the plugin listing says what is read folder by folder
  (`places`: `readPlaces`, `mergedPlaces`), each marked with whether it is on the PC and why one that is there is not used, and names the PC's
  home folder once (`home`) to a paired screen; `files.notHere` is gone. Each says too whether the
  player switched it off (`blocked`, and `offInside` for one inside a `*`), and a folder found for a game has all its question lists (`found.asked`). A manifest folder holding a character that isn't drawn is refused
  (no released plugin has one); a plugin changes nothing else.
- **0.57.0** (RELPAGE-01 to RELPAGE-13): a new plugin repo's release has a page players can read, made from
  `release-notes/<version>.md`, which is written before the tag: a title, what to do first, and a few bullets
  per game that changed, with the change log folded below. `node tools/release-page.mjs check <version>` says
  what is missing, and the release stops without notes that fit what changed. An existing repo takes
  `tools/release-page.mjs`, `release-notes.mjs`, `release-private.mjs`, `release-draft.mjs`, `plugin/release-page.test.ts` and the
  template's `.github/workflows/release.yml` (with its own id for `{{id}}`) together.
- **0.57.0** (TEMPLATE-18): `@mabelguide/sdk/testing` exports `playOutOfOrder(catalogue, needed, story?)`, for a plugin's own
  tests. `needed` lists the steps the story can't go on without, each with those that must be done before it. It gives a line
  for each needed step Next would keep a player from: its chapter comes after one that ends on a step they can leave out, or
  its own chapter's last step can be done first, or one that waits for it is told in an earlier chapter. It throws when a step
  left out reads done all the same (a story told by one number): list what waits for it. Never import it from `live.ts`; a plugin whose tests import it needs this sdk
  version in its devDependency, and no `minSdk`.
- **0.56.0** (MISSIONS-67 to MISSIONS-72, #1129): a walkthrough's chapter and step may carry a `when` (a
  condition): which of a game's stories it belongs to. While it isn't met, or can't be read yet, it
  isn't there: not drawn, not counted, never Next, no mark on the Map, and a chapter left with no
  step goes too. (A Ref `when` that can't be read is still drawn.) `walkthroughNow(walkthrough,
  state, ctx)` gives the walkthrough as it is now, and `findNextStep` and `walkthroughReach` ask it
  themselves. While a step whose `when` can't be read may come first, `findNextStep` gives null, and
  `readNext` tells that (`unread`) from nothing left (`none`). `playAsNext(catalogue, story)` in
  `@mabelguide/sdk/testing` plays one story at a time, and throws when a step waits for a story it
  wasn't given. With stories told apart by a flag or a counter it can't tell that one was forgotten,
  so pass each one. A pack without `when` is unchanged. **A plugin that sets a walkthrough `when` sets `minSdk` to this
  version**: the schema is strict, so an older core refuses it.
- **0.55.0** (SETTINGS-832, #1067): a core refuses a plugin built for contract 4, which it used to load
  with its emulated games read by header only. A build that says no kind is not a manifest at any
  contract, and the reason says the contract ("built for plugin contract 4, this core speaks 5").
  `PREVIOUS_SDK_API` and `HEADER_ONLY_REFUSED_FROM` are gone, `buildPin` no longer returns
  `{ kind: 'unsaid' }`, and `PermissionContext` no longer has `readByHeader`. Every plugin pinned
  in the core is contract 5; rebuild any other for contract 5, with `kind` (and `sha1` for images)
  on every build.
  `contractProblemOfRaw(raw)` reads a raw manifest's `sdkApi` before the schema, so the player reads that sentence whatever else the manifest holds.
- **0.55.0** (MAP-590 to MAP-593): for a picture of another shape than the outline. A `cellAreas` area of a cell
  the map layer names a condition for (`exploredWhen`, `secretWhen`, `drawnWhen`) is what the picture and its
  fog are cut to; an area of any other cell marks a list's rows and nothing else, as before. A map layer's
  `opensAs: 'outline'` opens it in Outline until the player picks a mode on such a map, whatever they picked
  on others. New `layerNamesCell(layer, cell)`. A plugin that relies on either sets `minSdk` to the version
  that has them: an older core cuts the picture to the outline's shapes and opens every map in Render.
- **0.55.0** (BROWSER-10, #1091): `namesMatcher` no longer builds a regular expression with a
  lookbehind, which Safari reads only from 16.4. It matches the same texts. A plugin changes nothing.
- **0.55.0** (SPOILERS-84): `spoilerView` takes `SpoilerFacts.saveRead`, and `saveReadIn(state)` says
  whether a state is a save's (false only on the `title` phase). While none is read, a thing whose
  found state is unknown and whose pack set no reveal is a "?" at the two lower levels, never drawn
  by name; `unseenNames` keeps its name back too. A plugin changes nothing.
- **0.55.0** (SETTINGS-833, #1050): `worksWhere(builds, listed)` says where a PC game works from its
  manifest's program builds (`linux`, `proton`, `windows`), and the plugin listing's games carry it as
  an optional `where`. A plugin changes nothing.
- **0.54.0** (BRAND-09, #1042): a plugin's WebAssembly may import its reads from `mabel` too, beside the name
  released plugins use: the same functions behind both. A module that asks for any other name, or for both,
  is refused, and the refusal lists what may be imported. A plugin whose module imports from `mabel` sets
  `minSdk` to 0.54.0 or later (`MABEL_IMPORT_SDK`), and `mabel-plugin validate` fails without it. For
  hosts, `WASM_HOST_MODULE` is now `WASM_HOST_MODULES`, the list of both.
- **0.54.0** (MAP-579 to MAP-581, #1064): a map layer's `drawnWhen` (a condition per cell id, the ids
  `exploredWhen` takes) draws a cell only while its condition is met, at every spoiler level,
  Everything too: for the game's own marks on a map (a door scribbled shut, the same door open).
  A condition not read draws nothing. `cellViewFor` reads it first; `layerHidesCells` is true for a
  layer that has it at every level. New `layerHoldsCellsBack(layer, level)` is the old meaning of
  `layerHidesCells`: what spoilers hold back (`exploredWhen`, `secretWhen`, below Everything). A
  plugin using `drawnWhen` requires the sdk that carries it: an older core strips the field and
  draws both forms of a mark.
- **0.54.0** (SETTINGS-827 to SETTINGS-831, #1059): an image build may list several sha1s, `sha1s` (1 to
  20, no repeats, 40 lower-case hex each) in place of `sha1` and never beside it, for two dumps of
  one disc that differ in bytes the game never reads; any one of them is the image, and a dump not
  listed is refused as before. A manifest using it needs `minSdk` 0.54.0 (`SHA1S_SDK`): an older core's
  strict schema refuses the key. `BuildPin`'s image form is now `{ kind: 'image', sha1s }` (a build
  with `sha1` gives a list of one). The permission names up to three of
  the sha1s, cut short, then how many more; its key lists them sorted, so an update that adds or drops one asks the player again and a one-sha1 build's
  key is as it was. The template's `pin-provenance.test.ts` traces every sha1 of a `sha1s` build.
- **0.54.0** (PAIRING-111): `MakeMainAnswerSchema` and `MakeMainAnswer`, the answer of `POST /api/pairing/main` between the daemon and the web app: `{ view, before }`, `view` the PC's `PairingView` and `before` the old primary device's `{ id, name }` or `null`. Plugins never see it; it is core-internal, so no plugin's `minSdk` changes.
- **0.54.0** (SETTINGS-716): `MapsBuilt` of state `none` has two optional fields, `someBuilt` (a stopped
  build left maps on the PC, so a page offers Delete) and `cancelled` (the last run was cancelled, by the
  player's no or a delete, so the PC builds nothing by itself). Both are `true` or left out, and an older
  daemon leaves them out, so a page that reads neither behaves as before.
- **0.54.0** (PLUGINS-09): `InstalledInfo` (a plugin's `installed` in `GET /api/plugins`) no longer has
  `previous`, the version kept for a rollback: there is no rollback. A version that fails its checks
  or doesn't load is dropped and the working one kept, and `checkError` then reads "<version>
  couldn't be installed: <the reason>, <the working version> is still in use". Nothing else changes
  in the shape.
- **0.54.0** (OVERLAP-13 to 17, #815): `mabel-plugin overlap <sourcesDir> <file>... --order` lists each
  passage of ours (a paragraph, or a string of a code file) that tells a source passage's points in
  the source's order: the longest common subsequence of stemmed content words is 0.6 or more of the
  shorter passage's (5+ words), against a source passage of like length. Each line gives file:line,
  the share, and both passages cut to eight words, ranked; it is a list to read and exits 0 (a fight
  often has one natural order). It says it misses a retelling in synonyms alone, and warns on a
  source with very few whole sentences (`findOrderRetellings`, `formatOrderRetelling`,
  `sourcesWithFewSentences`).
- **0.54.0** (PADREF-99): the PlayStation, Xbox, GameCube and Dreamcast controllers' straight edges
  are lines, not flat curves, which an older iPad may not draw. Their shape is the same.
- **0.54.0** (REPORTS-53 to REPORTS-55): a plugin switched off for breaking a sandbox limit reads its
  game again by itself: the core opens it a new session, in a fresh runtime, without the game being
  relaunched. A poll that ran over its time gets that at once, then after 30 seconds, doubling to 15
  minutes for each further one within the hour; memory, stack and read limits, and a call over 2
  seconds, get 3 an hour. `createSession` may therefore be called again while the same game runs.
  `GamePlugin` and `PluginSession` have an optional `switchedOff()`, which the core's sandbox sets
  and a plugin leaves out. A poll that returns after twice its time now gives no state (it gave the
  late one before, then nothing more).
- **0.54.0** (PAIRING-120 to 124): the bodies a device posts to pair take one word of its own, whether
  it has a touch screen, so an iPad whose Safari reads as a Mac is named "iPad" in the Devices list.
  `PairingSpendBodySchema` (`POST /api/pairing/pair`) gains an optional `touch` boolean, and the new
  `PairingClaimBodySchema` (`POST /api/pairing/claim`) is `{ touch?: boolean }`; both stay strict,
  so any other key is still refused. The PC only picks between its own fixed names with it and it
  decides no level. No plugin is affected: a plugin never posts to these routes.
- **0.54.0** (PLUGINS-60): `mabel-plugin validate` refuses a plugin with a pack whose game has a map
  (it doesn't say `panels: { map: false }`) but neither `registry/games/<id>/manifest.json` nor asset
  code that builds that game's maps: the problem starts `map:` and names the missing file. A plugin
  that passed before without one now fails validate; add the manifest, or `panels: { map: false }` if
  the game has no space to map.
- **0.53.0** (#741, #879): what the daemon answers may carry more, all of it optional: whether a plugin reads
  games on Windows, the files an agreement to a found folder would add, and that none of a plugin's files
  were found on this PC. The uninstall answers are read leniently. A plugin needs none of it. The template's
  checks no longer fail a fork's pull request for its author's name, and the skills carry the lessons from
  the Zelda maps and the PlayStation walkthroughs.
- **0.52.0** (MAP-553 to MAP-557, #832): a pin of kind `exit` may carry `backTo: 'came-from'`, for the
  exit of a place shared by several doors (a shop, a fairy fountain, a grotto) that the game only
  knows from where the player came in. It names no place (no `opensPlace`, no `area`). On a place
  the player opened by tapping an exit, a tap on it opens the place just left and it lights on
  arrival; reached any other way (following the player, the Whole map, the place list) it opens its
  card. The core never reads the exit's label. An older core ignores the field and opens the card,
  so a plugin using it requires the sdk that holds it.
- **0.52.0** (LICENCE-05): `mabel-plugin build` copies the plugin repository's `LICENSE` into the
  plugin, beside `THIRD_PARTY_NOTICES.md`. Mabel itself is now under the GNU GPL, version 3 or
  later; this package and its template stay MIT, and a plugin may carry any licence
  (`PLUGIN-EXCEPTION.md` in Mabel's repository). The template's rules, review lens and skill say
  so, and that a plugin has the licence in its own `LICENSE`. The credit of the traced N64 pad now stays in a
  plugin's bundle, and the package carries `THIRD_PARTY_NOTICES.md`, which it names.
- **0.51.0** (MAP-544 to MAP-551, #829): a map layer may carry `camera`, twelve numbers (a 3x4 matrix,
  row by row), the camera its picture was painted from: `[pu, pv, w] = camera * [x, y, z, 1]`,
  `u = pu / w`, `v = pv / w` in the floor's viewBox units. The core places anything on that floor
  by it instead of by `affine`; `affine`, `headingSign` and `headingOffsetDeg` still give the
  facing in the game's units, and state, pins and notes stay in those units. A place behind the
  camera (`w <= 0`) is not drawn, tilt and rotation are off on the floor, and a tap that meets no
  plane in front of the camera drops no note. `worldToMapPoint` may answer `behindCamera`, and
  `findMapPointToWorld` answers nothing where a tap misses. A layer without `camera` is placed as
  before. An older core ignores the field and draws the floor by `affine`, so a plugin using it
  requires the sdk that holds it.
- **0.50.0** (PADREF-97, #819): a `sequence` step may be `c-up`, `c-down`, `c-left` or `c-right`: the N64's
  C buttons, drawn as the arrow of that way and named "C-Up", "C-Down", "C-Left", "C-Right" (a
  screen reader, the hover title). A pad row's `sequence` accepts them (`SEQUENCE_WORDS`); a
  Reference entry's `sequence` already took any word. `up`, `down`, `left` and `right` stay the
  D-pad's. They are no `withDirection`. In a Reference entry's or a moves
  page's `sequence` an older core prints the words as text; in a pad row's `sequence` it refuses the
  pack (the schemas are strict). Either way a plugin using them sets `minSdk` to the version that
  holds them.
- **0.49.0** (MAP-490 to MAP-506, #794): a Whole map for games of many places. A pin may carry
  `opensPlace` (a location id: its card offers "Open map" for a place the plugin has a map for, and
  `placeToOpen` says which). A game manifest may carry `sharedLayers`, floors declared once and
  offered in every place with a map or in the `places` listed (`placeLayers` gives a place's floors:
  its own, then the shared ones), and a floor may carry `viewBox`, its own canvas shape
  (`layerViewBox`). `placePinMarked` says Next marks the pin that opens its place. A place id that
  is no place of the game, an empty or unknown `places`, and a shared floor clashing with a place's
  floor fail when the manifest is read (`placeLinkProblems`). All optional; a plugin that uses one
  sets `minSdk` to the version that has it: an older core drops the field and draws as before.
  A pin may also carry `standsFor` (more location ids it speaks for: Next or the player in a
  dungeon or house with no pin of its own marks the pin of the place that holds it; `pinStandsOn`
  says it, and `placePinMarked` asks `reached` of Next's place and of the pin's own `opensPlace`). Each id must be a
  place of the game, and a place named by two pins of one floor is refused.
  Asset code may return `{ kind: 'sharedLayers', id, layers }` to build the shared floors from the
  player's own files (MAP-507): the core writes them to the game's local `manifest.json`, checks
  their floorplans are built (MAP-21), keeps them with an up-to-date asset, and merges them over
  the manifest's `sharedLayers` by id when the app reads them (MAP-508).
- **0.49.0** (MISSIONS-59 to MISSIONS-62): a mission may carry `shows`, one or two of
  `{ actor: '<actor id>' }`, `{ item: '<item id>' }` or `{ icon: '<icon id>' }`, as a walkthrough
  step does: the small picture at the head of its row in Missions. With none, a row whose `pins`
  name a place has the piece of that map, where the Map itself would hide nothing at the player's level
  (never on a floor with `exploredWhen` or `secretWhen` below "Everything": give those quests `shows`), and so does a timeline entry with a time. Show nobody and
  nothing the mission's own words don't tell of: the core holds back an unseen item they don't
  name, but can't tell who an actor or an icon is. An item must be in the catalogue. A plugin using
  it requires the sdk that holds it.
- **0.48.0** (ITEMS-99, #786): a counter's `format` may be `playtime`: whole milliseconds of time played,
  shown without them (42s, 8m 31s, 2h 24m 58s) on the card, the counter row and in chip text.
  `duration` is unchanged and keeps its milliseconds for race times. `formatPlaytime` is exported
  beside `formatDuration`. The format list is a strict enum: a plugin using `playtime` needs this sdk,
  an older core refuses the file and the pack, so a plugin using it declares `minSdk` as this release's
  number or newer.
- **0.47.0** (QUEST-100, QUEST-101, ITEMS-93 to ITEMS-95, #766): two optional fields. An actor note's drop may
  name `itemId` (a catalogue item id), and an `itemGuide` entry may carry `droppedBy`, a sentence. An
  item's card then draws a labelled "Dropped by" line naming the enemies whose notes drop it (their
  names are on the player's disc, so a pack can't commit them), the `droppedBy` sentence while none can
  be named. Both schemas are strict: a plugin using either field needs this sdk, an older core refuses
  the file and the pack, so a plugin using either declares `minSdk` 0.47.0 or newer. `droppedBy` is
  at most 200 characters. Nothing of it goes to the chat or off the PC.
- **0.46.0** (SETTINGS-173, SHELL-58, #741): a plugin's "May read" line for a program named `*.exe`
  ends "when you start it, and Mabel asks" on a Windows PC only (a game is found running
  there), "when it runs in an emulator" for an emulator's game there, and "when you launch it
  through Mabel" on any other PC: `PermissionContext` gains an optional `windows()`, which the
  daemon fills from the PC's own system. `GET /api/network` gains an optional `windowsGames`
  (whether the core lists a Windows game). Words and one optional field: no key or contract
  changes, so nothing asks again.
- **0.46.0** (MISSIONS-55 to MISSIONS-58, ITEMS-91, #744): a mission, a timeline entry and an item
  guide or Ref entry may carry `pins`, where the next part is: `{ when?, pinId, locationId }` tried
  in order, the first whose `when` is met gets the "Show on map" button. One with no `when` ends the
  list and shows only when every `when` before it reads unmet, not when one is unread. A mission's or timeline
  entry's goes with the row done; an entry's `pins` takes the place of `pinId`. New
  `catalogueRowPins` and `rowPinProblems(rows, places)` let a pack's test check the pins against the
  maps it builds; `findRowPin` and `findEntryPin` say which pin shows. An older core refuses a
  mission or guide entry with `pins`, so a plugin using them declares `minSdk` for this version; it
  drops a timeline entry's without a word. A timeline entry's `when` over 1,000 characters, or one
  holding a `{ ref }`, fails the whole views parse, not that entry alone: let the pack's code pick
  the pin and send that one with no `when`.
- **0.45.0** (WINGAME-13, #719): the reading-now list (`how`) may say "program's memory", for a PC game
  Mabel reads on Windows through the program's own memory, besides "launch wrapper", "emulator's
  memory" and "through RetroArch's network commands".
- **0.45.0** (SUPPORT-28, #729): the support list's `map.render` is labelled "Picture of the rooms"
  (it was "Map drawn", which read as "not yet" for a game with an outline map); READMEs say it after
  the next `support --write`.
- **0.45.0** (SUPPORT-26, #729): `mabel-plugin move-support` no longer refuses a game whose README
  says `items: partial`: it writes the partial with an empty note and lists it as to be filled in
  (`MoveSupportResult.toFill`); the `support` check still refuses the record until the note is written.
- **0.45.0** (SUPPORT-27, #729): the `support` check refuses a file name, a spec id or a working word
  (`headless`, `fixture`, `vitest`, `harness`) in a feature's `note`, its `seen` or a
  `notInGameReasons` entry, since players read them on the website, and says which it found.
- **0.45.0** (SUPPORT-29, #729): the support list's `missions.timeline` is labelled "Timeline or best
  results", so it fits a game's timeline and a list of best results per level alike.
- **0.45.0** (MISSIONS-43, MISSIONS-51, #731): a walkthrough step and a timeline entry may carry
  `shows`, one or two of `{ actor: '<actor id>' }`, `{ item: '<item id>' }` or
  `{ icon: '<icon id>' }`, the pictures drawn in front of the step's place on Missions' Next card,
  picture cards and trail, and beside a timeline entry's time (an entry with a time only); a step's
  item must be in the catalogue. A plugin using it requires the sdk that holds it.
- **0.44.0** (SUPPORT-01 to SUPPORT-25, #427): a game's support record can be a file,
  `plugin/<game>/support.json`, in place of the YAML at the top of its README. Its
  `features` holds the sdk's 66 ids (`FEATURE_LIST`), each required and each `yes`, `partial`, `no`
  or `na` (a score leaves `na` out, and the record's `notInGameReasons` says why, by id: a missing
  reason is refused). A `partial` has a `note`; a `yes` on an id no pack can show has a `seen`;
  `map.notes` and `map.follow` are the app's and filled in as `yes`. `supportGroups(file)` lists
  every id by group for the popup, with each group counted. The stars are worked
  out from the features, never typed in: `supportStars(file)` returns the stars, the percent, the
  features not yet `yes` by name and what is not in the game with its reason, and
  `supportStarsText` is the popup's words (Map 50, Items 15, Missions 15, Manual 15, Chat 5; 5 stars
  only with a `playthrough: { date }` on record, else 4.5; half a star for
  every whole 10%, rounded down; the weights and the step are constants in `support-stars.ts`). The README's generated block carries the stars line. It adds what was tested (version, system, what it runs in, how, by `human` or `AI`), the name
  to show, official links (https only, never a game or archive file) and an empty `pictures` field.
  `mabel-plugin support` reads the file when there is one, else the README's YAML, says which
  it read, and keeps the README's generated block in step. `mabel-plugin move-support
  <gamesDir>` moves a plugin's READMEs over, and a new plugin starts with the file. Exports
  `SupportFileSchema`, `parseSupportFile`, `supportScore`, `moveSupportToFiles` and the block
  helpers; a plugin using the file requires this version, since an older `support` command would
  find no YAML.
- **0.44.0** (QUEST-98, QUEST-99, #523): a catalogue actor-filter choice may carry `locationIds`, a list
  of several of the state's `locationId`s, in place of the one `locationId` (a boss room and the
  floors around it). A choice that names both, or an empty list, is refused. A filter that
  `startsOnHere` is valid when any choice names either, and its list opens on the choice that holds
  the player's place.
- **0.44.0** (MAP-453, #584): new export `strokesAtEveryHeight(drawing)` lists the indexes of the layers
  of a floorplan drawing with `heights` that Hybrid would draw at every height: a stroked layer that
  is not marked `ground` or `walls`, has paths, is no cell-areas layer, and is in an ink the app does
  not keep for fills. It lists nothing for a drawing with no `heights`; a plugin tests that it
  returns none, so a temple's outline does not show every storey's edges at once.
- **0.44.0** (SETTINGS-147, #707): `minSdkProblemOfRaw` reads a manifest's `minSdk` before its schema is parsed, and `readPluginManifest` and the core's install use it, so a plugin made for a newer Mabel is refused with "This plugin needs a newer Mabel" and not a schema error from a shape the older core can't read. `minSdkProblem`'s sentence is now that one.
- **0.44.0** (SETTINGS-147, #707): a plugin version's parts are at most 9 digits each (`PluginVersionSchema`, and the plain version `minSdk` is read as before the schema), so a long number is no version and cannot reach the compare or a refusal sentence. A pack check refusing a longer version is not a `minSdk` matter.
- **0.44.0** (SETTINGS-151 to SETTINGS-154, #708): a game in a plugin's manifest may carry `mapsSince`, the first plugin version whose built maps and pictures for that game come out as the installed ones do (`MAPS_SINCE_SDK`, 0.44.0: a plugin using it declares `minSdk` 0.44.0 or later, since an older core's strict schema refuses the key; its value is a plain `major.minor.patch` not later than the plugin's own version). The core asks to rebuild a game's maps only when they were built by an earlier plugin version than `mapsSince`, or by other asset code where the game has none; a release that changes only a game's text, or another game's maps, no longer asks. Raise it only in a release whose asset code changes that game's maps (`yarn release-plugins --maps <id>/<game>=changed|same` sets it).
- **0.44.0** (MAP-457, #626): a live enemy, a live NPC or a landmark may carry `notes`, a key of the
  pack's actor notes file, so two kinds that share a name (two Axe Knights) each draw their own
  entry, card and token picture; without it the card uses its label's key as before, `notes` on a
  kind that is not an enemy or NPC is ignored, and it shows only where the pin itself shows. A
  plugin using it requires the sdk that holds it.
- **0.43.0** (QUEST-97, #642): two item guide entries may name one item when every one of them has a
  `when`; the slot's detail takes the first whose `when` holds. The pack check still refuses two
  for one item when any of them has no `when`.
- **0.43.0** (MISSIONS-41, #642): a mission may carry a `when`, as a Ref entry does: unmet leaves
  the quest off the Missions page, met or unknown draws it, and unlike `availableWhen` it is no
  sign the player has reached the quest. A `when` naming something undeclared is reported.
- **0.43.0** (MAP-439 to MAP-443, #695): the web now draws a registry pin's `goal` (the field is read since sdk 0.42.0, which draws every goal pin at once): the Whole map shows a goal pin only while Next is that goal (or always, for `always: true`) and marks it with the Next ring and label, nothing is filtered out of the registry's pins, and the new `knownGoalPins(walkthrough)` lists the goal pins a walkthrough names for a pack to check its pins against (`goalPinProblems`); a plugin whose pins carry `goal` declares `minSdk` 0.43.0 or later, the first core that draws them only while Next names them.
- **0.43.0** (ITEMS-85, #619): a checklist entry takes an optional `opens: { checklist: <set id> }`, as a counter does: its row leads to that list. `mabel-plugin validate` and the pack contract refuse an `opens` naming no set. A plugin using it declares the `minSdk` of the release that carries it: an older core's strict schema refuses all of the plugin's packs.
- **0.43.0** (REFMAN-01, REFMAN-21): a manual takes up to 16 sections (12 before), and its `logo` is
  no longer drawn in the bar of pages. No pack changes.
- **0.43.0** (PADREF-11): the N64 pad has the real shell's outline, and its buttons sit where the
  shell's do, traced from LambBrainz's scan (thingiverse.com/thing:5859650, Creative Commons
  Attribution). No id or type changed.
- **0.43.0** (PADREF-76, PADREF-78): the PlayStation pad's Start and Select are level with Square and
  closer together, and the letters on L1 and R1 are centred as those on L2 and R2 are. No pack
  changes.
- **0.42.0** (TEMPLATE-17, #225): the plugin template gets the core's nightly dependency audit: `.github/workflows/audit.yml` (opens, updates and closes an issue per failing advisory), `tools/audit-issues.mjs` and `tools/audit-sync.mjs`, and the Audit badge in its README. An existing plugin repo copies the three tools and the workflow by hand (`yarn plugins:claude` lists them); no `minSdk` needed.
- **0.42.0** (TEMPLATE-16, #306): the plugin template has a test that fails on a tracked picture, sound, archive, ROM or PDF found by its first bytes, whatever its name: `tools/tracked-binaries.mjs` (and its `.d.mts`) and `plugin/tracked-binaries.test.ts` are the core's, copied byte for byte by `yarn plugins:claude`; copy them by hand into an existing plugin repo. What the repo may track is its own `tools/tracked-binaries.allow.json` (`{ "allowed": [{ "path": "<pattern>", "why": "<reason>" }] }`), which the sync never overwrites; no file means none allowed, and an entry matching no file fails the test. No `minSdk` needed.
- **0.42.0** (MAP-420 to MAP-425, #635): a registry pin may say which walkthrough goal it stands for, `goal: { locationId, pinId }`, and `goalPinVisible` / `goalPinProblems` (`map/goal-pins.ts`) say when such a pin is drawn (only while Next is that goal) and list a `goal` that names no known goal pin. The caller passes `null` whenever Next shows nothing (no walkthrough, a shuffled or unknown run, every step done, or the level or spoiler level holding the step back), so a goal pin never shows where a held-back goal is. A plugin using `goal` declares `minSdk` 0.42.0: an older core drops the field. The Map's drawing of it is a core follow-up.
- **0.42.0** (REFMAN-10, #540): an `onScreen` callout of the Ref manual may leave out `at`: it is listed under the picture with no number. A pack that does so sets `minSdk` to the version that ships this (an older core refuses it); a pack that gives every callout an `at` is unchanged.
- **0.42.0** (REFMAN-46, #540): a manual section takes `revealWhen`, a condition beside `when`: until it holds the section is left out of the bar and drawn nowhere, unless the spoiler level shows everything; unknown counts as unmet. `manualSectionRevealed` says which. A pack that uses it sets `minSdk` to the version that ships this (an older core refuses the key).
- **0.42.0** (REFMAN-39, #540): the catalogue check refuses a manual that leaves a Reference section, or the actor list, on no page (`manualReachProblems`, run by `checkCatalogue`), so Ref as a manual cannot lose text. A pack with a manual names every section by a manual section's `ref` (or a story's `soFar`), or drops the section; no `minSdk` change.
- **0.42.0** (REFMAN-47, #540): the pack check reads a manual section's own `when` and `revealWhen` like any other condition: an unknown item or counter in either is a problem naming the section and the key (`conditionSites`).
- **0.42.0** (REMOTE-29, #668): the plugin template's `tools/remote-check.mjs` (and its `.d.mts` and `plugin/remote-check.test.ts`) is the core's again: a remote check the PC stopped for printing nothing fails as "stopped: no output … run it again", not as a failing check. An existing plugin repo copies the three files by hand; no `minSdk` needed.
- **0.42.0** (MAP-427, MAP-428, #690): a registry pin's `goal` takes an optional `always: true`: such a pin is drawn by the normal rules and only marked while Next is that goal. `goalPinVisible` is true for it whatever Next is, and the new `goalPinMarked(pin, next)` says when it is the mark of the goal Next names (a goal, a Next that names one, both ids equal; `null` marks nothing). The mark is the spoiler-sensitive part, since an `always` pin is always drawn: the caller of `goalPinVisible` and `goalPinMarked` passes `null` whenever Next shows nothing (MAP-425). `goalPinVisible`, `goalPinMarked`, `goalPinProblems` and their types are now exported from the sdk entry. A plugin using `always` declares `minSdk` 0.42.0, as for `goal`.
- **0.41.0** (SETTINGS-142..146, FILES-31, #341): `~/.local/share/soh`, where Ship of Harkinian 9.3's AppImage keeps a new install's files, is a game folder a manifest may offer (that folder and its named subfolders alone: nothing else under `~/.local/share`, no hidden folder below it; never-readable places and links still judged where they lead). A plugin offering it requires `@mabelguide/sdk` ^0.41.0 (an older core refuses the manifest); it should list the files it reads by name in `files` (`*.o2r`, `*.otr`, `shipofharkinian.json`, `mods/*.o2r`) rather than the type `.json`. The player is asked again on the update that adds the folder.
- **0.41.0** (REMOTE-01, #573): the plugin template's `plugin/remote-check.test.ts` is the core's again: it also holds when a git hook's `GIT_DIR`, `GIT_INDEX_FILE` and `GIT_WORK_TREE` name another repo. An existing plugin repo copies the one test by hand; no `minSdk` needed.
- **0.40.0** (ITEMS-81, #655): a `slotGrid` layout may say `count: false`: its heading shows no "2/2" total, for a grid of what is in hand ("Carrying now") rather than a set to fill. A plugin using it needs `minSdk` 0.40.0.
- **0.39.1** (PADREF-76 to PADREF-79, #540): the PlayStation pad's Start and Select sit in the middle of the pad's centre band, its L2 and R2 are centred on L1 and R1, and every pad's D-pad cross has rounded outer corners. Drawing data only.
- **0.39.1** (ITEMS-80, MAP-367, #610): `progressCountProblems` now covers a counter with
  `role: 'keys'` (health, magic and armor stay passed over); `mabel-plugin validate` makes the
  warning a problem once `PROGRESS_COUNTS_REFUSED` is switched on (off for now); new
  `navReturnProblems(graphs, oneWay?)` lists a way to another floor with no way back, a `drop`
  excepted, a real one-way door named in `oneWay` with why.
- **0.39.1** (OVERLAP-12, #633): `mabel-plugin overlap` names every file it cannot read (missing, a directory, no permission) one line each and exits 2 before checking any, in place of a stack trace.
- **0.39.1** (REMOTE-24 to REMOTE-27, #632): the plugin template's remote check keeps a lease on its run, so
  a laptop that vanishes frees its slot on the checking PC after about 90 seconds and says why.
- **0.39.0** (MAP-340, MAP-341, #604): a walk link may name the map `cell` its near side is in, as a
  pin does; the Map side of it follows. Optional: walk
  data without it reads as before. New exports `cellWithheld` and `navLinkCellProblems(gameId, graphs,
  layers)`, which a plugin's extractor test asks whether a link names a cell its floor's `exploredWhen`
  doesn't. A plugin naming a cell on a link requires `@mabelguide/sdk` ^0.39.0, since an older core strips it.
- **0.39.0** (PADREF-66, PADREF-67, #540): a pad row's `withDirection` also goes on a row whose `buttons` hold the D-pad (a move that presses the D-pad by itself, Castlevania's Duck), not only on one whose `with` does. A pack that uses it sets `minSdk` to `0.39.0`: an older core refuses the row.
- **0.39.0** (PADREF-75): the PS pad's L2 and R2 and the Xbox pad's LT and RT run their sides down under L1 and R1 (LB and RB), which cover them, so the picture shows their side curves and top with no loose corner. Their outline paths changed; a pack's `buttons` ids did not.
- **0.39.0** (MISSIONS-37, #568): `findNextStep` also returns `passedOver`, the steps with no done condition between the furthest step done and the next step. Additive: which step is next is unchanged; no `minSdk` needed.
- **0.39.0** (FILES-27 to FILES-29, #551): a `files` pattern with `*` as its folder part
  (`*/*.gdi`) now reaches folders named for a release, with spaces, brackets, apostrophes,
  commas, `&`, `!` and `+` ("Sonic Adventure (USA)"), as well as plain ones. `.`-hidden folders,
  links, control, bidi and zero-width characters and Windows device names stay out, and the
  names a manifest may write are as strict as before. A player who accepted such a pattern
  earlier is asked again, since it reaches more. A plugin needs nothing changed, but one that relies on
  the wider reach (a disc folder with a space in its name) sets `minSdk` to `0.39.0`: an older
  core reaches only plain names and would leave that folder out. A plugin that
  worked round it by listing the folder's own name can drop that.
- **0.39.0** (OUTLIM-01, OUTLIM-02, #539): a map build past the 256 MB output limit fails naming the
  asset, the bytes it had written and the limit, and the sandbox is switched off even if the asset
  caught the refusal. `AssetSandbox` takes an optional `maxOutputBytes`.
- **0.39.0** (REMOTE-17): the plugin template's `tools/remote-check.mjs` (and its `.d.mts` and test) is the
  core's again, and the template gains `tools/remote-check-watch.mjs` (+ `.d.mts`, test): stopping a
  `check-and-commit --remote` stops its run on the PC. An existing plugin repo copies the four tool files
  and the two tests by hand; no `minSdk` needed.
- **0.38.0** (PADREF-53 to PADREF-55, #540): a pad row takes `withDirection`, the way a held D-pad is
  held (`up`, `down`, `left`, `right`, `forward`, `back` and the diagonals), and a `PadUse` carries
  it. A pack that uses it sets `minSdk` to `0.38.0`: the row schema is strict.
- **0.38.0** (TEMPLATE-15): `@mabelguide/sdk/testing` exports `playAsNext`, the walk that plays a
  pack's walkthrough as the Next step and lists each held-back name a step's title gives away, for a
  plugin's own tests (the template's next-step test uses it). Never import it from `live.ts`. A new
  entry; a plugin whose tests import it needs this sdk version in its devDependency.
- **0.38.0** (ITEMS-78, #565): `formatDuration`, and so a `duration` counter's card, row and chip text,
  shows an hour or more as `7h 29m 03s` (no milliseconds), not `449'03"200`; under an hour keeps
  `1'23"456`. A display change plugins will notice; no `minSdk` needed.
- **0.38.0** (TEMPLATE-13): the plugin template's `lint:caps` also lints new files git doesn't ignore.
- **0.38.0** (TEMPLATE-14): the plugin template ships a `vitest.config.ts` with 30 s test and hook timeouts.
- **0.37.0** (REFMAN-01 to REFMAN-18, #540): a catalogue may carry `manual`: the sections of Ref as a
  game manual, in order, each a layout kind the core draws (`story`, `people`, `controls`,
  `onScreen` (a picture and callouts placed by `at`), `items`, `moves`, `bestiary`, `obstacles`), a `logo` that opens the story, and
  `totals: 'found' | 'ofAll'`; a Reference entry takes `area` (all a nudge says of a held-back
  entry). A catalogue without `manual` is unchanged. **A pack that uses
  `manual` or `area` sets `minSdk` to `0.37.0`** (the schemas are strict, an older core
  refuses the whole pack).
- **0.37.0** (PADREF-33 to PADREF-38, #540): a pad row takes `needs` (1 to 6 item ids, all of them),
  `revealWhen` (the row is withheld until it holds), `also` (1 to 4 plain needs, always shown) and
  `sequence` (the motion before the press: `a`, `up`, `down`, `left`, `right`, `forward`, `back`,
  `up-forward`, `down-forward`, `up-back`, `down-back`; another word is refused for a row), and
  `when` takes "pressed again". `padUses` takes an optional view of each row; a `PadUse` carries
  `needs`, `also` and `sequence`; a row with `needs` or `also` is never a button's plain use.
  **A pack that uses any of them sets `minSdk` to `0.37.0`**: the schemas are
  strict, so an older core refuses the whole pack.
- **0.37.0** (MISSIONS-36, #565): a Walkthrough chapter takes an optional `optional: true`. `findNextStep`
  passes over such a chapter while any other chapter has a step to do, and falls back to it only then.
  The chapter stays where it sits in the list. **A plugin that uses `optional` sets `minSdk` to
  `0.37.0`**: the schema is strict, so an older core refuses the whole pack.
- **0.37.0** (SPOILERS-46, #565): a location (`locations.<id>`) takes an optional `reachedWhen`, a condition
  saying the save has reached it. `reachedAreas(locations, state, ctx)` lists those it meets; the app counts them as
  visited beside what the device has seen (SPOILERS-12), so an existing save on a new device names its
  areas. Unmet or unknown adds nothing. **A plugin that uses `reachedWhen` sets `minSdk` to
  `0.37.0`**: an older core drops the field and reads the area as unvisited.
- **0.31.0** (MAP-99, #368): a map pin (`Landmark`) takes `cell`, the
  id of the map cell it is in (the same ids as `exploredWhen`). Where the layer hides that cell
  below spoiler level 3, the pin is not drawn, named (a link, the chat, a button) or counted until
  it is found. **A plugin that sets `cell` requires the sdk that ships it**: `LandmarkSchema` is
  not strict, so an older core strips `cell` without a word and draws the pin.
- **0.31.0** (OVERLAP-05 to 07, #305): `mabel-plugin overlap` reads each
  line-end hyphen on its own, so a run through both a split word and a wrapped compound matches;
  `--paraphrase` no longer cuts a sentence at a word split over lines and reads a wrapped
  compound as kept too.
- **0.31.0** (OVERLAP-08 to 10, #378): `mabel-plugin overlap` joins a word split
  at a line-end U+2010 or U+2011 as it does one split at a hyphen, in `--paraphrase` too. The run
  search now has a step bound sized to the text's own split words, so a text it cannot search in
  linear time makes the command throw instead of hanging.
- **0.31.0** (SPOILERS-32 to 35, #206): `revealOnly(why)`, a gate only the player's
  Reveal opens; `openAfter(flag, { atLeast })`, an unproven flag paired with a proven condition;
  `unpairedUnprovenGates(catalogue, unprovenFlags)`, the Ref entries that read an unproven flag
  unpaired; and `spoilerProblems(catalogue, { entryNames, allowedNames })`, which also checks each
  gated Ref entry's name (its title before the comma).
- **0.31.0** (SPOILERS-36 to 38, #244): a map floor (`MapLayer`) takes `revealWhen`: below
  spoiler level 3 the Map's floor list leaves it out until it holds (`isFloorWithheld(level, floor,
  state)` says so, for a plugin's test); the chat's prompt names a counter only as Items draws it;
  and `spoilerProblems` also reads a mission's `detail`, `where`, `location` and `needsText`, a
  counter's label and a Ref section's `intro`. A pack that used to pass
  `spoilerProblems` may now list text in those fields.
- **0.31.0** (MONO-17): `memory.mono.find` takes a class inside another by its
  path, `name: 'Outer/Inner'`, with the outermost one's namespace. **A plugin that asks for one sets
  `minSdk` to `0.31.0`**: an older core throws on the name, which ends the plugin's session.
- **0.31.0** (MISSIONS-31, #272): a timeline entry (`ui.timelines`)
  `status` gains `partial`: the thing was done, with more still to get, drawn as "More to get". **A
  plugin whose timeline uses it sets `minSdk` to `0.31.0`**: the view schema is strict, so an older
  core refuses the view.
- **0.31.0** (MISSIONS-32 to 34, #272): `PackViewContext` gains
  `locationNames` and `locationName(id)`, the names of the game's locations as built on the
  player's PC (empty before a build), so a list of levels can say "MAP07: Name". The core hands
  the pack every location name and does not gate what a timeline draws, so the pack must leave
  out or mask the names of places the player has not reached yet. A timeline
  (`ui.timelines`) gains `group: 'main' | 'side'`, the tab it is drawn in (side by default), and
  "Hide completed side/main quests" leaves out its `done` entries. **A plugin using either sets
  `minSdk` to `0.31.0`**: an older core passes no names and refuses the view's `group`.
- **0.31.0** (MAP-93 to 97, #329): GS3D version 3, a mesh that names the cell of each triangle,
  and `meshWithCells(mesh, cells)`, which makes one from a version 1 or 2 mesh and one cell id (or
  `undefined`) per triangle, opaque ones first; `parseMesh` gives `triangleCells`, `meshProblem`
  reads it. A map layer that hides cells (`exploredWhen`) keeps its 3D view and draws only the
  triangles of the cells explored; a cell the layer names no condition for, or whose state isn't
  read, is drawn. **A plugin whose mesh uses `meshWithCells` needs a core on the sdk that ships it,
  so it sets `minSdk` to `0.31.0`**: an older core refuses version 3 (it never draws a room that
  should be hidden) and its build would fail. A mesh with no cells, version 1 or 2, reads as
  before, and on a layer that hides cells is still not drawn (the vector plan is).
- **0.31.0** (MAP-103, #406): `PIN_DONE_WORDS` gains `Beaten`, for a boss the player has beaten. A
  plugin that sets it requires the sdk that ships it: an older core's catalogue schema refuses it.
- **0.31.0** (RESULT-01 to 05, #235): `Success<Kind, Value>` and `Failure<Kind>`, the one shape for a
  failure a caller can act on, and `guardSuccess(result, message)`, which lets a success through and
  throws the given message (with the failure's `cause`) for a failure. Plugins get them through the
  published types.
- **0.29.0** (#297): a Unity game's memory by class and field name (`memory.mono.find`, with
  `getMonoField`, `getMonoStatic` and `readMonoString`), many addresses in one call
  (`memory.readMany`), and a build's `gameCodeSha1`: a Unity program is read only when its
  `Assembly-CSharp.dll` is one the build pins (`docs/specs/unity-mono.md` in the core).
- **0.36.0** (MAP-170 to MAP-173 and MAP-220, #412, in part): a map layer's `secretWhen` (a condition per cell
  id) draws a cell as nothing, at every level but Everything, until its condition holds. Its
  enemies and people are left out too (MAP-220). A secret cell belongs in no list of map cells
  (the "Areas not explored" switch, MAP-29): the app does not check this, and would mark it. **Use it for the outline only for now**: a layer has one picture, shown
  only inside the cells drawn, so a shut secret cell is a hole in it, and the picture cannot change
  once the wall is broken until #412's second picture of the opened state exists.
- **0.36.0** (MAP-230 to MAP-232, #501): a boss (`boss: true`) may be sent without `x`, `y` and
  `z`, all three or none (many float or stand fixed, so the game holds no position): it gets its
  named bar on the Map and no marker. Anything else, and every NPC, still needs all three.
  **A pack that sends a boss with no position sets `minSdk` to `0.36.0`**: an older core refuses
  the whole state, not only the boss. `EnemyActor`'s `x`, `y` and `z` are now possibly missing, so
  code that reads them asks `isPlaced(actor)` first (exported, with the `PlacedActor` type it
  narrows to); `NpcActor` still has them.
- **0.37.0** (SPOILERS-45, #520): a map pin (`Landmark`) takes `holds`, a line held back apart
  from its `context` (what a sealed chest holds, while the context says how a pair like "600 /
  1000 A.D." works), and `holdsRevealWhen`; a pin rule takes `holdsRevealWhen` too. The line is
  drawn on the card and given to the AI once the pin is found, its reveal holds or the player
  reveals it. `findPinHoldsRevealWhen` reads the pin's own field, else the first matching rule's,
  and `spoilerKey.pinHolds` is the key of its Reveal. **A plugin that sets any of them sets `minSdk`
  to `0.37.0`**: the pin rule's schema is strict, so an older core refuses the pack.
  A pin that is ticked done now says what it held: its card shows its context after "already
  opened" (MAP-192).
- **0.35.0** (QUEST-60 to QUEST-63, #490): a section of the catalogue's `reference` may name
  `filters`, by the same schema and limits as the enemy list's, and each of its entries which
  choices it is in (`filters: { kind: ['boss'] }`); the app draws the same chips and search box
  above it. A slot section takes none. And a catalogue may name its `conditions` once and refer
  to them ("Named conditions" below, #242). **A plugin that uses either sets `minSdk` to
  `0.35.0`**: an older core refuses it.
- **0.35.0** (MAP-191, #517): a live enemy or person that stands still reaches the app when its
  `cell`, its `label` or its facing changes; before, a new `cell` alone did not.
- **0.36.0** (PADREF-12 to 27, #537): a Ref entry's rows take optional `buttons`, `with` (the buttons held
  meanwhile), `when` (a list of 1 to 3 of `ROW_WHEN_WORDS`) and `short`, and an entry or section takes `pad` (`n64`, `ps`, `xbox`,
  `gamecube`, `dreamcast`). The five pads are core data (`PADS`, `PAD_IDS`: button ids, the
  drawing, a route for each line, the label's side; no game id); `padSets`, `padUses`, `buttonSummary`
  and `padTapTargets` join rows to buttons, count and pick the plain use, and say which buttons can be
  tapped, by the entry's spoiler view. The pack check refuses a button its pad doesn't have, and a label that only names its button.
  Without `pad` an entry draws as before.
  **A plugin that uses `pad`, `buttons`, `with`, `when` or `short` sets `minSdk` to `0.36.0`**: the
  schemas are strict, so an older core refuses the whole pack.
- **0.34.0** (MAP-150 to MAP-153, #484): a live enemy or NPC takes `cell` (a cell id of a layer's
  `exploredWhen`, as a pin's, MAP-99): at "Only what I've found" one in a cell not yet explored is
  not drawn on the Map or named to the chat (an enemy the player has hurt still is).
  `actorsInDrawnCells` and `stateWithDrawnActors` are the one rule. **A plugin that sets it requires
  `@mabelguide/sdk` ^0.34.0**: an older core drops `cell` and draws the actor.
- **0.34.0** (ITEMS-64, ITEMS-74, #256): a checklist set (`collectibles`) may set
  `namesSafe: true` when its names are no spoiler (a cup or planet list whose names Missions already
  shows): its rows are named at every spoiler level, found or not, on the sheet and the map, and
  `spoilerProblems` no longer counts them as gating a title that names one. A row's own `revealWhen`
  is then ignored; a row still waits for an unvisited place heading its group. **A plugin that sets
  `namesSafe` sets `minSdk` to `0.34.0`**: the catalogue schema is strict, so an older core refuses
  the catalogue.
- **0.34.0** (QUEST-40 to 46, #243): a Ref section or entry may carry a `when`
  (a condition): drawn only while it holds, never changed by the spoiler setting (it says which
  variant of a game an entry belongs to, not how safe it is). Unmet, it and its count are left out,
  and a section left with no entry goes too; with no live state, or unknown, it is drawn.
  `referenceNow(sections, state, ctx)` gives the sections as drawn. **A plugin that sets a Ref
  `when` sets `minSdk` to `0.34.0`**: the schema is strict, so an older core refuses it.
- **0.34.0** (MONO-23 to MONO-25, #502): `readUnityPlaces` says of each object that stands somewhere
  whether it can be seen, as `seen`: `active` (its GameObject and every parent switched on), `renderer`
  (`on`, `off`, or `none` for an object that isn't a renderer: ask for the renderer's address) and a
  sprite's `alpha`. What can't be told is `unknown`, and all of it is on a core older than this
  (no `minSdk` is needed for that).
- **0.34.0** (MONO-18 to MONO-22, #502): where a Unity object stands, from Unity's own memory:
  `readUnityPlaces(memory, found.native, objects)` takes components' managed addresses and says of
  each `at` (x, y, z in the scene), `destroyed` or `unread`; for a Unity the core has no layout for, or
  on a core older than this, it is `refused` (no `minSdk` is needed for that).
- **0.33.0** (MAP-109 to MAP-114, #367): a heights file may name the cell of each triangle and
  wall (version 2: `encodeHeights({ triangles, walls, triangleCells, wallCells })`, cell ids as
  the drawing's `data-cell`; `decodeHeights` returns them as `cells`, `HEIGHTS_CELLS_MAX_BYTES` is
  the largest file), so a map that hides rooms is shaded with a hidden room's ground and walls
  left out. **A core older than this refuses a version 2 file and draws the SVG** (no `minSdk`
  is needed for that; a plugin that wants the shading requires the release that has it).
- **0.33.0** (MAP-115, MAP-116, QUEST-20 to 22, #458): a live enemy may carry
  `health: { left, full? }` and `boss: true`; a catalogue may name its `levelProgress`
  counters (`toNext`, and optionally `step` and `level`) and the `filters` of its Ref list of
  enemies (`actorNotes.reference.filters`), and each entry of the notes file says which choices
  it is in (`filters`). **A plugin whose catalogue or notes file uses `levelProgress` or
  `filters` sets `minSdk` to `0.33.0`**: those schemas are strict, so an older core refuses
  them. An older core drops `health` and `boss`.
- **0.32.0** (OVERLAP-11, #423): `mabel-plugin overlap` finds a verbatim copy of any length; a
  very long one used to overflow the stack.
- **0.32.0** (MAP-62 to MAP-64, SPOILERS-39, #271): a pin category may set `stillAPlace: true`,
  for pins the game marks done that are still a place to go (an opened door, a lift, a shortcut).
  Once the game ticks one, the map shows it done with the category's `doneWord` (in the quieter
  look), its card keeps "Mark route", it stays in the AI's list of the map's pins with its
  state said, "Hide completed markers" keeps drawing it, and it is not something to find for the
  spoiler levels (a pin waiting on an objective is still a find; a shut door's `context` shows at
  level 1, so a door whose context tells too much needs a `contextRevealWhen`). A pin the player
  ticks by hand is "Done" and goes as any done pin does. A plugin that sets it requires the sdk
  that ships it: a pin category's schema isn't strict, so an older core drops the field without a
  word and treats the opened door as done (no route, off the AI's list, a find).
- **0.27.0** (#198): `PIN_DONE_WORDS` gains `Found`, for a place the player finds (a Doom
  secret sector reads "Secret (Found)", not "(Opened)"). A plugin that sets it requires the sdk
  that ships it: an older core's catalogue schema refuses it.
- **Unreleased, no bump**: the core's `/api/plugins` answer (`PluginsResponseSchema`) now requires
  `known` (the plugins the core can install itself), `InstalledInfo` requires `index` (its pin, when
  newer) and `PluginPreview` requires `knownAs`. No plugin reads these: only a daemon and a web
  page built together do, so the two must ship together (as they do in the core's release).
- **0.28.0** (MAP-65 to MAP-77, #291): a map can be shaded by height relative to the
  player. A floorplan output's `drawing` may carry `heights: { data, reach }`: `data` is a heights
  file (a `Uint8Array` in plugin code, little-endian: magic `GSHT`, version 1, a triangle count and
  a wall count as `u32`; then each triangle as 3 corners of x, y, height in `float32` (36 bytes),
  then each wall as x1, y1, x2, y2, bottom, top in `float32` (24 bytes); x and y in drawing units,
  heights in the game's units, as in `yRange` and the player's position), and `reach` is the height
  difference where the grey stops changing (positive, up to 1e9; Sonic Adventure uses 900). Limits:
  100,000 triangles and 100,000 walls (`HEIGHTS_MAX_BYTES`, about 6 MB), exact length, every number
  finite and within 1e9 in size, bottom <= top. A layer may say `ground: true` or `walls: true`
  (needs `heights`; not both; not a cell-areas layer): a core that knows heights draws those by
  height relative to the player in place of the layers, and every other layer as before. Exports:
  `heightsProblem(bytes)` (the reason, or null: the core's writer and `isValidAssetOutput` run it),
  `encodeHeights({ triangles, walls })` (9 and 6 numbers each), `decodeHeights`, and the limits.
  **An older core drops the unknown field and draws the SVG as before** (no `minSdk` needed), as
  does a newer one with no WebGL2. The core writes `maps/<id>.heights.bin` beside the SVG.
  `FloorplanDrawingOutput` is the type of a drawing a plugin returns, its heights as bytes
  (`FloorplanDrawing` is what crosses the sandbox).
- **0.31.0** (SHELL-34, #317): a build in a manifest's `builds` may carry a `version`, a short
  plain label for the game version it matches, which the core shows as "Works with" when it finds a
  game in a version no plugin lists. **A plugin that labels a build sets `minSdk` to `0.31.0` or
  later**: an older core refuses the whole manifest. `BUILD_VERSION_SDK` names that version.
- **0.26.0** (OVERLAP-01 to 03, #209): `mabel-plugin overlap <sourcesDir> <file>... --paraphrase`
  lists each sentence with 0.6+ of its stemmed content words (4+) in one source sentence, beside
  that sentence, for a person to read (`findParaphrases`, `formatParaphrase`). It never fails.
- **0.28.0** (MAP-56 to 61, #273): GS3D version 2, a mesh with an index block (each distinct
  vertex once, 16-bit indices, 32-bit from 65,536 vertices), and `indexMesh(vertexList)`, which
  makes one from a version 1 vertex list (and returns the list when version 2 would not be smaller),
  with `parseMesh` and `meshVertexList`; `meshProblem` reads both versions. **A plugin whose mesh
  uses `indexMesh` needs a core on the sdk that ships it, so it sets `minSdk` to that version**: an
  older core refuses version 2 and the player gets no 3D map. Version 1 meshes still read.
- **0.25.0** (SETTINGS-104 to 106, #25, #199): `NEVER_READ`, the core's fixed list of programs no
  plugin may read (browsers, password managers and keyrings, chat apps, mail, Steam's client and
  Mabel itself), with `isNeverRead` and `neverReadName` to match a program's name (case and
  `.exe` ignored, a replaced file's ` (deleted)` dropped). A plugin can't add to it or turn it off.
- **0.24.0** (MISSIONS-29, MISSIONS-30, #185): a `labels` output may name a mission step's id as well as a mission's, and
  the label is then that step's text. An id that names no mission and no step, or more than one
  of them, is refused: `unknownMissionLabels` and the new `ambiguousMissionLabels` say which.
  The pack code's context gains `stepText(missionId, stepId)` (new API: the step's label, else its
  committed text), so `describeState` names a step as the app shows it; `missionLabels` is now
  keyed by mission or step id. The text is built on the player's PC from their own files, one line of at most 200 characters, and
  stays in `local-assets/`. A plugin that labels a step requires the sdk that ships it: an older
  core refuses the whole labels file as built for another version of the pack. A collectible's
  Where line is not labellable yet (its ids are per set; a separate ticket).
- **0.23.0** (#144): a pin category may set `doneWord`
  (`PIN_DONE_WORDS`: `Opened`, `Collected`, `Activated`, `Unlocked`; `Found` from 0.27.0, `Beaten` from 0.31.0), what its pins are called when
  the game itself marks them done (the map's tooltip and the spot card's pill, and the fallback
  line's "Mark as done once ..."). Absent: `Opened`. `collectedBy` says only that the game tracks
  a pin, so each pack names the true word (an emblem is `Collected`, an owl statue `Activated`).
  A plugin that sets it requires the sdk that ships it: an older core drops the field without a word and says `Opened` (a category's schema isn't strict).
- **0.23.0**: an asset the plugin lists may carry `locations` (the location ids its part builds the
  map of). The core builds the part of the place the player is in first and writes each place's
  map into the index as its part lands, so the Map draws that level while the rest of the game
  builds (MAP-51, MAP-52). A plugin that names none keeps its listed order; an older core ignores
  the field, so none requires `^0.23.0` to run, only to be ordered.
- **0.22.0**: an actor note may carry `where` (lines, up to 8 of 400 characters: where it is met,
  drawn first as the Where line) and `tip` (a sentence on how to fight it, drawn last), both longer
  than a `stats` value (QUEST-13); and the catalogue's `actorNotes.reference` may set `namesSafe`,
  so Ref's list names every actor below spoiler level 3 even where the game records no meeting
  (QUEST-14). A plugin using any of them requires `@mabelguide/sdk` ^0.22.0: the schemas are strict,
  so an older core refuses the file or the pack.
- **0.21.0**: an objective that only flags (or items, or a condition) complete reads **unknown**,
  not incomplete, while the state can't say (none of its flags streamed, an item unread):
  `getObjectiveStatus`, so the Missions rows, chips, the AI's objective list and the daemon's kept
  progress all follow it. An objective with items is still decided by its items. New optional
  `ObjectiveMeta` fields: `completedBy` (one condition of the pack language; met completes it,
  unknown reads unknown; locations sharing an id must agree on it, and the registry's replaces the
  extracted map's) and `detail` (a sentence more than the label, shown under it in Missions and
  given to the AI like the label, so it holds nothing the label may not). `isDifficultyUnknown(manifest, difficulty)` names the rule
  `getActiveObjectivesForDifficulty` already used. A plugin built for 0.18 or earlier runs
  unchanged; one that sets `completedBy` or `detail` should set `minSdk` to `0.21.0`.
- **0.20.0**: the live socket says when the plugin reading the game failed a read: a
  `game:reading` message, and `hello`'s optional `readingStopped`, carry `ReadingStopped` (the
  plugin's and the game's names from the manifest, and the problem's id) or null. In
  `@mabelguide/sdk/host`, `onProblem` is also told the call a fault was in (`SandboxCall`): a
  failed `poll` stops the reading. Nothing a plugin writes changes.
- **0.19.0**: co-op partners (COOP-01): a state's optional `partners`, each
  `{ player, locationId?, position? }` (`PartnerSchema`, `MAX_PLAYER_NUMBER`). `player` is their
  number on the map, 2 to 16, each once (the local player is 1); a position needs a
  `locationId`, and its `headingDeg` is optional. Anything else on a partner (a name, a team) is
  dropped by the schema (COOP-02). The Map draws each partner in the place it shows as an arrow
  in a colour of its own, labelled "Player 2" (COOP-05); nothing about them is kept, and
  their place is never the player's (COOP-03, COOP-06). A core before 0.19.0 drops the field, so
  a plugin sending it still works there, without partners.
- **0.18.0**: `guard(condition, message)` and `guardNotNull(value, message)`, for a plugin's own
  preconditions: they throw `Error(message)` (a function message is built only on failure) and
  narrow the type of what they checked. Nothing else changes.
- **0.17.0**: a state is the player's progress only once its run (from the game's first state the
  core reads to its stopping) has reached play: a state in `'in_stage'`, or any phase but
  `'title'` after one. Boot screens, an intro movie, the file select and the load into the first
  stage, as well as the title, are shown live but kept from (no last session, no "entered" event,
  no area visited, no item or objective); a loading screen between stages, the pause menu or a
  scene after play is still the player's, and the title ends play until the next stage. A
  `'cutscene'` before any stage is not play. `playReachedAfter(before, phase)` is the rule, and the
  live socket's `state:full` carries the daemon's count as an optional `played`. An
  emulator reset is no stop, so a boot screen or intro that can follow play is best read as
  `'title'`.
- **0.16.1**: documents that a state in the `'title'` phase (the title screen, a logo intro, an
  attract demo playing a level) is never the player's progress: screens show it live, with its
  place and position, but the core keeps nothing from it. It isn't saved as the last session
  played, sends no "entered" event (so its place is no area visited for spoilers) and gains no
  item or objective; play starting at the place the title showed enters it. A plugin that follows
  attract demos reports them as `'title'`; one whose title screen should count as play reports
  another phase.
- **0.16.0**: a location and a map layer may carry `levels`, the names of where it is, broadest
  first and its own level last (`["Lea Monde", "Wine Cellar", "Gallows"]`; at most 8 levels of 64
  characters each): the Map's floor buttons show a floor's own level and the caption the level
  above, and a place named without its map (the AI chat, Missions) is the whole list joined with
  " › ". Optional: a plugin that gives none is unchanged, and an older core ignores `levels`.
  `levelsOf`, `levelsHere`, `levelsOfPin`, `levelAbove`, `ownLevel` and `joinLevels` read them;
  `levelProblems(locations)` lists a level that repeats the one above it, a floor whose list
  doesn't start with its place's and go deeper, and a floor whose own level is another floor's
  level above, and the core's registry check refuses a manifest that fails it. Test your extractor
  with it.
- **0.15.1**: a new plugin's `yarn run check` and `check-and-commit` first wait for a quiet
  machine (`tools/wait-for-quiet.mjs`, the core's own copy): no other Mabel full check running,
  the core's or a plugin's, and the load average below 16. An existing plugin copies the tool and
  wraps its two scripts by hand. The core's messages gain the https certificate check
  (`AuthorityCheckSchema`, `authorityText`), `foldersError` and the disc status `cant-tell`.
- **0.15.0**: an input location may list the files its asset code reads, `files`: patterns
  relative to the folder the player picks (`*.z64`, `shipofharkinian.json`, `mods/*.o2r`), one
  folder level, `*` the only wildcard (and, whole, the folder part: `*/*.gdi` reaches each folder inside whose name FILES-27 allows (spaces and brackets too), FILES-24..29) (`filePatternProblem`, `declaredFiles`, `declaresFile`;
  FILES-01..03). A build hands the asset code only the files that match, never a hidden one;
  `subfolders` and `extensions` still say the same thing (`*.z64`, `mods/*.z64`) and can't be
  given beside `files`. A manifest using `files` must declare `minSdk: "0.15.0"`. Don't move a
  plugin to `files` until a Mabel with 0.15.0 has reached the players: an older core's
  strict schema refuses the key, so its update screen can only say it can't read the manifest
  (`docs/specs/plugin-files.md`). A manifest's folder holding a control, format or line-break
  character is refused (FILES-05), as are a folder over 200 characters, a subfolder over 64 and
  a manifest pairing more than 500 folders and patterns. What a plugin reads is now listed apart
  from its permissions: `pluginPermissions` no longer names folders (`files:<folder>`), and
  `pluginFileGrants`, `fileLines` and `unacceptedGrants` give the folder-and-pattern pairs, the
  player's lines and what a new version adds (FILES-06..10); `PluginView`, a hidden plugin and
  `PluginPreview` carry `files`. A plugin's first map build on this core asks the player once.
- **0.14.0**: a manifest may carry `minSdk`, the oldest core sdk a plugin needs, and a core
  refuses a plugin whose `minSdk` is newer than its own sdk, at install and at every load, with
  the reason in the cog (`minSdkProblem`, `SDK_VERSION`; SETTINGS-65..68). Set it only when the
  plugin uses a feature marked here as added in 0.14.0 or later ("requires `@mabelguide/sdk`
  ^x.y.z"); a lower value is refused by the manifest schema, since a core with this check has every
  older feature already. Never the sdk you build with, which would make every older core refuse a
  plugin that uses nothing new. It protects only cores that have this check, and a core older than
  0.14.0 refuses a manifest that carries `minSdk` at all (its schema is strict).
- **0.13.2**: a counter that says "Pack error" says why in two parts (`PackFault`): `fault`, what's
  wrong with the value ("1.5 isn't whole milliseconds"), which the core shows under the counter's
  label, and `reason`, the fault after the counter's id, for the hover. `readCounterView`'s
  `malformed` reading carries both, and `counterRowViews`' `packError` is now that object, not
  the reason string (ITEMS-46). Nothing a plugin uses changes.
- **0.13.1**: `isChipWithheld(level, chip, state, ctx?)`, the core's own rule for whether a spoiler
  level holds back one of a pack's chat chips (below level 3, until its `revealWhen` holds;
  SPOILERS-26), so a pack's spoiler tests ask the core's question rather than copy it. The
  update messages gain a `discarded` status: Settings' Updates switch turned off threw away a
  downloaded build (UPDATES-23). Nothing a plugin must change.
- **0.13.0**: the core's update messages (`UpdatesResponseSchema`, `UpdateStatusSchema` and the
  bodies of `/api/updates/*`), for the tester's signed updates (`docs/specs/updates.md`). Nothing a
  plugin uses changes.
- **0.12.0**: a map layer's `placeNames` (`PlaceNameSchema`: a `label`, the `world` point it's
  drawn at, an optional `area` location id) are drawn as text over the map, never as pins: never
  grouped into a count, never tapped, moved aside or faded where they'd cover a pin, and below
  spoiler level 3 one with an area waits for the player to reach it (MAP-31). Below level 3 a
  cell not explored (MAP-19) is now one flat grey fog rather than its outline. A plugin using
  `placeNames` requires `@mabelguide/sdk` ^0.12.0: an older core drops the field, so its names
  show nowhere.
- **0.11.0**: an actor note's drop may carry `hadWhen`, the game's own record that the player
  has had it (a rare-drop bit): the card, on a pin or in Ref, ticks the drop once it holds and
  draws nothing while it's unmet or unread (QUEST-12). A plugin using it requires
  `@mabelguide/sdk` ^0.11.0: the notes schema is strict, so an older core refuses the file.
- **0.10.0**: a checklist's rows can be places on the map: an entry's `mapCell` names the cell its
  place's drawings tag (`data-cell`). Map Options then has "<list title> left", which veils every
  cell of the list not yet found and edges, dashed, each one not read, by `mapCellMarks(rows,
  level)` (every row at levels 3 and 2, a mark naming nothing; at level 1 only the rows the list
  names), and a row or a place's heading opens the map on its cells (MAP-29, MAP-30, ITEMS-45). A drawing that draws cells only as part
  of bigger shapes (a room of several cells) adds a `cellAreas: true` floorplan layer, one path
  a cell with its `cells`, which the map never draws and reads only for the marks. A plugin
  using either requires `@mabelguide/sdk` ^0.10.0: the schemas are strict, so an older core
  refuses its packs.
- **0.9.0**: an actor note may name its `picture`: the id of an `image` output of `purpose:
  'actor'` the same game's assets build. Ref's list of actors shows it before each name, and the
  card (the row's and the map's) above the facts (QUEST-11). Several notes may name one picture. A
  plugin using it requires `@mabelguide/sdk` ^0.9.0: the notes schema is strict, so an older core
  refuses the file.
- **0.8.1**: the README support check counts the actor-notes Ref section (`actorNotes.reference`) after the catalogue's own sections, as Ref draws it, so a README listing it under `panels.reference` passes.
- **0.8.0**: design rule 12, every progress count opens what's left. A counter may name the
  checklist it opens (`opens: { checklist }`, ITEMS-41) or say it's a quantity held (`amount:
  true`); `progressCountProblems(catalogue)` lists a count toward a whole that opens nothing
  (ITEMS-42: a `validate` warning; the template's pack test asserts none). A checklist row may
  join its list only while `when` holds (ITEMS-43), and a set of hundreds lists only what's left
  (`rows: 'left'`, ITEMS-44). Actor notes take each actor's `name` and the game's record of
  meeting it (`seenWhen`), and `actorNotes.reference` draws them as a Ref section (QUEST-09,
  QUEST-10). A plugin using any of them requires `@mabelguide/sdk` ^0.8.0: the schemas are strict,
  so an older core refuses its packs.
- **0.7.6**: a Missions section can carry a `revealWhen` (`missionSections: [{ section,
  revealWhen }]`, its `note` now optional beside it). Below spoiler level 3 the whole section,
  heading, note, quests and counts, is left out while it doesn't hold, and its heading and quest
  titles are unseen names to the chat (SPOILERS-29).
  `isMissionSectionWithheld(level, { section, sections }, state, ctx)` says whether a level
  leaves one out. `spoilerProblems` reads a section's heading, note and quest titles as
  drawn under it. A plugin using it requires `@mabelguide/sdk` ^0.7.6: an older core refuses all
  its packs.
- **0.7.5**: a `duration` counter below zero is a hacked clock and shows signed
  (`formatDuration(-1000)` is `-0'01"000`), no longer a malformed value, and
  `getMissionProgress` reports a count past its target as held (53 of 10), no longer cut to the
  target (ITEMS-40: a value the game holds is shown as it holds it).
- **0.7.4**: name matching (`namesMatcher`, `unseenNames`, `spoilerProblems`) takes a leading
  "The", "A" or "An" as optional, so "Tower of the Gods" names the chapter "The Tower of the Gods"
  (SPOILERS-28), where two words or more follow it ("The Key" stays whole). A bare article
  names nothing. A pack whose always-drawn text names a gated thing without its article now gets
  a `spoilerProblems` entry for it.
- **0.7.3**: two of the core's rules are exported, so a plugin's test asks them
  rather than a copy: `cellViewFor(layer, state, level)(cell)`, what the map draws of a cell at a
  spoiler level (MAP-19), with `layerHidesCells`; and `builtAssetProblems(assets)`, what the
  core's asset writer would refuse across a game's assets built in full (an output it doesn't
  take, a layer drawing a floorplan no asset builds), with `floorplansFromOtherAssets` and
  `floorplanFile`. A map layer may now draw a floorplan another asset of the same game builds, so
  a drawing several places share is built once (MAP-21); a core before this fails each asset
  whose layer does, so a plugin relying on it requires `@mabelguide/sdk` ^0.7.3. A counter row
  cell saying "Pack error" carries the reason in `packError`, which the core draws as the Items
  card draws it (ITEMS-39).
- **0.7.2**: `counterRowViews` draws a `percent` or `duration` counter as its card
  does ("200.6%"), not as a two-digit count (ITEMS-38). The core draws its own row, so a deployed
  core shows it whatever sdk the plugin was built with. `inspectPlugin`, `validatePlugin` and
  `checkPluginSupport` take an optional `now`, the clock the sandboxes' budgets are kept by: a
  plugin's own test can give its sandbox room on a loaded machine (the core's tests slow it
  tenfold).
  The sandbox records each failure of a plugin's live code as a problem record with no text in
  it (`PluginProblemSchema`, `ProblemRecordSchema`; `docs/specs/reports.md` in the core): its
  kind (threw, over time, over memory, stack overflow, over its read budget, a refused hook call,
  an invalid state or views, output that isn't JSON or is too big), the hook, the shape of an
  invalid path, and the line of `live.js` it threw from. `inspectPlugin` takes `onProblem` to
  receive them. Nothing changes for a plugin: what the tester sends in a report is the core's.
- **0.7.1**: asset code reads each input at most 3 times its size plus 64 MB per sandbox
  (`ASSET_LIMITS.inputReadPasses`, the core's SETTINGS-64): past that the asset fails, naming the
  file, and the sandbox is switched off even if the code caught the error. Keep what you parse
  across assets (mabelguide-n64's extractors keep the ROM) rather than reading a file again for
  each. The core takes a file over 4 GiB only from a location that declares its `extensions`
  (up to 64 GiB, SETTINGS-52).
- **0.7.0**: a `percent` counter takes `decimals` (0 to 3), so 2006 of 1000 shows "200.6%"
  (ITEMS-37). A map can hide unexplored cells: a floorplan layer's `cells` names the cell each
  path draws (written as `data-cell`), and a map layer's `exploredWhen` gives each cell id the
  condition that it's explored, such as a bit of the game's own map memory; below spoiler level 3
  a cell not explored is an outline (level 2) or not drawn (level 1), and an unread one is drawn
  (MAP-19). A catalogue's `actorNotes: { file }` names a local file of what each kind of enemy or
  actor is (`ActorNotesFileSchema`: `hp`, `stats`, `weakTo`, `resists`, `immuneTo`, `absorbs`,
  `drops` with a `chance`), keyed by `actorLabelToSlug(label)`, now exported (the key its
  `actors/<key>` picture already used); the core draws them on the pin's card and never sends
  them to the chat (MAP-20). `spoilerProblems` now checks mission section headings and notes, and
  reads a collectible set's and a layout's title as drawn under its own `revealWhen`, and a chip
  under its `when`; a chip takes `revealWhen` too, offered below level 3 only once it holds
  (SPOILERS-26). Name matching (`namesMatcher`, `unseenNames`) folds look-alike apostrophes and
  quotes, so "Kokiri’s Emerald" names "Kokiri's Emerald" (SPOILERS-27). The core also fixes
  0.6.0's gaps: Items' key and token row honours a counter's `revealWhen`, a count of what's kept
  back never counts what isn't read, a pin's held-back context has its own Reveal, and the
  buttons under an AI reply name nothing unseen (SPOILERS-21 to 25). **A plugin using any of the
  new fields requires `@mabelguide/sdk` ^0.7.0**: the schemas are strict, so an older core refuses
  all of the plugin's packs.
- **0.6.0**: one spoiler level per game decides what the core draws of what the player hasn't
  found (the core's `docs/specs/spoilers.md`, design rule 11): a pack says when a thing is safe to
  show with `revealWhen`, now on an item, a checklist entry and its set, a counter, both layout
  kinds, a mission, a walkthrough chapter and step, a pin and a pin rule (a Ref entry had it). A
  pin gains `contextRevealWhen` (its `context`, what a chest holds, held back apart from the pin),
  `area` (the location it is in or leads to: unseen until the player has been there) and
  `storyLayer` (a stretch of the story; a pin rule matches it with `match.storyLayer`, so
  `hiddenWhen` on the pack's live read hides another layer's pins); a pin rule takes
  `revealWhen`, `contextRevealWhen` and `area`. `spoilerView`, `SPOILER_LEVELS`,
  `DEFAULT_SPOILER_LEVEL`, `spoilerKey`, `namesMatcher`, `unseenNames` and `walkthroughReach` are
  the core's rules, exported so a plugin test can ask what a level draws; `spoilerProblems(catalogue)`
  lists always-drawn text (a chip, a title) that names a thing the pack gates, and the template's
  pack test asserts it's empty. `findPinRevealWhen`, `findPinContextRevealWhen`, `findPinArea`
  and `isPinFindable` read a pin's own field, else the first matching rule's. **A plugin using
  any of the new fields requires `@mabelguide/sdk` ^0.6.0**: the schemas are strict, so an older
  core refuses all of the plugin's packs. Setting none of them is fine: a title naming something
  unseen is held back with it.
- **0.5.18**: a catalogue mission gains `where`, `needsText` and `reward` (a sentence or
  tiers), drawn as the labelled lines Where, Needs, Reward across its row and before its
  `detail` (MISSIONS-23). A mission's older `location` is now drawn, as its Where line (it was
  drawn nowhere before); `checkCatalogue` refuses a mission naming both, and blank facts or
  tiers out of order as elsewhere. A Reference entry gains `icon`, an icon id the player's
  assets build, drawn where an `item`'s picture is (its row, its card, its slot; a slot section
  takes it in place of an item) for an entry that isn't a catalogue item; with `item` too, the
  item's picture wins (QUEST-08). **A plugin using any of them requires `@mabelguide/sdk`
  ^0.5.18**: both schemas are strict, so an older core refuses all of the plugin's packs.
- **0.5.17**: a timeline entry (`ui.timelines`) gains `where`, `needsText` and `reward` (a
  sentence or tiers, as on a checklist entry), drawn as the labelled lines Where, Needs, Reward
  under its `when` and before its `detail` (MISSIONS-22). The views schema refuses a blank one,
  tiers whose counts don't rise or repeat, and more than 100 tiers. **A plugin using them
  requires `@mabelguide/sdk` ^0.5.17**: an older core drops the unknown keys, so the reward
  would show nowhere.
- **0.5.16**: an entry's facts on labelled lines wherever it opens, and rewards in tiers. A
  Reference entry, and so an `itemGuide` entry, gains `needsText` (a requirement in words, drawn
  before its `needs` items) and `reward`; an item's details and an opened Ref entry draw `where`,
  needs and `reward` as the labelled lines Where, Needs, Reward, then `uses` and `notes`
  (ITEMS-34, QUEST-07). `reward`, here and on a checklist entry, is a sentence or tiers,
  `[{ count, text }]`, drawn one a line, count first: "10 · A bigger wallet" (ITEMS-35).
  `checkCatalogue` refuses a blank `where`, `needsText`, reward or tier, and tiers whose counts
  don't rise or repeat. A Ref entry's `where` that a pack already gives is drawn as the Where
  line, with nothing to change. **A plugin using `needsText`, a Ref `reward` or tiers requires
  `@mabelguide/sdk` ^0.5.16**: an older core refuses the unknown key or shape, and so all its
  packs.
- **0.5.15**: an optional `reward` on a checklist entry: what getting it gives beyond the thing
  itself. An opened row draws its facts as labelled lines, Where, Needs, Reward, in that order,
  and leaves out a line it has nothing for (ITEMS-32, design rule 10); `checkCatalogue` refuses a
  `where` or `reward` with no words. **A plugin using `reward` requires `@mabelguide/sdk`
  ^0.5.15**: an older core refuses the unknown key, and so all its packs.
- **0.5.14**: three optional fields on a checklist entry: `where` (where it is and how to get it,
  a sentence), `needItems` (catalogue item ids, each shown held or not, as a Ref entry's needs are)
  and `icon` (a picture from the player's assets, greyed until collected). `checkCatalogue` refuses
  an unknown `needItems` id (ITEMS-27, ITEMS-28). **A plugin using them requires
  `@mabelguide/sdk` ^0.5.14**: an older core refuses the unknown keys, and so all its packs.
- **0.5.13**: `repeatedCountWarnings(catalogue)` lists the counts the Inventory tab would show
  twice: a counter in the counter row and a `counters` layout, in two layouts, or a health or
  magic counter (the vitals bar's) in a layout too. `mabel-plugin validate` prints them as
  warnings and still passes (ITEMS-26). Nothing in the contract changes.
- **0.5.12**: two optional additions for an inventory read in part. `GameState.inventoryUnread`
  lists the item ids the decoder doesn't read while it reads the rest (an item no menu confirmed):
  `{ has }` on one reads unknown, its slot "Not tracked" and out of the grid's count, and the AI
  prompt lists it apart as possibly held, rather than "not held"; an id also in
  `inventory` is refused (`findInventoryContradiction`), and the list is bounded like `inventory`.
  A slot grid takes an upgrade chain, `{ chain: ['picto_box', 'deluxe_picto_box'] }`, first to
  last: one slot, counted once, drawn as the latest stage held, the first stage missing when none
  is, and not tracked while a stage that would decide it is unknown (the inventory unread, or a
  later stage in `inventoryUnread`: then the latest stage known held, counted held). `checkCatalogue` refuses a
  chain naming an unknown item, an empty one, and a stage in two slots; `slotItemIds(slot)` lists
  a slot's items. `layoutSlotViews` gives each slot its `status` and `held` (for the count). **A plugin using either needs a
  core built on sdk >= 0.5.12 (require `@mabelguide/sdk` ^0.5.12):** an older core's
  `GameStateSchema` drops `inventoryUnread` (so those items read "not held" again), and its
  catalogue schema refuses a `chain` slot, and with it all of the plugin's packs.
  `mabel-plugin overlap` reads a code file's (`.ts`, `.js`, `.json`) string literals alone,
  each its own (`isCodeFile`), so a notes array or an id beside its name isn't a shared run.
- **0.5.11**: `mabel-plugin overlap` fails when the sources come from fewer than three
  sites (`sourceSites`: a folder under `sources/`, or a file's name up to its first `-`), so a
  guide's facts can be checked against each other.
- **0.5.10**: `yaz0Decode`, Nintendo's Yaz0 decompression (the GameCube's archives, the Zelda
  cartridges' files), for asset code that had carried its own copy. It refuses a block that isn't
  Yaz0, a header shorter than 16 bytes, a size its bytes can't hold, a reference before the start
  and a block that runs short. The contract stays 5.
- **0.5.9**: a build's `verification` may be `shared_save`: runs of saves shared online, the
  GameCube's and the PS3's route (`memory-offsets.md`, "What each verification label means"),
  shown as "shared saves" in the support matrix. The evidence lens checks it against the row.
  New plugins' manifest test also refuses a bracketed note or a bare abbreviation in the
  manifest's `name`. Existing plugin repos get the rules with `yarn plugins:claude --write`; the
  contract stays 5.
- **0.5.8**: the manifest takes `credits` (optional until the next contract): who made what the
  plugin is built on, `[{ name, for, url? }]`, at most 40, shown on its card in Settings → Plugins
  and in About, and an optional `author`. A name, an author and the plugin's own `name` are one
  plain line of at most 80 characters (`for` 160): trimmed, with no control, format (bidi,
  zero-width) or line-break characters. A `url` is https, at most 300 characters, written exactly
  as a browser writes it (`https://github.com/x/y`, a Unicode host in punycode), with no
  credentials, port, `?` or `#`, and names a public site: never an IP address, `localhost`, a
  single-label name or `.local`, `.lan`, `.home.arpa` or `.internal`. A core before 0.5.8
  refuses a manifest with `credits` or `author` (the manifest is strict), so add them once the
  core you test with takes them. New plugins start with `"credits": []`, and the build skill's
  release checklist asks for them.
- **0.5.7**: `memory-offsets.md` and the build skill gain the Freedoom and Terra spikes' lessons:
  check a struct's `sizeof` across every translation unit before trusting a probe, a code anchor
  is not a build id, how to pin a WebAssembly build reproducibly, pause before reading a position
  cheat off the screen, and libdragon's probe flags. Existing plugin repos get them with
  `yarn plugins:claude --write`; no code changes.
- **0.5.6**: new plugins' workflows pin every action to a commit (its tag in a trailing comment),
  give jobs a read-only token (`permissions: contents: read`), check out without keeping the
  token in `.git/config`, and release from two jobs: `build` installs, checks and uploads the
  zip, its `.sha256` and `manifest.json` as an artefact; `publish`, the only job that may write,
  runs no yarn and checks out nothing, and releases those same three files. `.github/dependabot.yml`
  proposes new action commits weekly (security audit L8). An existing plugin repo copies
  `.github/workflows/ci.yml` and `release.yml` (with its own id for `{{id}}`),
  `.github/dependabot.yml` and `plugin/workflow-pins.test.ts` by hand. The contract stays 5.
- **0.5.5**: new plugins' token check covers AI provider keys (OpenAI, OpenRouter, Google, beside
  npm, GitHub and Anthropic): the shapes are `tools/secret-patterns.ere`, which the pre-commit hook
  checks the staged changes against and CI the whole tree, both through `tools/secret-check.sh`
  (security audit L5). An existing plugin repo copies the two files, its hook's
  `sh tools/secret-check.sh staged || exit 1` line, the CI step and `plugin/secret-check.test.ts`
  by hand. The contract stays 5.
- **0.5.4**: `collectReferences` also lists a condition's `flags`, `catalogueFlagRefs(catalogue)`
  gives every flag the catalogue's conditions read, and `hintAgeFlags(age)` names the two flags a
  hint's `age` reads. The core's AI prompt keeps only the flags these name (CHAT-08, security
  audit M4): a flag no condition, registry objective or hint reads no longer reaches chat. The
  contract stays 5.
- **0.5.3**: the state and views are bounded (`STATE_LIMITS`: ids and labels 200 characters,
  lists and records 4,000, a flag set 8 KB, a poll's JSON 512 K characters, views 64 K), and a
  live plugin may read 64 MB of game memory a second (`SANDBOX_LIMITS.readBytesPerSecond`);
  over either it fails loud. The guest's `commandLine` holds each argument's last path segment
  only. The contract stays 5: no call or field changes. Each bound is at least 4x the largest
  value measured from the pinned plugins on 2026-12-13; a plugin checks its own states against
  them before a release (the build skill).
- **0.5.2**: `memory-offsets.md` gives the route every console shares, then one row per console
  (N64, and the PS1's, decided 2026-12-13: a BizHawk TAS replay where TASVideos has a movie,
  attract runs where it hasn't); a console without a row ships nothing above `attract_only`. The
  evidence lens and the skills check labels against the row. Existing plugin repos get it with
  `yarn plugins:claude --write`.
- **0.5.1**: new plugins get an agent entry point (`AGENTS.md`, with `CLAUDE.md` and `GEMINI.md`
  pointing to it), the review lenses and a `review` command in `.claude/`, a "Before every
  release" checklist in the build skill, and `plugin/pin-provenance.test.ts`: every `image`
  build's `sha1` is named in full in its game's README on a line saying where it came from
  (`drive sha1` or `run.json`). An existing plugin repo gets the `.claude/` files and entry points
  from the core's `yarn plugins:claude --write`, and copies the test by hand.
- **0.5.0** (contract 5): every game a plugin's live code reads must list its `builds` (refused at
  install, load and `validate` otherwise, at every contract: no plugin gets carte blanche access).
  Each build says its `kind`: `"program"` (an ELF or PE build id) or `"image"`, a game read inside
  an emulator, with the image's `sha1` (an N64 ROM's in big-endian `.z64` order, a PS1 disc's data
  track); the core hashes the image the emulator loaded and refuses another. `buildPin(build)`
  gives how a build is matched; `PREVIOUS_SDK_API` and `HEADER_ONLY_REFUSED_FROM` named the
  transition. _(Past: a 0.5 core loaded contract-4 plugins, their emulated games read by header only
  with a warning on the card; a core refuses them since #1067.)_ **Rebuild against 0.5.0, set `sdkApi` 5, and add
  `kind` (and `sha1` for images) to every build:** a 0.4 core refuses contract-5 plugins.
  `PluginView` gains `updateNotices`. A memory permission is keyed by its pin too (`@program`, `@image:<sha1>`), so moving a plugin to contract 5 asks the player once.

- **0.4.9**: a nav link may lead to another floor: `toLayer: <layerId>` makes `to` an area of that
  layer's graph (`navs/<layerId>.json`), and `dest`, when given, is where it arrives there (the
  top or foot of the stairs); otherwise the player arrives at the opening's middle. `requires` and
  `requiresLabel` work as on any link ("a small key"). `navGraphProblems(graphs)` lists links to
  an area or floor that isn't there, naming the floor (`navGraphFaults` gives them as data): a
  core on 0.4.9 fails the asset build that wrote them, naming the floor, and routes over none of a
  place's graphs while it lists any, so test the extractor's output with it. **Routing across floors needs
  a core on sdk >= 0.4.9**: an older core drops the key when it writes the graph, so the link reads
  as one to an area on the same floor (a wrong route, not an error). No contract change.
- **0.4.9**: offered folders are game folders only (`homeFolderProblem`, `gameFolderProblem`):
  a game in a Steam library's `steamapps/common`, ChimeraOS content, or `~/Games`, `~/ROMs`,
  `~/roms`, `~/Emulation`, `~/retrodeck`; never the home folder, Steam's settings, keys and
  keyrings, browser profiles, Mabel's own folders or a Wine prefix's `drive_c/users` and
  `drive_c/Program Files…/Steam`. A manifest offering another folder (`~/.var/app/...`,
  `~/Documents`) no longer parses. `judgeFolder` tells a never-readable folder from one merely
  elsewhere; `PluginView` games list `unoffered` folders with why. No contract change.
- **0.4.8**: `getMissionReach(mission, state, ctx)`: `'reached'` (done, failed, open by its
  `availableWhen`, or started by its `progress` or a step), `'ahead'`, or `'unknown'` when it
  declares none of those signs or one isn't read. `location` is no sign (it lasts only while
  there). The core's spoiler level 1 (until 0.6.0 its "Hide quests not reached yet", MISSIONS-21)
  hides only `'ahead'`; give the next mission a sign so it shows. No contract change.
- **0.4.7**: a theme may give item slots their own colours, `slotBg` behind a picture and
  `slotInk` for a name or count on it (**a plugin using them needs a core on sdk >= 0.4.7**: an
  older core refuses the keys; the schema refuses one without the other); unset, a slot is the
  surface with the ink, as before. For a game whose pictures are dark:
  `slotIconContrast(theme, iconLuminance)` measures them against the slot, and the game's own tab
  icons against the bar's chip of that colour (`MIN_ICON_CONTRAST`, 3:1), and `themeProblems` holds `slotInk` and a missing item's greyed
  name (`slotMutedInk`, `SLOT_MUTED_SHARE`) at 4.5:1 on `slotBg` (the core's THEME-08).
- **0.4.6**: `themeProblems` holds the current tab's plate to the core's SHELL-16: 13%
  (`TAB_PLATE_TINT`) of a page frame's `pageTop` (an unset frame is a page) or another frame's
  `trim` over `appBg`, standing 1.08-1.35:1 (`TAB_PLATE_LIFT`) off the bar's `panelBg`
  (`tabPlateLift`). A theme the core's ui:demo refused now fails the plugin's own theme test;
  Doom 64, Donkey Kong 64 and Perfect Dark's themes do (1.03-1.04).
- **0.4.5**: a catalogue may declare `missionSections: [{ section, note }]`, a sentence every
  mission of a section shares, said once under the section's title (**a plugin using it needs a
  core on sdk >= 0.4.5**: an older core refuses the key). A player position read as NaN while a
  game loads is no position (null) rather than a refused reading: the sandbox's guest makes it so
  in a plugin built with 0.4.5, and the core's host does for a plugin built with an older sdk,
  where NaN and Infinity have both become null. Tools for plugin authors besides. Theme checks (`themeProblems`,
  `themesTooClose`, `themeFromSeeds`, contrast, luminance, CIELAB ΔE); fake console memory for
  tests (`fakeN64Memory`, `fakePsxMemory` in `/host`), held to the core's N64 and PS1 readers;
  `isValidAssetOutput` (a mesh checked as GS3D by `meshProblem`), `iconUse` and
  `showsGamePictures`; `checkPluginSupport`. Two author checks are stricter: `validate` reports
  a listed build no source reads, and `support` refuses an `icons` value the packs' pictures
  contradict (and now finds a one-game plugin's README without `--built`). `init` makes the
  folder a git repository with the files staged and the hook on, and the scaffold carries the
  core's rules, a pre-commit hook, a support README, `.env.local.example` and the tests the
  plugin repos learned (themes, manifest, notices, env, machine paths, verify specs, the
  sandbox scans).
- **0.4.4**: a slot grid may be `pick: 'one'`: its slots are choices, one of them current (who's
  playing), so it shows no count, draws the others plain and marks the one held as chosen. **A
  plugin using `pick` needs a core on sdk >= 0.4.4**: an older core refuses the key. The support
  table names a game's counters beside its game icons when it has no item grid (they were
  dropped).
- **0.4.3**: an input location may name the file types it takes (`extensions: ['.z64']`): a
  folder holding none of them (an emulator front-end's placeholder folder) isn't offered while
  another folder holds some. A support block's `icons` may be `rom`: icons decoded from the
  game's own files. **A plugin using `extensions` needs a core on sdk >= 0.4.3**: an older core
  refuses the key, and the plugin doesn't load.
- **0.4.2**: an input location may be `partial`: it builds only some of the game's assets
  (icons from a cartridge where maps need a port's archive), and a build from it keeps
  everything other sources built. Without it, a complete build lists exactly what it built.
  An input location is now strict, like the rest of the manifest: a key the core doesn't know
  is refused, not dropped. **A plugin with a `partial` input needs a core on sdk >= 0.4.2:** an
  0.4.1 core drops the field, treats the source as complete, and a build from it removes the
  maps other sources made.
  A theme's `nav` is no longer read (every game has the one bar: logo, tabs, cog) but is still
  accepted, so 0.4.1 plugins load; `tabTitles` name the tabs. A new plugin scaffold carries the
  acceptance-criteria trace (`plugin/spec-trace.test.ts`, `tools/spec-trace.mjs`): every
  criterion in its `docs/specs/` is named by a test. It also carries `plugin/sandbox-globals.test.ts`, which fails
  on a `TextDecoder` or `TextEncoder` in plugin code: the core's sandbox has neither.
- **0.4.1**: the guide. A reference entry may name its `item`, a `done` condition, a one-line
  `summary` (rows with one open on tap), `needs` (item ids) and a `pinId` / `locationId`; a
  section may have an `intro`. A catalogue may carry a `walkthrough`: chapters of steps (`title`,
  `text`, optional `done`, `needs`, `pinId`, `locationId`), shown at the top of Missions with
  the next step behind a tap. `getReferenceEntryStatus`, `getStepStatus`, `getChapterStatus`
  and `findNextStep` read them (an unread flag is untracked, never "not done");
  `checkCatalogue` refuses unknown items, bad conditions and duplicate step ids in them.
  `mabel-plugin overlap` lists the runs of 6+ words guide text shares with its sources.
  **A plugin using the guide fields needs a core built on sdk >= 0.4.1:** an older core's
  catalogue schema refuses them. A catalogue's `itemGuide` (an item's entry, shown on its
  inventory slot); a reference entry's `where` (a detail's subheading) and `uses` (one bullet
  each); a reference section's `slots: { columns }`, drawn as a grid of its entries' item icons
  as a game's quest screen (every entry then names its `item`). A pack's `theme`: colours for
  the shell's roles (`trim`, `pageTop`, `pageBottom`, `pageRim`, `pageInk`, `cursor`,
  `highlight` among them), a `logo`, `headingFont`, `frame` (`page`, the default, `trimmed` or
  `plain`), `nav` (`plates`, the default, or `tabs`), `tabTitles` and `tabIcons`.
- **0.4.0** (contract 4): the core no longer knows one game's state. `GameState.stats` is gone
  (numbers are `counters`, bits are `flagSets`; a `{ counter }` condition reads only
  `counters`), and so are the pin fields `chestFlag` and `gsFlag`: a pin is collected by its
  `collectedBy` (or `requiresObjective`, or a pack pin rule). A source's `wrapperMayOmitStats`
  is `wrapperMayOmit: { counters?, flagSets?, flagSetPrefixes? }` (a prefix covers sets named
  per scene). A catalogue names its map pins' notes file as `pinNotes: { file }`; the file
  (`PinNotesFileSchema`, for its builder and the core) gives each location's notes by pin id, `{
  locations: { <locationId>: { <pinId>: { name, needs? } } } }`, and `name` is the whole title
  (one in the older shape, or invalid, is shown to the player to rebuild). Extracted maps whose
  pins still carry `chestFlag` or `gsFlag` are reported as built by an older plugin until the
  player rebuilds (`usesRetiredPinFields`); others read as they are. **Rebuild against 0.4.0 and
  set `sdkApi` 4:** a 0.4 core refuses contract-3 plugins, and a 0.3 core refuses contract-4
  ones.
  Also in 0.4.0 (prepared as 0.3.38, never published): a status strip may add `detailShort`, the
  shorthand of its spelled-out `detail`, shown where the strip is under 440 px wide (refused
  without `detail`; an older core drops it and shows `detail`). `readCounterView` says why a
  counter has no view: `unread`, or `malformed` with a reason (a duration that isn't whole
  milliseconds, a percent of a negative max). A counter row's `held` cell reads Yes / No (was
  Yes / —).

`0.3.x` spoke contract 3:

- **0.3.37**: a mission may declare `failed: Condition`; `getMissionStatus` gives `'failed'`
  when `done` is unmet and `failed` met (done wins; either unknown reads unknown), and the
  Missions list shows "Failed". A slot grid's slot may be `{ id, when }`: a slot whose `when`
  is unmet isn't drawn or counted, one whose `when` is unknown is drawn as not tracked and left
  out of the count ("1/1 · 1 not tracked"); `layoutSlotViews` gives the slots to draw, and an
  item may appear once per grid (several levels: `when: { any: [...] }`). **A plugin using
  `failed` or `{ id, when }` slots needs a core built on sdk >= 0.3.37:** an older core's
  catalogue schema refuses them.
- **0.3.36**: a catalogue's `counterRow` declares the Inventory panel's top row of key and
  token counts (the core no longer guesses it from Zelda counter names): `{ kind: 'count',
  counter, label? }` shows a counter in two digits, muted at zero, with the counter's icon, and
  opens the collectible set it totals; `{ kind: 'held', id, label, icon?, held }` shows "Yes" or
  a muted "—" by a condition. A cell the state can't fill is left out. `filterHintGraph` takes
  the manifest's objectives (`objectivesById(manifest)`), so a hint gated on an objective that
  a registry `completedByItems` / `completedByFlags` completes reads it as the Missions panel
  does, and as neither done nor not done while the inventory is unread: a decoder needn't
  report objectives an item decides. Without `objectives`, a hint reads only what the state
  reports, as before; with them, an id they lack is what the state reports, else unknown.
  `GameManifestSchema` refuses locations that complete one objective id differently.
  `mergeLocalAssets` overlays extracted maps on the registry: for an objective id the registry
  declares, the registry's `completedByItems` / `completedByFlags` replace the local ones (an
  empty list is no rule), reported as `staleObjectives` (maps built by an older plugin); local-only
  objectives that disagree leave the registry alone, as `conflicts`. `mergeLocalManifest` returns
  its manifest. Item- and flag-decided objectives read their rule only in a plain run:
  `getObjectiveStatus(obj, state, shuffled)` with `shuffled` meaning items may be shuffled
  (`variantShuffling` isn't `plain`; `objectiveStatusUnder` takes it) gives what the game reports,
  else unknown (it was incomplete). The registry check refuses a `hints.json` gated on an objective its
  `manifest.json` doesn't declare, and `inspectPluginRegistry` returns the checked manifests.
  A `{ byte: { set, index, eq } }` condition tests a whole flag-set byte for equality (one node
  where a fingerprint took up to nine bit nodes); it reads unknown when the set isn't streamed or
  the index is past its end. A pin category's `icon` is one of `PIN_GLYPHS` (`PinGlyphSchema`),
  the glyphs the web draws, so a pack naming one it can't draw fails its contract; a new glyph
  is a core release first. **A plugin that declares `counterRow`, a `byte` condition or a new
  glyph needs a core built on sdk >= 0.3.36:** an older core's catalogue schema refuses them.
- **0.3.35**: `GameState.inventory` is optional: leave it out when the list isn't read (a menu,
  a load), and `{ has }` reads unknown, a slot grid shows its slots "Not tracked" rather than
  missing, and a patch removes it by name. An empty array still means "holds nothing". Chip text
  fills a `format: 'percent'` counter as its card shows it (`{counter:fuel}` → `25%`), not its
  raw value. A plugin that reads `state.inventory` in its own code (`describeState`, a decoder)
  now handles it being absent. **A plugin that leaves `inventory` out needs a core built on sdk
  >= 0.3.35, deployed with it:** an older core's sandbox parses plugin state with
  `GameStateSchema` and rejects the state, and an older web tab rejects a patch with
  `removed: ['inventory']`.
- **0.3.34**: `mabel-plugin build` refuses a type assertion other than `as const` in the
  plugin's own bundled code (not tests, `.d.ts` or `node_modules`), naming file:line.
- **0.3.33**: the Limitations check nests as Markdown does: an item indented as far as its
  parent's text (2 spaces under `- `, as Prettier writes it) is nested, not a top-level bullet
  (0.3.32 read 1-3 spaces as top level and refused 2-space nesting).
- **0.3.32**: the per-game README's `## Known Gaps` section is now `## Limitations`, and the
  support check refuses one with no bullets, a top-level bullet that doesn't start with
  `**Not tracked:**`, `**Not shown:**`, `**Can be wrong:**` or `**Not supported:**`, or those
  labels out of order (the build skill, §7, says what goes under each). `QuickJsGuest` and
  `PluginSandbox` (from `@mabelguide/sdk/host`) take an optional `now: () => number` clock, in
  milliseconds, that their time budgets are kept by, so a test can drive the budget on its own
  clock. Left out, it is `performance.now()`: monotonic, so a step of the wall clock (WSL, NTP)
  can't interrupt a healthy plugin.
- **0.3.27**: \`runInSandbox(code, dir, budgetMs)\` from \`@mabelguide/sdk/build\`, for tests: bundles
  \`code\` and runs it in QuickJS as the core does, so a cost only the sandbox has (a string built
  by \`+=\`) fails a test instead of a player's build.
- **0.3.26**: `Bytes#toString` decodes 8 KiB per call and joins the pieces, since building the
  string a byte at a time was quadratic in QuickJS (a 1 MB string took 147 s). `isCoreInput(name)`
  and `REGISTRY_INPUT_NAME` name the inputs the core adds (the registry manifest, downloads), which
  code reading every picked file must leave out.
- **0.3.25**: `extent` and `append` fold and append by loop; `mabel-plugin build` refuses a
  call whose argument count is an array's length (a spread argument, `.apply`, `Reflect.apply`,
  `Reflect.construct`) unless a `/* spread-ok: <why> */` marker sits directly above its
  statement: the sandbox refuses more than 65535 arguments. The sdk now depends on `typescript` (the check
  parses the plugin's source).
- **0.3.24**: `mabel-plugin addresses` takes `sourceTypes` (`[{ file, types }]`): types a
  decomp declares only in a `.c` file, lifted into the probe at probe time so their `offsetof`
  and `sizeof` can be checked. A declaration inside an `#if` region, or holding a preprocessor
  line, is refused.
- **0.3.22**: plugins may bundle WebAssembly. `mabel-plugin build`
  copies `wasm/*.wasm` into the build and pins each in the manifest's `wasm`; code calls them with
  `wasmModule('<file>.wasm')` (`call`, `read`, `write`, `memoryBytes`). A module may import only
  `env.memory` and, in asset code, the sandbox's `input_read`; the core caps its memory and stops a
  call at the time budget. `InputFile.handle` names an input to `input_read`. The build skill's
  "WebAssembly for hot loops" has the toolchain flags.
- **0.3.19**: no plugin code runs outside the sandbox.
  - `extract` (`afterAssets`, `pythonExtract`) is gone from the contract: the manifest schema is
    strict and refuses it, and `mabel-plugin build` refuses an `extract.ts`;
  - games declare `downloads: [{ id, url, sha256 }]`, fetched by the core and read as the input
    `downloads/<id>`;
  - a `notes` asset output (`{ kind: 'notes', id, json }`, the text of one JSON object), written as
    `notes/<id>.json` for a pack's `localSource`.
- **Earlier 0.3** (version not recorded): `mabel-plugin addresses` takes `statics`,
  file-static variables placed at their object's section base in the ld map plus the offset
  their accessor shows (IDO keeps statics out of the map), each with its `evidence`.
- **0.3.9**: `mabel-plugin addresses` takes `expectSizes` and fails
  when the probe disagrees with a size the decomp states. `verify.json`'s `expect` also checks the inventory (`has`,
  `lacks`, `exactly`), the equipped item (`null` for nothing) and flags; a flag the state doesn't
  report is a mismatch, not false.
- **0.3.8:** `verify.json` `steps` drive an emulator to its moment through Mabel's
  `mabel drive`, with any `emulator` command:
  - `press` once, until a check matches, or taking turns between keys;
  - `waitFor` a check;
  - `waitMs`;
  - `frame`.

  A check is a peeked value or the plugin's own state, and `times` requires that many matching
  reads in a row.

  Also in 0.3.8:
  - `mabel-plugin addresses <spec.json>`: a decomp's addresses, offsets and sizes as a
    TypeScript table that names its sources;
  - `verify.json`'s `ui` screenshots each of the app's tabs (Map, Inventory, Missions, Ref) at a
    phone's width, or the tabs you list;
  - a live plugin that broke a sandbox limit gets a fresh runtime for its next session (at most
    3 times an hour);
  - `new PluginSandbox(quickJs, code, name, { log })` now takes its log in an options object.
    The plugin contract is unchanged.
- **0.3.7:**
  - image outputs carry a `purpose` (atlas, map, icon, actor) and an `encoding` (PNG or WebP);
  - asset extractors can be up to 10 minutes per asset, and run across builder threads;
  - manifest games take `aliases`, and inputs take `subfolders` (a port's `mods/`), named
    relative to the picked folder;
  - offered folders can't be hidden folders except where games live (`~/.var/app`,
    `~/.local/share`, `~/.steam`);
  - `afterAssets` steps replace `pythonExtract` (deprecated; both removed in 0.3.19);
  - `raToGuest` / `guestToRa` translate RetroAchievements' N64 addresses;
  - `mabel-plugin verify`, and the two agent skills in the template;
  - a plugin's sandbox refuses a build none of its sources verified, instead of using the first
    source.

## Named conditions

A catalogue may carry a `conditions` table, and any condition in the catalogue may be
`{ ref: '<name>' }`, so a gate repeated across a pack is written once (NAMEDCOND-01). The table and
the `{ ref }` need sdk 0.35.0 (`minSdk`): an older core
refuses every pack that has either, since it does not know the shape. A pack that uses neither parses
and runs unchanged. The names are resolved once where a catalogue is loaded; a plugin's own test that
runs `evaluate`, `collectReferences` or `unpairedUnprovenGates` over its catalogue passes it through
`resolveNamedConditions` first. A `{ ref }` is refused in a map, navigation or actor-notes file.

A table is also refused if a chain of names is deeper than 16, whatever order the names are used in,
or if a name, or all the uses of names in the catalogue, write out to more than 1,000,000 nodes (each
use counted; the NAMEDCOND-06 cap, well above the biggest pack known). It is a normal load failure.

## Licence

MIT, and so is the template `mabel-plugin init` copies. Mabel itself is under the GNU GPL,
version 3 or later, with a permission for plugins
([PLUGIN-EXCEPTION.md](https://github.com/mabelguide/mabelguide/blob/main/PLUGIN-EXCEPTION.md)): your
plugin may carry any licence you like, a closed one included. Put yours in the repo's `LICENSE`; the
build copies it into the plugin, beside `THIRD_PARTY_LICENSES.txt`, which carries the notices of the
sdk and the packages your bundle holds and must stay with it.
