# The plugin template

What a new plugin repo, scaffolded from `packages/sdk/template`, starts with.

- **TEMPLATE-01** A new plugin repo's README carries, in one row under its title, a CI badge and a
  Release badge, each linking to its own workflow's runs (`mabelguide/mabelguide-<id>`), as the core's
  README does (#179).
- **TEMPLATE-11** A new plugin repo's README carries the core's disclaimer (`docs/credits.md`: unofficial,
  not affiliated, trademarks of their owners, no games, ROMs or copied artwork or audio) and a link
  to that repo's own issues for rights holders (#306).
- **TEMPLATE-12** A new plugin repo has a `LICENSE` file, the sdk's MIT licence, so `package.json`'s
  `"license": "MIT"` is backed by a file (#306). Its author may put any licence in its
  place (`PLUGIN-EXCEPTION.md`).
- **TEMPLATE-13** A new plugin repo's `yarn lint:caps` lints the files git tracks and the new ones it
  doesn't ignore, so a new file's warning is reported before the full check; a file git ignores
  (`private/`) is not linted.
- **TEMPLATE-14** A new plugin repo has a `vitest.config.ts` setting `testTimeout` and `hookTimeout`
  to 30 000 ms, as the core's has since #248, so `yarn test` doesn't fail an ordinary test on
  vitest's 5 s default on a slow runner.
- **TEMPLATE-15** `@mabelguide/sdk/testing` exports `playAsNext`, the walk a plugin's tests use to
  play a pack's walkthrough as the Next step (what Next shows, in order, and each held-back thing a
  step's title names), so the template's next-step test and a pack's own tests import one copy.
  Nothing a plugin's `live.ts` imports from `@mabelguide/sdk` or `@mabelguide/sdk/plugin` reaches it,
  and the template's next-step test carries no copy of the walk.
- **TEMPLATE-16** The core and every new plugin repo carry a test that fails on a tracked file, or a new
  one git doesn't ignore, whose first bytes say image, audio, archive, ROM or PDF (PNG, JPEG, GIF, ICO,
  WebP/WAV/AVI, OGG, FLAC, MP3, ZIP, 7z, gzip, RAR, NES, N64 in all three byte orders), whatever its
  name, unless the path is on the repo's own allowlist, `tools/tracked-binaries.allow.json`, each entry
  with a `why` (#306). The scanner is the core's byte-equal copy; the allow file is not one, so the
  sync never overwrites it: a repo that tracks test archives lists them there, a repo with no such
  file has an empty list, the template ships an empty one, and an entry matching no file fails the
  test.
- **TEMPLATE-17** A new plugin repo runs the core's nightly dependency audit (#225): it has
  `.github/workflows/audit.yml`, the core's, unchanged (nightly and by hand, `contents: read` and
  `issues: write` only, every action pinned to the commit the core pins, no secrets), the
  `tools/audit-issues.mjs` and `tools/audit-sync.mjs` it runs, as the core's copies, and its
  README shows the Audit badge beside the CI and Release badges, linking to its own runs.
- **TEMPLATE-18** `@mabelguide/sdk/testing` exports `playOutOfOrder(catalogue, needed, story?)`. A pack's test lists the
  steps its story can't go on without, each with those that must be done before it, from the game's scripts. It plays
  each one missing in turn, every needed step that doesn't wait for it done and the rest left out, and gives a line for each time
  Next isn't in that step's chapter: held by a chapter that ends on a step the player can leave out, or gone past it
  because the chapter's last step can be done first, or kept by one that waits for it and is told in an earlier chapter. It
  refuses a list that would pass on nothing, as one whose missing step reads done with only the others done. _(the lead session,
  2026-12-30: Castlevania's Next stayed on the Soul of Wolf to the last fight and after it, and A Link to the Past's
  went past the Ice Palace for good)_
- **TEMPLATE-19** `mabel-plugin build` also bundles, for the sandbox, every game folder in the plugin that `live.ts` and
  `assets.ts` don't import yet (a folder with a `pack.ts`, `source.ts`, `assets.ts` or `extractor.ts` they don't reach), and
  throws the result away. What fails the build in a listed game (an argument list as long as an array, a type assertion, a
  Node API) fails it there too, naming the game and every such game at once; nothing of the folder is in the build. _(the lead session,
  2026-12-30: two games in a row, Resident Evil 4 and Metal Gear Solid, held code the sandbox refuses and passed every
  check, for no list named them yet)_
- **TEMPLATE-20** The sdk's `prepack` empties `packages/sdk/lib` before it compiles, so a package holds only files whose
  source exists: a `lib/old.js` left from an earlier build is not in it, and nothing outside `packages/sdk/lib` is
  removed (#1180). _(the lead session, 2026-12-30: 0.58.0 packed from a checkout built before held 534 files, among them
  `lib/plugins-api.js` and `lib/min-sdk.js`, which have no source any more; a fresh checkout held 476)_
- **TEMPLATE-21** `@mabelguide/sdk/testing` exports `unseenRows(catalogue, story?)`: it plays the pack with every item held, then every
  mission and Ref entry done (a done condition that takes an item away wins), and gives a
  line for each Missions or Ref row that the strictest spoiler level (Only what I’ve found) still draws as "Not seen yet", read as the
  Missions and Reference pages read it, through the sdk's own `spoilerView`, `unseenNames`, `missionFacts` and `referenceFacts`. Each
  row is judged in a play of its own, with its own reveal, its section's reveal and its own `done` holding (reveals of different rows
  exclude each other), once for each declared variant, and only where its `when` and its section's are met; a row is named only if
  it is unseen in every play it belongs to. A row titled with the name of a thing not held stays "?" for good unless something else
  reveals it; a name a `revealWhen` or a walkthrough chapter could open is not counted as held back. It throws, naming it, on a condition it can't make hold, and on a
  `story` naming a variant the catalogue lacks, as `playAsNext` does. _(#1188: thirteen Final Fantasy IX side quests would never have
  shown their titles, with every test green)_
- **TEMPLATE-33** `@mabelguide/sdk/testing` exports `liveLabelsHeld(catalogue, samples, { level?, actors? })` (#1411): for each sample state (a name and a
  `GameState`) it holds each live enemy's and person's `label` against the names Ref and the walkthrough keep back in that state (`unseenNames`
  over the catalogue without its items and missions, so a label that shares a word with an item is no give-away; a walkthrough step gated by
  its own `revealWhen`; and, when the plugin gives its actor notes (`actors` of the local file), each enemy's `name` that
  neither its `seenWhen` nor its `namedWhen` opens (QUEST-106), unless the pack says its names are no spoiler, QUEST-10 and QUEST-14), at `level`, the default a new player has. It gives a line for each
  label that names one, naming the sample, the mark and the held-back name. An enemy whose entry opens in the same state is not flagged. It also gives how many live marks it
  looked at and how many states hold a boss, and a sentence that says when it found no live mark, when no state has a boss waiting and when
  no actor notes were given, so an empty list is never read as a pass on nothing. Held by: `plugin-testing/live-labels.test.ts`. _(2027-01-01: a strong enemy stood
  waiting as a room loaded and the Map named him from the first step in while Ref hid the name, three times in unreleased work)_
- **TEMPLATE-22** The template's next-step test asserts `unseenRows` is empty for every pack, so every new plugin repo gets the check,
  and it carries no copy of the play.
- **TEMPLATE-23** A plugin repo's check (`plugin/verification-evidence.test.ts`) fails, naming the game, when a build is labelled
  `shared_save` and the README's Verification section has no paragraph or list entry that names a save with where it was found and its full
  sha1. The sha1 of a build the manifest pins, or one on a line that says `drive sha1`, `drive disc-check` or `run.json`, is the disc's and doesn't
  count. `yarn plugins:claude` brings the file to the existing repos. _(the lead session, 2026-12-31: a README that says "eight shared
  saves" gives nobody the file to load again)_
- **TEMPLATE-24** `@mabelguide/sdk/testing` exports `unreadConditions(catalogue, state, { places?, sharedLayers?, sentElsewhere? })`: a line for each flag,
  counter, flag set (or byte past a set's end), the inventory, the variant and the difficulty that a condition asks and the state doesn't
  say, with the first place that asks and how many more do. `places` are the game's places, whose own conditions (reached, floors, cells,
  pins, things to use, and each flag and item that completes an objective) are asked too, and `sharedLayers` the floors they share;
  what `sentElsewhere` names, an item in `inventoryUnread` and a `revealOnly` gate are left out. The template's live test
  asserts there is none in the state its reader gives, with the registry's places and shared floors, and that the state sends every
  flag set the pack declares: maps built on the player's PC ask those, and no test in the repo has them. _(the lead session, 2026-12-31:
  a pin's `hiddenWhen` on a flag its reader left out drew every Onion of Pikmin twice, with the reader's tests and the pins' tests green)_
- **TEMPLATE-25** A plugin repo's check (`plugin/unlisted-games.test.ts`) runs `checkCatalogue`, `spoilerProblems` and `themeProblems` on every
  folder of `plugin/` with a `pack.ts`, and the repo's `src/` with one, whose pack `live.ts` doesn't list, naming the game. A plugin with packs and
  no such file fails, for nothing was looked at, but for a new one, whose pack is in `live.ts` itself. It leaves `spoilerProblems` to a test of the
  game's own that runs it, where names drawn on purpose are allowed, and says nothing of a theme that isn't there yet; a `pack.ts` that
  exports no pack is told. `yarn plugins:claude` brings the file to the existing repos. _(the lead session, 2026-12-31: Suikoden was built for a
  day with 200 names its text gave away, for the shared tests read only listed games)_
- **TEMPLATE-26** `mabel drive disc-check <disc>`, the command the build skill asks for on a game's first day, says whether a copy is shown to be whole. Its
  last line claims only what was looked at, and it exits 1 when something is wrong or couldn't be checked. It prints neither the disc file's path nor its name.
  A PlayStation disc: each data sector against its own checksum and address, a header lost on the way, the copy's length against the size the disc states and where its
  files end; the first 12 of each fault by number. Sectors of another mode, blank ones after the data, a 2048-byte image, and a copy that is only short, with no
  file past its end, are named as not checked; blank
  sectors, video and sound without a checksum, sound tracks in other files and up to 150 sectors missing after blank ones (which the sums to look up take as blank) are said on a copy that passes.
  It prints the copy's own sha1, called the one to pin only on a copy that passes, and apart from it the data track's sums to look up in a published list: with the optional checksums of
  video and sound empty, with the standard repair codes, and with both. A GameCube image: its size, its sha1, `main.dol`'s sha1, and each file that starts where
  the console can't read (not on a multiple of 4) or ends past the image. `pin-provenance.test.ts` takes `drive disc-check` as a pin's source. _(the lead
  session, 2026-12-31: a damaged disc and a repacked one each held up a finished game, a good one was called unproven for a day, and the first
  version passed a disc with its end missing)_
- **TEMPLATE-27** A plugin repo's check (`plugin/caveats.test.ts`) fails, naming the game, when a game's README (the one its
  `support.json` names, or else its frontmatter's `gameId`, or else its folder's name; READMEs in nested game folders count too) has neither a
  `## Caveats` section with entries before `## Limitations` nor, before `## Limitations`, the one fixed line
  `Every value read was seen on screen.`; when it has both, or an empty `## Caveats`; and when "(untested)", "(not seen)" or "(no run)",
  or a bullet starting "not seen" or "no run" (`- Gold: not seen`), stands in the README outside `## Caveats`
  (HTML comments and code blocks aside, an unclosed one failing the check) on a line that doesn't link to a `## Caveats` that has entries (`#caveats`);
  the same words in a sentence ("there is no run button") are not markers. CRLF READMEs read the same. The template's own README ships `## Caveats` with its one value marked "(untested)", never the fixed line: a person writes that line after looking, so a new game can't claim it unseen-checked. A repo's games that lack it stand on a
  list, `GAMES_WITHOUT_CAVEATS`, in the repo's own `plugin/held-marks.ts` (a companion the sync never writes, so a filled list survives it), which the template ships empty and which only shrinks: a game on it that now
  passes, or whose README is gone, fails the test until it is taken off. `yarn plugins:claude` brings the file to the existing
  repos. _(the lead session, 2026-12-31: a listed game with values nobody had seen and no Caveats was sent back four times in one
  day, and in a copy of Final Fantasy IV every "(untested)" was deleted from the README with no test noticing)_
- **TEMPLATE-28** A plugin repo's check (`plugin/marks-held.test.ts`, with the helper `plugin/marks-held.ts`) fails, naming each one, for every
  walkthrough step, mission, mission step, chest list (a collectible set with a `collectedBy`, or one read from a runtime file, `localSource`,
  which is named "not checkable here" and in `notCheckable`) and Ref or item-guide entry with a `done` of a listed game
  that its name isn't among `HELD_MARKS[<pack id>]` (`plugin/held-marks.ts`: the marks the game's own disc or cartridge test holds, the
  list that test loops over). A name is the mark's kind and id (`step:<chapter>/<step>`, `mission:<id>`, `mission-step:<mission>/<step>`,
  `chest:<set>`, `ref:<section>/<entry>`), so rows that share an id never clear each other. A pack none of whose rows ticks anything passes, and `marksNotHeld` says so in its `said`. A pack
  on `MARKS_NOT_HELD_YET` (in `plugin/held-marks.ts` too, empty in the template, only shrinks) is left out until it passes. The kit can't read a game's scripts,
  so it asks for the proof, not for the marks to be right. _(the lead session, 2026-12-31: Super Mario RPG's story marks were checked
  against the cartridge's scripts and its side quests' weren't: one ticked on entering a town, one a chapter late, and three wrong
  marks passed all 163 tests)_
- **TEMPLATE-29** A plugin's `live.js` holds none of the sdk it never reaches: `@mabelguide/sdk` says which of its files do something on import (`"sideEffects"` lists only `host/wasm-host.ts`, which installs the plugin WebAssembly watchdog and which the sandbox guests import for nothing else, in the sources and in `lib`; every other module the index reaches runs nothing on import beyond building its own values; a test fails on any other bare `import '...'` in the sdk's sources), so a module the plugin's code and the sandbox guest never use is left out of the bundle instead of built inside the sandbox. A plugin's `live.js` of the template (one pack, no catalogue rows) is 256,139 bytes of 387,665 and holds none of the pairing, update or other schemas the guest never touches. The guest's own parses (`SandboxMemoryInfoSchema`, `SandboxInputFilesSchema`, `MonoAnswerSchema`) kept zod and the pack's schemas in it until TEMPLATE-31. _(the lead session, 2026-12-31: Hollow Knight's `live.js` was 490 KB of which 80 KB was the game, every schema built inside the sandbox)_
- **TEMPLATE-30** The plugin build fails, naming the file, the line and the import, when a module of `live.ts`'s bundle takes an sdk schema (a name ending `Schema`, imported or re-exported from `@mabelguide/sdk` as a value, or read off a namespace import of it): the core validates every answer with its own copy, so a schema run in the sandbox is built there for nothing. A type (`import type`, `type` specifier), a function, `zod` for a plugin's own small shape, and `assets.ts` (extraction jobs run in sandboxes of their own) are not refused. Only the plugin's own modules are read, not the sdk's or node_modules.
- **TEMPLATE-31** A plugin that only calls `exposeToHost` bundles with none of zod in it: the guest reads the core's three answers (`SandboxMemoryInfoSchema`, `SandboxInputFilesSchema`, `MonoAnswerSchema`) with readers of its own (`plugin/wire-read.ts`, `mono-answer-read.ts`, `sandbox-answers-read.ts`), each refusing what its schema refuses and returning what it returns (`plugin/guest-reads.test.ts` runs the same rows through both), and what the guest does with a pack (`packToData`, `packViewsFor`, the labels and the view context) is in modules that import types only (`pack/pack-code.ts`, `pack-view-context.ts`), so the guest reaches no schema. A plugin that itself imports zod for its own shapes goes on working; it pays for zod once, which the guest no longer does for it. _(the lead session, 2026-12-31 and 2027-01-01: the guest alone was 253,186 bytes, 128,840 of them zod, in every plugin's live.js)_
- **TEMPLATE-32** The bundle of a plugin that only calls `exposeToHost` has a size cap that only goes down (`GUEST_BUNDLE_MAX_BYTES` in `plugin/sandbox-guest-bundle.test.ts`): 16,654 bytes when the guest held no zod, the sdk's other modules it reaches being `bytes`, `guard`, the pack code and the view context. A test fails on a larger one and names the five biggest inputs.
- **TEMPLATE-34** `mabel-plugin validate`, which a plugin's `yarn run check` runs, refuses a build whose load would come near the app's time limit (8 s of work, PLUGINLOAD-34) on a slow PC:
  more than 250 steps, or a description of more than 4 million letters (`LOAD_LIMITS`, `packages/sdk/src/host/load-cost.ts`). A step is one read of the
  budget's clock, which the sandbox's engine makes after a fixed amount of its own work, so the count is the same on every machine and no
  clock is asked; code that doesn't end is stopped at 2,500. What it doesn't see is one long call of the engine's own: 300 searches of a text of 4 million letters
  take 3.8 s and 4 steps. And a call into a plugin's WebAssembly costs at least one step, however short. It counts what the app loads: the plugin's one file, or
  each game's own file of a plugin by game with the memory the app gives it (GAMECODE-19). Running out of memory is this problem too, and so is failing past 250 steps. A game's own
  file that can't be run is a problem led by the game's id, for no other check runs it. The other checks run as well and stand after it, but for one that
  only says the load was interrupted or out of memory. A build
  within the limits has its numbers printed, with the game of the most letters. The 14 plugins released on 2027-01-01 pass, the heaviest at
  185 steps and 3.3 million letters (the table: #1249). _(2027-01-01, #1249, carried over from #1083: a Super Nintendo branch went from 142 steps to 729
  with fewer letters than the PlayStation plugin has, was stopped twice on a busy laptop, and no check said so)_
- **TEMPLATE-35** That refusal names the game with the most letters as the likeliest cause and says how many of them are conditions written again, the worst of those, how long it
  is, how often it stands and where first, and that a condition many rows use is written once by name in the catalogue's `conditions`. Where few
  are repeated it says to look for a search or a table made anew for each row when the steps are over, and that there is too much data in one file when only the
  letters are. In a plugin by game it names the game whose file it is, and says that the others aren't touched (#1249).
- **TEMPLATE-38** (#1426) `@mabelguide/sdk/testing` exports `rowsNamingUnseen(catalogue, samples, { level? })`: for each sample state (a name, a
  `GameState` and, as the plugin knows them, the names of `unvisitedAreas`) it names each where-row of a Ref entry that the screen draws in
  that state (its `revealWhen` met or absent, in a section and entry whose `when` is not unmet) and that the chat would leave out, because its
  text (`<label>: <detail>`) names something `unseenNames` holds back at `level`, the default a new player has: a place not visited, or an item,
  mission, chapter or entry not yet told. One line for each, naming the sample, the entry, the row and the held-back name. It also gives how
  many drawn rows it looked at and a sentence that says when it found none, so an empty list is never read as a pass on nothing. Held by:
  `plugin-testing/rows-naming-unseen.test.ts`. _(#1426: a pack opened Secret of Mana's shop rows by a story step and named places the player
  had not been to; the screen drew them and the chat held them back)_
  A row of an entry the level still draws as a "?" is not drawn, so it isn't looked at; a catalogue's `{ ref }`s are written out first; and a
  sample may give `visitedAreas`, whose longer names excuse a held-back name inside them (SPOILERS-87), and whose own names excuse a held-back
  name that is equal to one (a chapter named for a place already visited: The Wind Waker's Tower of the Gods). `rowsNamingUnseen` takes
  `allowedNames` too, as TEMPLATE-39 does. _(the lead session's review of #1593, 2027-01-02)_
- **TEMPLATE-39** (#1426) `@mabelguide/sdk/testing` exports `labelsNamingUnseen(catalogue, samples, { level?, allowedNames? })`, the sister of
  TEMPLATE-38 over the same samples: it names each choice above a list in Ref (the list of enemies and a section's own) and each tab of Ref that the app
  draws in that state and whose label names something held back in it. A Ref entry counts by its title before the comma too ("Orrin, the twin" is
  Orrin). `allowedNames` are the names the game's manual or opening gives. It says how many labels it looked at, and when there were none. The
  template asks it of every listed pack (`next-step.test.ts`) and every game not listed yet (`unlisted-games.test.ts`, unless a test of the game's
  own does). _(the lead session, 2027-01-02: two choices of Final Fantasy VII named a town long before it is reached)_
- **TEMPLATE-40** (#1426) `@mabelguide/sdk/testing` exports `storySamples(catalogue, places?)`, sample states for a pack with no saves to hand: the
  walkthrough played as Next shows it, one state before each step, in the step's place, with what being there marks (the place's `reachedWhen` and its
  choice's `revealWhen`, where that is one flag or bit). `places` are the registry's locations: one is visited once a step stood in it or its
  `reachedWhen` holds; with none, once the choice that is its whole name is offered. Each declared variant is played; a third argument `story`
  (a variant, or a `{ ref }` to one of the catalogue's) is played in their place, as `playAsNext` takes it. A step that stays next is refused, since nothing after it would be looked at;
  so is a walkthrough with steps of which none is there (it waits for a story), and a choice that stands for a place `places` has no name for: nothing
  then could be held against a place not visited. The template's test gives a pack's own place names in `PLACES_GIVEN` and the names a label may say
  in `ALLOWED_NAMES` (empty; a reason beside each), by pack id. _(the lead session's review of #1593, 2027-01-02: a check over Final Fantasy VII passed
  with its two old labels put back, and Pikmin's 183 steps gave no state)_
- **TEMPLATE-56** (#1647, #1651) `labelsNamingUnseen` lets a choice say the area it opens at, and no other: a held-back name equal to the name of a
  place its own `revealWhen` opens at (`{ at }`) is left out of the label's check, with typographic quotes and a leading article read as the plain
  ones (`Pirates’ Fortress`, `The village`). The choice is offered only once the player has been at that place, so the area is reached by construction
  (2 Ship's "Snowhead Mountains"). A place the choice merely stands for (`locationId`, `locationIds`) is not let off: a label shown before its area is
  reached stays caught, and once the sample has been to the area its name is no held name at all (SPOILERS-86), so nothing is left to excuse. A choice
  that names another area still unseen is found ("Arl to Besk" standing for Arl), and so is a third name beside its own. Each sample carries the places'
  names as `areaNames`, which `storySamples` fills. It answers the false alarms of #1647 that the reveal of an area explains (2 Ship 16); the lead's
  ruling on #1651 keeps the rest (Demon's Souls' "Tutorial, part 1", Resident Evil 4's "The village", Super Mario Sunshine's "Delfino Plaza") as
  hits, to be mended in the packs. Held by: `labels-naming-unseen.test.ts`, `story-samples.test.ts`.
  _(#1647; the lead, 2027-01-02, and on #1651)_
- **TEMPLATE-57** (#1647) A tab of Ref whose title is only a heading (a section of the missions, held back until its own gate) is not a leak for its
  title: the tab and the heading are one topic ("Best weapons"). A title of a thing (a Ref entry, an item, a mission, a chapter) is never excused,
  nor a heading that a longer tab title merely contains. It answers the 127 of Final Fantasy VII. Held by: `labels-naming-unseen.test.ts`.
  _(#1647)_
- **TEMPLATE-58** (#1647) `labelsNamingUnseen` says which drawn choices stand for no place: `unplaced`, each as `choice <list>/<filter>/<choice> "<label>"`,
  once across the samples. A town such a label names is held against only if the places give it (the sample's `unvisitedAreas`), so a pack's choices with no
  place id ("Kalm to Junon") are told, not passed over: the template's test prints them in one warning for the pack, and the plugin gives the towns in
  `PLACES_GIVEN` with a `reachedWhen` each. Held by: `labels-naming-unseen.test.ts`. _(#1647)_
- **TEMPLATE-59** (#1647) The template's `next-step.test.ts` takes `STORY` (pack id to the story its walkthrough waits for) beside `PLACES_GIVEN`, whose places may say
  `reachedWhen`, so a repo with a pack like Pikmin's does not edit a copied file; a pack with no entry is played as it is. Held by: `template-labels.test.ts`.
  _(#1647)_
- **TEMPLATE-62** (#1647, #1651) `storySamples` begins with a brand-new game: its first state is before any step is done (counters at their start,
  nothing held), with the player in the first step's place and nothing visited but that place and what the game marks there. A choice that
  stands for that place and for a later one, and names the later one ("Delfino Plaza" over the airstrip, "The village" over the forest road), is
  judged in it and caught there, and in no later state once the later place is reached. This is the state the walk's first step gives (TEMPLATE-40),
  held here by name. A game that starts in a place its first step is not in (Demon's Souls' tutorial-1, before the first step's tutorial-2) is not
  seen: no registry says where a new game starts. Held by: `story-samples.test.ts`. _(the lead, #1647)_
- **TEMPLATE-37** (#1513) The template's `ci.yml` and `release.yml` run on Node 24, as its `audit.yml` does: a plugin's own check
  and release ran on Node 22, older than the 22.19 the core needs to open a plugin.
