# Tests

Read before you write the plugin's tests.

## 6. Tests

- **Decoders:** fixture snapshot in, expected `GameState` out, including menus, no save, and edge
  values.
- **Conditions:** table tests, one row per branch.
- **The sandbox bundle:** the template's test runs the built `live.js` in the core's sandbox. Keep
  it, and keep an extraction test in the core's asset sandbox on files the test writes
  (`plugin/assets.sandbox.test.ts`, the example's): vitest's Node has `TextDecoder` and fast
  spreads the sandbox doesn't, nor has it `Intl`: `toLocaleString` loses a number's comma there. Name no export `then`: it breaks the module's import. `sandbox-globals.test.ts` follows the imports out of `live.ts`
  and `assets.ts`, so a helper file can't hide a `TextDecoder`.
- **A source's reads, without a console:** `fakeN64Memory` / `fakePsxMemory` from
  `@mabelguide/sdk/host` give a `GameMemory` over an 8 MB (or 4 MB) big-endian RDRAM or a 2 MB
  little-endian PS1 RAM, addressed as the core's readers address it (KSEG0, KSEG1,
  sign-extended), throwing on a write outside it. Write the fields your decoder reads with
  `write(address, size, value)` / `writeFloat`, then run the source. The core holds the fakes to
  its real readers' bounds; don't hand-roll a `GameMemory` that masks a null pointer into RAM.
- **Ports of existing tools:** compare against the original's real output with **the same library
  versions** that made it. A newer Pillow or numpy changes pixels on its own.
- **Every bug fix gets a test that fails without the fix.** Break the code, watch it fail, restore.
- **Acceptance criteria:** what the maintainer asks of this game (a floor's name, a song's colour,
  a count) goes in `docs/specs/<area>.md` as `- **AREA-NN** one checkable promise` (the prefix is a
  capital letter, then capitals or digits: `RE4-01`), before it's built, and the test that holds it names the id in its title (`it('BOTTLES-02: …')`).
  `plugin/spec-trace.test.ts` (the core's, unchanged) fails on a criterion no test names.
  Measure a claim on the disc before it becomes a criterion: "a portal's two sides line up" wasn't always so (2026-12-30).
  After a fetch, take an id free on every open branch, not only yours
  (`git grep -hoE 'AREA-[0-9]+' $(git for-each-ref --format='%(refname)' refs/heads refs/remotes) -- docs/specs | sort -u`):
  three branches took MM-64 and MM-65 between them in one day, and the test sees a clash only once they
  are joined (2026-12-25).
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
  fixtures, and a Flower Saver spot that shipped in mabelguide-n64 0.99.0).
- **Tests against the player's own files** run only when one is given
  (`describe.runIf(process.env.MK64_ROM)`), read it in `beforeAll` (a describe body runs at
  collection even when skipped, and a missing file fails the whole file), and pin live facts:
  positions read in a real race must land on the decoded floors.
  The normal check skips them, so a change to what an extractor lists or outputs runs them with
  the ROMs set (one variable per game) before it's committed; a build from the ROM isn't a
  substitute. A new worktree has no `.env.local`: load the main checkout's, and read the run's "skipped" count,
  or a disc test that never ran looks like a pass (2026-12-27). On 2026-12-11 five ROM-gated tests had failed since that day's icons: four still
  counted only the maps, and one searched a `.v64` dump's raw bytes. Search the game's bytes as
  `readRom` hands them back (big-endian), never the file as read from disk.
- **A gated test that allows "a few missing" hides a real loss:** assert why each one is left out
  (mabelguide-ps3, 2026-12-23).
- **A New Game as well as late saves:** a loaded save carries flag bits a New Game never shows, so
  a decoder tested on late saves alone can misread the start (mabelguide-ps1, 2026-12-23).
- **Get an independent review** of a decoder against the decomp's source (the
  `review-correctness` lens, or a fresh agent given the code and the decomp's paths, not your
  conclusions). On Mario Kart 64 it found three real bugs the renders didn't show.

## Pitfalls seen in real plugins: Tests

- **A check that watches some of what the plugin reads is tied to the list of all of it.** Its test takes
  the list from the manifest and compares the ids themselves, so one left out fails. Try it with a made-up
  third: a test that mapped ids to two folders passed without it. Why: the daily check for new releases
  named Ship of Harkinian alone, and nobody was told of 2 Ship 5.0.1 (2026-12-26).
- **Run the plugin's whole check before calling a release ready,** not only the game's own tests: the pad
  list and the README's table are checked elsewhere, and stopped one release three times (2026-12-26).
- **An address tested only against its own constant is not tested.** A fake memory written at
  `A.bossesBeaten` and read at `A.bossesBeaten` passes with any number there: Kirby 64's boss
  byte moved by one and every test stayed green. Where the decomp has only asm for the function
  that reads it, read the function's instructions from the ROM in a gated test, or write the
  fake at the literal address or at a base plus an offset from another source. A test on a run's
  dumps likewise writes out the save's offsets, not the pack's constants. And a mutant that
  dies on an import or type error proved nothing: read which assertion failed
  (mabelguide-n64#3, 2026-12-23).
- **Run the tests that need a disc or a dump by hand before committing a change to what they cover,** pins and labels
  above all, and before a release: `yarn run check` skips them, and a check on the gaming PC (`--remote`) has no such
  files. Three failed unseen for six releases, and ten Next marks failed one for days (2026-12-28).
  - **After a change to code that games share, run every one of those games' tests,** each with its own files: drawing code moved
    out of Silent Hill passed a green check with Silent Hill's own tests skipped (2026-12-30).
  - "It draws as before" is a hash of every output of each game, old code against new, with each object's keys sorted: in
    another order, all 703 of one game's places "differed" (2026-12-30).
  - Every variable a test skips without is named in `.env.local.example` (`env-example.test.ts` holds it), so the "skipped"
    count can be brought to 0. A `.githooks/pre-push` can run them, as mabelguide-idtech1's does. mabelguide-shipofharkinian's
    archive runs also need `SOH_SOURCE` and `TWOSHIP_SOURCE`.
- **A fallback in an extractor is listed by the disc test, and the list is empty.** Eleven of The Wind
  Waker's Next pins stood in the middle of their island because the real spot was looked for under a
  wrong name, and every hand-made test passed: the made-up disc uses the names the code does (2026-12-27).
- **A gated test opens its disc or archive inside the test, never while the file loads,** and is run
  once without it before the commit: one that read its archive at the top of the file failed wherever
  there is none, CI included (Zelda 0.8.41, 2026-12-27).
- **The core's demo opens the pages of a few games only,** so its pass says nothing of yours: draw your own from real
  saves, on a phone and an iPad, after the last change to what they show (2026-12-29).
- **Run `yarn build` before taking pictures or handing back, and look at its exit:** the typecheck and every test pass on
  code the build refuses (a spread in a call's arguments: write `{ any: [...x] }`), and a failed build leaves yesterday's pictures
  looking like new ones (2026-12-30).
- **A test that takes what it expects from the table it checks holds only the mapping.** Swapping
  two rows' events passed every ungated test. Keep a second literal copy of a hand-made table.
  A table transcribed from a source is tested row by row against it, never by a total
  (2026-12-23), and the expected rows come from the game's own table: four of the Bombers'
  Notebook's hours were wrong and their test agreed (mabelguide-shipofharkinian MM-51).
- **A test that sets a flag itself can't show the game ever sets it.** Find what sets each flag in
  the decomp, not its name: Majora's Mask names one for entering the moon and nothing sets it, so
  the last quest could never tick (MM-53, 2026-12-25).
- **Put an item in a test save only where the game puts it.** A test with every item code in the
  inventory slots hid that the Fierce Deity's sword, only ever on the B button, never showed (2026-12-25).
- **A test on real files looks its own way,** not through the code's helpers: one that asked the code's
  own grid passed on the fault, as slivers narrower than a cell were missing from both
  (mabelguide-shipofharkinian `8705d81`, 2026-12-25).
- **When a fix makes an old test fail, ask first what the test protects.** One was loosened as "out of
  date" when it was right: Next prints a step's title whatever its `revealWhen` (2026-12-25).
- **That an entry has a `revealWhen` proves nothing.** Evaluate it in the state just before, and
  expect it unmet.
- **A headless recipe presses one button at a time.** Anything needing two at once (Wind Waker's
  arrow types: R while Y holds the bow drawn) can't be done; and a second Z over RetroArch's
  network pad never swung Wind Waker's Deku Leaf (four runs), so its magic stayed without a
  change. Pick a change one press makes (a bomb on X), or a save beside the pickup; and to move
  Link somewhere, give the stick seconds, not presses: 8 s of `Stick Up` from a save's spot
  carried him through a doorway into the next stage (runs ww17, ww20).

- **A registry test comparing files one by one compares the folder listings first**, both ways,
  or a writer that stops writing a file passes with nothing checked.
- **Write a different value at each address in a poll test.** Bomberman Hero's poll test wrote 3
  to both bombs and fire, so a swap of the two in `readRaw` still passed. Take a snapshot where
  the fields differ (frame 15000 had bombs 4 and fire 3 on the HUD).
- **ROM-gated tests assert structure, not ROM counts or ids.** "Which spawns have no floor" or
  "216 maps have files" read from the ROM are derived data; instead assert bounds and shapes,
  such as the unreadable map ids forming one run at the end (DK64 review).
- **Text a pack draws is read by the core's checks: grep the core for the old text before
  releasing a change to it.** A pin's title, a label or a done word can be what a core check
  matches (`tools/ui-check-demo*.mjs`, `tests/`), so a plugin release that changes it can turn
  the core red where the plugin's own check never looks. Before the release,
  `git -C <core> grep -n '<old text>' -- tools tests` and fix what reads it in the same work.
  `yarn release-plugins` runs `ui:demo`, but not the Demo page workflow's checks (its attract
  reels, DEMO-42 and the like), which run only on the core's `main`; `doom-engine.md` says how to try them
  first. Why: idtech1 0.10.8's
  "Collected" (#167) passed its release, then the Demo page failed DEMO-42, whose check stripped
  only " (Opened|Done)" from a pin's title, so a taken pin's key changed and never read done.
- **Keep exploration tests out of a shared tree.** A `*.scratch.test.ts` broke another agent's
  check: explore from the scratchpad.
- **A field in the wrong place compiles and vanishes.** TypeScript's excess-property check
  doesn't look inside a conditional spread (`...(x ? { roomId } : {})`), and the daemon's schema
  drops unknown keys, so a room put beside `position` instead of inside it never arrives (Quest
  64's first route caught it; its unit test checked the same wrong place). Write state fields
  directly, and let a route's `expect` check what the daemon actually sends.
- **Pin known-undrawn maps in the projection test** by name rather than loosening the bound, so a
  new failure still names its map (2026-12-05).
- **Env-var names for ROM-gated tests are per game:** `BH_ROM` was taken by Body Harvest when
  Bomberman Hero needed one (2026-12-05).
- **A mutation never uses an empty replacement.** Reverting it matches the empty string at offset
  0 and corrupts the file. Replace with a comment, and byte-compare with a backup afterwards
  (2026-12-05).
- **A check names the statuses it means**, not `!== 'open'`: sdk 0.3.15 refused `puzzle_panel`
  maps that way (2026-12-05).
- **Expected pixels in tests follow the port's rounding.** A Python-faithful port rounds half to
  even (401.25 → 401.2): write the expected numbers out rather than computing them with
  `Math.round` (2026-12-05).
- **A script that breaks the code to prove a test stops on a red start, on a text it can't find and on a run with no test count.** A test that already fails
  "catches" everything, and so does a file that fails to load; a run from the wrong folder catches nothing. Give it a long test timeout, a way to stop one
  case, and the folder to itself: a disc test or a probe beside it reads the broken code. Run it again after the last fix. At least six games have made one
  of these slips (by 2026-12-31).
- **A proof that some things have a property is run over all of them, and the answer for each is written out.** "She can finish without
  these four bosses" passed for the four, and would have passed for a fifth nobody can skip; a way out walked backwards had made part of
  it empty. Name each one that passes and isn't on the list, with why (Super Metroid, 2026-12-31).
- **`describe.skipIf` and `describe.runIf(false)` still run the describe's body.** Open the disc, the run or the save inside each test, or a
  fresh clone and CI fail before the skip applies. Run a gated file once with its variables unset (Pikmin 2, Final Fantasy VIII, 2026-12-31).
- **Round as the published data did.** Means of integer corners land exactly on .x5; JavaScript's
  `Math.round` goes up where Python's `round` goes to even, and 4 of 189 exit pins moved by 0.1.
- **A test that fails only under load: keep its numbers, and ask what wrong input gives exactly
  them.** Save the failing log (`> log 2>&1`), not a grep of it. Make the assertion print the
  values it compared (the frame, the affine), not just `false`. Then work out which single slip
  would produce those exact numbers. Conker's spawn test failed twice in full runs and once in
  about 140 runs of its file, never on a rerun of its seed. All three were square frames, the x
  range taken from the z range: that pinned the fault to the frame's x extent, where reruns had
  found nothing, and the test now prints what tells the framing from its input. To repeat a run
  "under load" on the shared machine, use `--sequence.shuffle` and loops of the one file, not busy
  loops. Other agents wait for the load to drop before they commit (2026-12-07).
- **Check the game's code by what it does, not by its words.** A gated test that compares
  instruction words commits the game's code. Decode instead (mabelguide-n64's shared `plugin/mips.ts`): assert the
  instruction and its immediate (`slti` 200), and for a jump table, follow each target and assert
  the globals it loads and stores, what it adds and which routine it calls, comparing cases with
  each other (the extra-life case calls the routine the gem case calls for a life) rather than
  pinning their addresses. A walk in address order stops at the first `b`; pass the arms of an
  if/else on purpose.
- **Gated tests over several runs:** pass the run folders in one env var split by
  `path.delimiter`, in a fixed order, and assert each folder's snapshot count, so a missing or
  short run fails rather than passing on fewer frames (mabelguide-n64, 2026-12-07).
- **A gated test pairs things the way the core does.** A disc test that paired each
  `render.<place>` with a `map.<place>` asset by name failed once a shared sea asset built the
  sectors' layers ("A layer several locations share is built by one asset", above): the core
  pairs layers by id across every asset's places, so the test failed for no real fault in the
  maps. Find the partner where the core finds it (by layer id, in whichever asset builds it),
  not by a naming habit (mabelguide-gamecube `9ed7514`, 2026-12-16).
- **Make up test values from scratch, never from a dump you just read.** A value typed in right
  after reading a disc dump tends to be the dump's, which commits game data in a test: a review
  found a start position copied this way (mabelguide-xbox360 0.2.17, 2026-12-22). Then check it: take all the disc's texts and
  all the pins' spots and look for them in the game's folder. That takes seconds, and a table read off the disc once stood under a
  decompilation's credit (Super Mario Sunshine, 2026-12-30).
- **Run all of `plugin/`, not only the game's folder:** `plugin/live.test.ts` lists every counter
  (mabelguide-ps3 0.2.12, 2026-12-23), and builds the asset code, where the bundler refuses what the
  focused tests pass (a spread argument, `Math.max(...xs)`; 2026-12-26).
- **An expected value read off the game's own menu or notebook is a claim:** check it in the code that
  acts on it. Sakon's hour in Majora's Mask was settled by his actor (2026-12-26).
- **Look at the whole page in a picture, not only the new block.** World Tendency's picture also
  showed hundreds of weapon cards and two counters drawn twice, and the report didn't mention
  them (2026-12-23).
- **Fixtures built from the decoder's own address constants can't catch a wrong offset:** add one test
  with literal offsets. Fixtures need several of everything, or "reads only the first" passes; a
  distance test needs a row per axis, up and down included (2026-12-23).
- **A test over a run checks that the run finished,** or a replay that lost its way passes. Compare
  with the game's own totals, and note when a menu shows only its first page.
- **"Another X near here" needs the case where the only X near is the thing itself,** and "leads to
  another floor" the case that lands on the same floor. A pit beside its own start read "Way through",
  and the test asked for that (mabelguide-shipofharkinian, 2026-12-25).
- **When one game's lists learn to step back, hold its sister to the same test.** In a randomizer
  Ocarina's lists stopped naming places and Majora's went on, one saying 0/15 under a card's 15/15.
  Open the sheet behind each card: the two disagreed only after a tap (2026-12-25).
- **Compare a game's lists by id, not name:** Castlevania has two enemies called "Minotaur".
- **A longer label can pass every test and still break a line.** Look at it on a phone with the game's
  longest place name (Castlevania's strip, 2026-12-25).
- **Try a rule that places labels on a real map's boxes.** On made-up ones it named more areas; on two
  real castles it named none more (2026-12-26). A threshold on distances is measured there too.
- **A bound that mirrors another check gets a test at exactly the limit,** and one past it (2026-12-26).
- **Entries that stand in for each other through `when` are all drawn when their condition can't be
  read.** Test every section and list with no state, a state without the flag, and the title screen: no
  two drawn rows share a title. Zelda listed every medallion twice, and Castlevania 13 shields three
  times (2026-12-26). In Ref, use one entry whose rows have a `revealWhen` each.
- **Run the pack's own source on every screen with no save** (boot, title, loading, a movie, game over; the title after a game and after
  a demo too, for it can keep the last one's values) and
  hold each `revealWhen` and enemy `seenWhen` against a new game's: none may be open there that a new game
  keeps shut. An unknown `seenWhen` was once drawn by name, so Chrono Trigger and Castlevania named every boss on
  the title screen, with every test on real saves passing (2026-12-29); the app now names an enemy below
  Everything only once its `seenWhen` is met (QUEST-10), but the source still must not call one met there. mabelguide-ps1's
  `plugin/nothing-read.test.ts` is one to copy; it fails on a game added without its screens. "Not at the
  menus" isn't enough where such a screen reports a real place: there the source sends the record empty.
- **A second playable character gets a pass over every tab.** Castlevania hands Richter every relic in
  memory, so Relics read as complete and Next sent him into Alucard's story (2026-12-26).
- **"The last snapshot" of a run may hold no save:** take the last one in play, and pass over a run that
  never leaves the title (2026-12-26).
- **Count the walkthrough's steps that name a pin.** The Map can only ring Next where a step has one: 50
  of the two Zeldas' 128 did. A step without one is on the test's list, with its reason (2026-12-26).
  That list goes stale: try each step on it against the pins the map has now. Nine of Castlevania's
  already had one to name (2026-12-26).
- **One picture in a wrong colour: draw every picture with the general fix and compare.** The Bombers'
  white caps had one cause with 75 other Zelda pictures; it took seconds to see (2026-12-26).
- **A step's place is one the game can be in while the step is Next, and its pin stands there then.** "The pin is on some map" proves
  nothing: one episode goes straight to another place, some walks are another character's, and "Leave by the south gate" named a
  statue in the swamp beyond it (Super Mario Sunshine, Paper Mario, 2026-12-31). Write the game's own choice of place as a small model in
  the test, apart from the guide, and ask it at each step. A person's pin has the live person's label, or both are drawn.
- **A promise about "every" gets a sweep over every one.** Four chosen scenes kept their names under the
  Next ring; a script over all 46 steps found a goal that lost its own (2026-12-26).
- **A made-up spawn or flag in a test is packed as the game's file packs it.** Tests that gave a hole its
  plain number passed while no hole of the real game was named: its archive keeps the turn above seven
  other bits. Run new marks on the real archive before calling them done (2026-12-26), and a guard that rests
  on a list on the player's own file before it ships: a made-up file holds only what the list has (2026-12-27).
- **A player's position in a test stands on drawn ground,** or it proves a place no player can be in
  (Demon's Souls, 2026-12-27).
- **A tracked test names no guide:** a count and the game's own function are evidence enough (2026-12-27).
- **vitest's JSON reporter writes a `.vitest/` folder in the repo:** delete it before you commit (2026-12-27).
- **Run `yarn support` with the tests, and `yarn support --write` after moving to a new sdk or editing a
  README:** 2,300 tests passed while the README named a page that had been removed, and a new sdk's
  wording stopped a release at its last step (2026-12-26). `yarn build` comes first, and never `mabel-plugin support plugin --write`:
  the check reads the built plugin, whose rows come in another order (2027-01-01).
- **A support line that holds for all but one is half,** in every game: "every enemy has a picture" with one missing (2027-01-01).
- **Try a mark or a name at the normal spoiler level, on an early save,** not only at "everything": the
  ring round Next passed every test there and was missing on three of six real saves (2026-12-26).
- **A test that skips something lists what it skipped.** One left out every place ending in `_lair`, and with them a throne room whose label still named its
  king; one that passed over whatever is held back passed over every spoiler: read each row at the very count that opens it (2026-12-31).
- **`evaluate` answers `met`, `unmet` or `unknown`, never true or false,** so `=== true` holds nothing. A test that something is absent first finds something
  present (Spyro the Dragon, 2026-12-31).
- **Hold the pack's JSON under a named size in a test.** An entry per pickup took one pack from 314 to
  1,313 KB, which a phone reads at every wake, and no check saw it (2026-12-26).
- **A sweep over cards tests the reveals, not the words:** assert each number, each text and each "any of
  these" with two places apart; swapping them had left every test green (2026-12-26).
- **Check an order of steps against how each place is reached,** not only against what a source lists: three
  masks "in any order" would have left a player stuck, for each opens the way to the next (2026-12-26).
- **Look at every step's picture on one sheet, open one trail step per layout, and try the longest text:**
  unreadable words, a faceless giant and a button off a phone's edge passed every test (2026-12-26).
- **A release step is tried in a fresh clone with a plain `yarn install`.** GitHub has no `node_modules`
  there, so a script that imports a package runs as `yarn node`, not `node` (2026-12-26).
- **Contrast is measured on the game's own theme, a width in Safari's engine too:** text that passed on
  the plain theme was unreadable on Castlevania's (2026-12-26).
- **Measure again after the last edit, before a commit says "measured",** and read the diff after a `sed`:
  one that matches nothing says nothing, and the check then passes on the old code (2026-12-27).
- **`support.json` says how many of how many, and names what is missing.** A game moves to the full list of 97
  (`docs/specs/game-support.md` (in the core repo)) in the next work done on it, and its gaps are the work list.
  `mabel-plugin open-list plugin --built dist/<id> --maps <folder> --all` gives the numbers and names, on freshly built
  maps; add `featureList: 2` once every id is answered, then hold it with `mabel-plugin support` and the same folders. A
  number typed by hand is stale the day work lands. **A "yes" starts at 80%, so read its `count.missing` too:** a bare one
  hid five of Metroid Prime's 72 enemies with no picture (2027-01-01). The new score is not published until the
  maintainer has seen every game's before and after.
- **A search or count that finds none is run once on something it must find.** Shared pin ids were counted per
  file; every place is in one file, so it said none, and 191 of Ocarina's 495 were shared (2026-12-27).
- **A new link from one page to another is tapped on a real save, from several places.** A list that starts on
  the player's own area hid the enemy a chip pointed to, and every unit test had passed (2026-12-27).
- **No mark a row's "Show on map" opens is one the same state ticks as done,** and the row's words say what is
  there. A fountain's button opened a finished Owl Statue the row never mentioned (2026-12-27).
- **A row's words name what its button shows, or describe it.** Test it: a word of the pin's name stands in the
  row's text, with a short table for people the row only describes (2026-12-27).
- **A step with no `done` is never ticked, and Next walks past it.** Each such step says why it has none: "Sink to
  the temple" stayed open for the rest of the game (2026-12-27).
- **A quest's button never goes to a step's `goal` pin:** the Map draws one only while Next is that step. Give
  the quest a plain pin at the spot, and test that it is drawn with Next elsewhere, not only which id was
  chosen (2026-12-27).
- **Before rewording a README caveat or reordering the walkthrough, search the tests for its words,** the
  core's `tools/ui-check-*.mjs` too: a caveat can be held by a test, and the core's demo names a plugin's next
  step, which fails only at the pin (The Wind Waker, 2026-12-27).
- **Moving a game's record into `support.json` takes the template's newest `pin-provenance.test.ts` too:** an
  older copy reads the README. Run the tests again after a change to a README (2026-12-27).
- **Assert a gate is there before reading it.** `evaluate(row.revealWhen ?? { any: [] }, state)` says "not met" with
  the gate deleted too. The Wind Waker's rules, broken one at a time, got past the tests seven times in 27: five
  had no test that saw them, and two were code nobody needed, so they went (2026-12-27).
- **A step's `done` also takes what can only come after its moment.** Go through every setting of the
  port's that skips a scene or opens a way early, and test the whole story played with those flags never
  set: Zelda's Next went back for ever to steps the port had passed by (2026-12-27).
- **Test a chapter with a skippable thing missing.** It is drawn as finished only when every step in it is
  done, so a step resting on an item that can be skipped, eaten or traded needs what comes after it too.
  Story tests that do every step in order never hold a save with one missing: all six medallions were won
  and the Ice Cavern still open, for want of a tunic (2026-12-27).
- **When a row gains a part, the older layout checks for that row need it in their page too.** A new
  picture moved a side quest's title away from its button; the check that lined them up drew rows without
  one, and passed (2026-12-27).
- **Missions needs `'objectives'` in two places:** the source's `capabilities` and the registry's manifest
  (Demon's Souls, 2026-12-27).
- **"Reached" marks of your own go in a flag set, not in `flags`:** the tests that nothing is claimed while unread
  compare `flags` exactly (2026-12-27).

### Next and the story (six games' walkthroughs, 2026-12-28)

- **Next's test loops over every value the story can hold,** not the ones the steps name, and checks both sides
  of each boundary: the step before is done, this one is Next.
- **The story's last step ends on any of the game's endings,** not only the first (Hollow Knight, 2026-12-29).
- **A step ends on the thing done,** never on standing near it, and one that ends when a scene has played is tested with the
  scene left part way.
- **A step ended by holding a thing needs a mark for its use too:** the thing can be given away, used up or taken by the story, and Next then
  goes back for it (Silent Hill, Resident Evil 4, Paper Mario, by 2026-12-31). Rest it on the mark of the pick-up, or pair the thing with the
  mark its use sets. The test uses each thing up (out of the bag, that mark set) and Next must not move back; another fails on a step
  whose only sign is "holds".
- **What does the step still ask for after the moment that ticks it?** Its words fold away then, so a second action or a thing to
  fetch for a later step goes in the next step, or one of its own, and the step that uses the thing `needs` it. Read each `done`
  beside its text; search the texts for "then", "keep", "bring", "bottle", "before you leave", and for every item's name in any
  case that isn't in `needs`. The maintainer was stranded by water told in the mask's step (2026-12-28).
  A line that starts "After the fight" in a step that ticks on the fight is always read too late, and holding a thing that still has
  to be delivered is not the end of its step (Wind Waker's bell, Chrono Trigger's mended sword).
- **A boss test compares the game's list of live enemies with the marks on the page,** not only the health read from memory: Wart's
  was right for the whole fight while no floor of the Map drew him (2026-12-28).
- **A flag's name doesn't say when it is set, and a count found on a disc may never be filled.** Read the script
  that sets it, the guard round it and what triggers it; and look for the game's own progress record
  before any event flags. Only after listing the room's script bits may a README say nothing tells X.
- **Look for give-aways in the story step by step, and once with everything met and nothing held:** the two find different tips
  (Twilight Princess, 2026-12-30). Build the save before each step from the steps' own `done`s and list all that is drawn in it: names, notes,
  floors, pins, the names of places and rooms, and any page open from the start. Look for a tool's plain words too ("a claw", "arrows"), not only its label.
  `spoilerProblems` compares conditions word for word, so it can't say when a name is really told: this found four real leaks in
  Super Mario Sunshine. Metal Gear Solid's was a How to Play page (2026-12-30).
- **Hold every place, floor, room and pin name your map build writes against the names your lists keep back,** in a test of the game's own:
  the app keeps back an item's, a quest's and a Ref title's name on the Map, never a checklist row's, and two houses in Suikoden's first town
  were named for people not met. Only you know which are meant ("Impa's House"), so no shared test can (2026-12-31).
- **A condition on something the state doesn't send is `unknown`, not "no":** send every flag you read, true or false, and an empty set for
  somebody who isn't there. Next passes such a step over (Super Metroid, Resident Evil 3), a pin's `hiddenWhen: { not: … }` hides nothing
  (Pikmin), and a slot grid draws all of it (EarthBound). Each side passes its own tests, so give `unreadConditions`
  (`@mabelguide/sdk/testing`) the state your reader makes of a save in play, with the places your map build writes: it names each (2026-12-31).
  Give it two saves. One well into the game, with every kind of thing held and every world begun: a thin one names conditions no
  player meets (194 in Blasphemous). And one just begun, where a line is a fault to follow to the screen: Resident Evil 4 left out
  a room's marks while none was set, so fifteen medallions read "not tracked" until one was shot in each room. "Read, and none"
  is sent; only what couldn't be read is left out (2026-12-31).
- **A sign is only good beside the steps before it.** "The first one's gun is back in hand" stood for a late step, was true from the
  first minute, and named its secret at the start. Ask each `done` of a new game (Resident Evil 3, 2026-12-30).
- **Try more than one save, one with nothing read and one finished,** each opening every page: a made-up save
  carries every set a real game sends, and every mapped room gives a state with the shipped groups.
- **A made-up state starts from a save at that step,** with only what it is for changed. Built from nothing, its marks contradict it: a chest stood
  opened under "Next" (Paper Mario, 2026-12-31), and a late save with the items but not the scenes seen stops the walkthrough at an earlier step
  (Ocarina, 2026-12-28). Check which step is Next before judging its screens.
- **Run the spoiler test before writing all the steps' text.** A person's or an item's name inside a chapter's
  or a place's title hides that title.
- **"Everything is read before anything is changed" needs one good input and one bad one in the same test.** With
  the bad one alone the test passes while the order is wrong (2026-12-29).
- **A fixture named after a moment holds what the game has at that moment,** and a test of a value that wobbles
  uses numbers of its own, not ones read in a run (2026-12-29).
- **`toMatchObject({ flags: {} })` passes for any flags.** "Nothing is claimed on the title screen" needs `toEqual`.
- **Walk the whole walkthrough step by step in a test,** once doing everything and once for each step that can be missed, from there on: seven places where Silent Hill's Next stuck or went back (2026-12-29).
  Play each `orDone` too, and end every chapter on a step the story can't go on without: one ending on a relic nobody needs holds Next there
  for good (Castlevania, four chapters, 2026-12-30).
  Then play whole games with a player who does only what Next says, and check its words (which colour, how many): one who gathered every colour
  by himself hid advice that named a useless one (Pikmin, 2026-12-31).
- **Every mark that ticks is held against the game's scripts, and the template test asks for the proof.** The kit can't read scripts, so
  your disc or cartridge test loops over `HELD_MARKS[<pack id>]` (`plugin/held-marks.ts`, each mark named by kind and id: `step:<chapter>/<step>`,
  `mission:<id>`, `mission-step:<mission>/<step>`, `chest:<set>`, `ref:<section>/<entry>`) and `plugin/marks-held.test.ts` names every step,
  side quest, mission step, chest list (one read from a runtime file too: it can't be looked at here, so only your test can hold it) and Ref or item-guide entry (boss, "come back for this") with a `done` that isn't there. Super Mario RPG's side quests were
  left out of the cartridge test: one ticked on entering a town, one a chapter late (2026-12-31).
- **A README with values nobody has seen has `## Caveats`,** before `## Limitations`, and a new game's README starts with it, every value "(untested)". Only a person
  who has looked at each value on a real screen replaces it with "Every value read was seen on screen." (never both, nor an empty `## Caveats`): never write that line to pass the check.
  The standing lists for older games, `GAMES_WITHOUT_CAVEATS` and `MARKS_NOT_HELD_YET`, are in your own `plugin/held-marks.ts`. `plugin/caveats.test.ts` fails on the markers "(untested)", "(not seen)", "(no run)"
  or a bullet starting "not seen" / "no run" anywhere else, unless the line links to a Caveats that has entries (`#caveats`). Deleting the markers is not the fix (Final Fantasy IV, 2026-12-31).
- **Walk it by the game's own scripts too:** doors, keys, what shuts and opens, what is given, with later steps' marks held back. It found a step
  whose mark only the other story sets, so a player would have been stuck (Resident Evil 2, 2026-12-30). Say in its header what it can't see.
- **To say a scene ends a step, follow what starts the scene,** not only the tests inside it: the test for the story may stand round the call
  (Resident Evil 2, 2026-12-30).
- **A second mark that ends a step is checked in every story that has the step, and for who sets it.** One was a herb's in the other story, and one
  was a medal the partner finds and throws away: the step ticked before the player had anything (Resident Evil 2, 2026-12-30).
- **Measure the plugin's load beside its `describe` whenever a game joins:** a new game loads with all the others, each step has 3 s, and past it the
  app refuses every game of the plugin ("loading: interrupted" in the daemon's log, which on a busy machine is the machine: least of several runs).
  `mabel-plugin validate` counts the work, prints it and refuses 250 steps (TEMPLATE-34): read the number after each block that adds data.
  - A budget of your own counts work too, not the clock, which passed until the machine was busy. What costs
    most is asking which steps name a thing: one shared search of the texts for every game (mabelguide-ps1's LOAD-01 to 04).
  - **A condition many rows share is one object,** made once and used again by every row, never a copy made by a helper for each: mabelguide-ps1's
    `named-conditions.ts` then tells it to the app once. Name what many ask for ("this chapter is over"), but don't chain step to step: 75 steps of
    "this one or any later" made a 609 KB pack, and two names a chapter 403 KB (Final Fantasy VI and VIII, 2026-12-31).
- **A table from an id to a name or picture needs a test that one row off fails** (Legend of Mana, Xenogears, 2026-12-29):
  "all different" and "looks like a name" both pass with every row moved by one.
- **When the game's words aren't in memory as text, read them off the run's screenshots:** one picture a letter and one
  letter a picture, over all the messages together.
- **Made-up data holds one of each case a rule tells apart, with its lists far from each other.** Final Fantasy VI's cartridge had only
  the plainest kind of dark, Super Metroid's only one state a room, and rules broken on purpose passed; two rooms' lists that overlapped
  put pins in the wrong room (2026-12-30).
- **A test never takes what it expects, or a made-up game's behaviour, from the table or constant the code reads:** it can't show that wrong. Write the
  number the run or the disc showed. With its constant gone, one became `undefined`, a default stepped in and it passed (Metroid Prime, Resident
  Evil, Breath of Fire IV, by 2026-12-31).
- **A made-up memory written through the reader's own offsets proves none of them.** Pikmin 2 passed 46 tests and gave "Pack error" in its first minute.
  Write one value of each struct at the literal place a real run showed, or run the reader over a real run's memory, before calling a decoder done.
  Turn a made-up heading by 45 degrees: 90 reads the same mirrored (Soul Reaver, 2026-12-31).
- **A test that imitates the app follows its whole rule, the fallback too,** and two things it tells apart look different: ours cut by area only, and two rooms of one
  colour hid that their colours were mixed (Hollow Knight, 2026-12-31).
- **With the title screen's state, the walkthrough names no chapter:** nothing is known there, and Soul Reaver's listed all seven (2026-12-31).
- **A tip's words and its Needs say one fact twice, so test one against the other** (Metroid Prime, 2026-12-29): a list of
  phrases ("charged beam", "white door") with the item each takes, held against every place, found eight that listed too little.
- **Every step of the walkthrough has a place on the Map or a reason written in a test's list.** Late in Metroid Prime, Next
  said "Find the way down" and nothing on the Map showed where.
- **A rule that removes marks needs a test listing what it removed,** each with why: Legend of Mana lost four real doors
  to a rule whose test only looked at what was left (mabelguide-ps1 LOM-27, 2026-12-29).
- **What was read off a run's screen by eye goes in a file beside its snapshot,** and the test holds the state to it. Let it say which steps
  the picture shows done and still to do, so one run proves a step ticks (Resident Evil 2, 2026-12-29).
- **One evaluation context per state:** it keeps its answers, so a shared one gave every later state the first one's (2026-12-29).
- **A speedrunner's practice save skips flags no player skips:** use it to hold counts and order, never to say a step can't
  be missed (2026-12-29).
- **Run the overlap tool after each file of text, not at the end:** 48 shared runs in one go took a second pass (2026-12-29).
- **Search every source for a tip's facts before calling it held by one:** two of ours said one only because the key words differed.
- **A Windows build id is the raw bytes, not the GUID as printed:** its first three fields are the other way round.
  Read it with the core's own parser on the real exe; a test that only strips the dashes proves nothing (Twilight Princess, 2026-12-29).
- **A search cut short by `head` can't say "nothing clears it":** count the matches first, then read them all (2026-12-29). A script
  whose list is meant to be read whole prints all of it, or says how many lines it left out.
- **The gaming PC's check has no `node_modules` folder:** a test that needs a file of the sdk asks `createRequire(...).resolve` for it (2026-12-29).
- **A last step the save has no mark for needs a `done` that can't hold while its story is played,** where detours come after it in the list: with no
  `done` at all, Next loses it once a detour is done (Resident Evil 2, 2026-12-29).
- **Tally keys against locks over recorded saves:** keys taken less doors opened must be the game's own count. It found a door
  listed twice and a kind of key left out, which every other test had passed (A Link to the Past, 2026-12-29).
- **Run the steps over a whole recorded game:** what is next may only move on, and must be the last step at the end.
- **Before a remote check, run the repo's shared tests here too,** `yarn vitest run plugin/*.test.ts` and `yarn support`, not only the game's own
  folder: five games lost a round to one of them. Some wake only once a game is listed (the manifest, pin categories, pin provenance, the
  themes), so add an unlisted game to those tests' lists in its first round. After taking main in, typecheck and lint here first (2026-12-31).
- **A saved state goes on playing:** one left beside an enemy read 0 hearts a minute later, and was right. Take the game's
  screen and the app's in the same seconds before calling a value wrong.
- **A test save isn't done until the game itself has loaded it,** and the load list has been looked at as the player sees it: Chrono
  Trigger refused one that every reader of ours took, and Final Fantasy VII's stood under empty rows (2026-12-29).
- **Read shared saves in the first round, before any emulator run.** A save often holds the marks as RAM has them, so the pack's reader
  runs on the file; the game's own save routine says which memory goes where. 38 settled Final Fantasy VI's layout; seven proved every item bit of Super Metroid, by adding up what the taken items
  give; Resident Evil 3's showed that every sign a step ends on really comes. archive.org's "GameFAQs Saves" opens one file at a time,
  and players' own card backups on GitHub hold more: one had a whole playthrough. Search without case, and run a search that finds none on a file known to match.
  Look at a download's size first, for a page of saves can hold whole games, and at the site's robots.txt before a script fetches. Write down where each
  was found and its sha1 the same day: `verification-evidence.test.ts` asks for them. Saves of another region or release do where the layout is the same, and
  a set one player kept chapter by chapter is worth more than ten finished games: it checks Next in story order. A cheated one shows as things taken in places never
  entered, or a value over the game's own cap. They don't prove when a mark is set, or what only the screen shows
  (2026-12-30).
- **Give a check its control:** the same count with the numbers one out, and eight out. Each thing marked taken lay in a room entered with 0
  strays of 1,312, and 20 to 60 when wrong. For the order of the bits, count how many set marks belong to a real thing: in Resident Evil 4 all
  3,794, and 3,251 with one bit out, while "how many are taken" looked likely both ways. Evidence that wrong
  numbers, or every enemy, would fit too proves nothing (2026-12-30).
- **Try a test of RAM dumps on made-up dumps first:** it had the heading backwards (Twilight Princess, 2026-12-30).
- **Every item the Items tab lists has a test that it can be had.** It found the pickups Metroid Prime 2's rooms make as they play, in a
  part of the file the reader had skipped (2026-12-30).
- **Real saves find what built states hide.** Load a few beside the app and read every tab: a chapter's last step rested on the *next*
  chapter's start, so Next sent a player back for a sword they carried. A step is done when its own work ends (2026-12-29).
- **Check a recording for its player's own memory writes before calling a count wrong:** a key given by a debugging command made
  one dungeon's doors one too many (A Link to the Past, 2026-12-29).
- **In round 1, print which room's script sets each story number, step by step, and read the list once.** It found what no test did: a step
  closed early by a scene elsewhere, a fight put in the wrong room, a place only another character reaches (Paper Mario, 2026-12-31). A chapter's first number as a save's title gives it isn't the end of
  the job before it: Chrono Trigger's sword step stayed until Magus's Castle, two scenes after the sword was handed over (2026-12-29). Look for every
  order that can write the word, not only the usual one, and past where a script's lengths are lost. Read what the setter asks for first, not only
  the room it is in: some numbers are set only once the next job is done too, so a step ending there keeps the player at a finished job
  (Final Fantasy VII, Xenogears, 2026-12-30).
- **Two jobs in one step hide the second.** One step ran over five trips between three eras. When a story number changes in the middle of a
  step and sends the player elsewhere, it is two steps.
- **Hold each step's mark at every earlier step, all pairs: Next must stay on the earlier one.** "Done once a later step is done" ticked twelve
  steps when one later mark could be had on a first visit (Secret of Mana). A walk through the marks in story order never shows it. So a step ends by its
  own mark, and by a later one only where a place has shut behind the player. Also leave out, one at a time, each thing a later step uses: Next, or
  that step, says where it is (Resident Evil 3, 2026-12-31). One counter that the game only raises is safe; a mark that comes down again isn't for "at least".
- **Every mark that ticks is held against the game's scripts, not only the story's:** side quests, bosses, chests, "come back for this". Exactly
  the event that gives the reward sets it, and no room's entry event does. Three wrong ones passed 163 tests in Super Mario RPG, one of them set on walking into
  a town. A mark that shuts a thing isn't one that it was had: a chest the game closes for good stood ticked (2026-12-31; a shared test is ticket #1280 in the core repo).
- **"Next never goes back" passes on wrong numbers.** The app takes the furthest step done, so a step that ticks late swallows the next one's turn
  instead. Sweep every story number and also assert that each step gets its turn as Next, against a table of which step each number is in.
- **An exit is read from where the player stands.** Sweep every exit for one named after its own place ("To North Corel", in North Corel: 420 of
  1,036) and for two in one place with the same words.
- **Read a disc's path with `node --env-file=.env.local`, never by sourcing the file in a shell:** a path with a space in it is run as a command, and
  the error prints it (2026-12-29). A test that can't open its disc names the path too: keep its output off the screen. No disc's copy lives in `/tmp`, which a restart empties: every worktree's variable then named nothing, and the
  disc tests had to wait for new copies (2026-12-30). Keep it in `~/.local/share/mabel-dev/discs/<game>/`.
- **A memory is played in the real place's own rooms.** A place's number there says when it may be spoken of, not when the way to it opens: Nibelheim
  stood on the World Map as the player left Midgar. Hold every name on a map to the first step that sends the player there, and one the story never
  sends to is named only once this device has seen it (Final Fantasy VII, 2026-12-30).
- **A step ends by what the next scene's script asks for, not by the item.** A shop sold the same Jerky the Chef gives, and the bridge asks for the
  Chef's own mark: holding the item sent the player on for nothing. A story number set before a fight isn't the fight won either; look for the mark
  the script sets after it (Chrono Trigger, 2026-12-30).
- **An id made only for a step's needs is worded to be true in every state that ticks it,** for it can show in Items or
  a list. Test how many ids one pickup adds: two for one thing is a count the player sees (2026-12-30).
- **A prize is where it is handed over, not where it is won.** The tent only marks the Clone as won, and another room gives it: two steps, two places.
  Search every script for what sets the mark and what gives the item (Chrono Trigger, 2026-12-30).
- **The place Next marks is where its text sends the player first.** Sweep it at every story number: a step that began "call on Tata in Porre"
  marked the woods after it, where the chest can't be opened yet (Chrono Trigger, 2026-12-30). Castlevania's second Clock Room was marked on
  the save room named three sentences later.
- **A mark on an object is checked against what the object does.** Found on the disc isn't right: The Wind Waker's barrier has its spot in the
  middle of its ring, under the castle, and is cut from the edge. Hold a pin to the doors and floors round it (2026-12-30).
- **A title that is the name of an item reads "Not seen yet" for ever at the level a new player has.** Thirteen side quests did, with every test green.
  Test that no quest's title names an item, and take the page's pictures at the default level first (Final Fantasy IX, 2026-12-30).
- **Draw every one, not a sample.** Eight enemies were perfect; the sheet of all 174 found eleven with parts hidden. A sheet of thumbnails hides small
  faults in its turn: list by code the ones that took a fallback, and look at those large (Final Fantasy VIII and IX, 2026-12-30).
- **From the first day, a game not listed yet is also run in a copy of the plugin that lists it:** the whole suite, a full asset build, and
  the app. Its code (TEMPLATE-19), catalogue, theme colours and given-away names (`unlisted-games.test.ts`) are checked without that, but the
  other tests that loop over the games (lettering, pads, pin kinds, README, names told on a title screen) and the loader's own rules see only
  listed ones. Left to the end, three to eight faults came at once in each of five games (2026-12-31).
- **A branch that ever held a table off a disc is never pushed.** The public one is a single clean commit on `main`: the history publishes too.
- **Where the way on has a price counted over the whole game, walk the whole game in one test,** each step giving what its place holds and every
  count carried over, once finding all and once a tenth. Assert that Next never stands before a price he can't meet. Counts typed in for each world passed
  world by world, while who followed Next had 36 of the 50 the fourth asked for. A step that can't be won and pays nothing of the price
  doesn't hold him up (Spyro the Dragon, 2026-12-31).
- **"Where to get it" is held both ways round, and "can be reached" at every step of the story.** The pages were held to the shops but not the
  shops to the pages: seven things on sale had no word of it. Seven samples of "reachable" passed while a prison and the moon each led to
  a town. A quest's mark lies in a place whose name shares a word with its "where" (Final Fantasy VIII, 2026-12-31).
- **A line about the game's screen names the number it tells of,** and a disc test finds that very address in the routine that draws it. A comment in the
  decomp said "world eggs", the code draws the whole total, and Reference was wrong (Spyro the Dragon, 2026-12-31).
- **A chat question is tested with its answer:** where it is offered, and that `describeState` then holds the words that answer it (2026-12-31).
- **A rule copied from the game's own checks says what it does with one it doesn't know.** Super Metroid's took an unknown check of a room for
  "always" and named an enemy from an empty room in the first minutes. An unknown one stops the build, with its number (2026-12-31).
- **A list made from the game's files is counted against the names we wrote, on the real files:** one enemy of 73 had no page, and nothing said so.
- **`not` of a counter the state lacks is unknown, never true.** Ask the save's own bit (Super Metroid's chat questions, 2026-12-31).
- **A number in a sentence comes from the constant it is about,** and a test holds that to the game: a tank read as 99 where it is 100.
- **Somebody marked on the Map is there from the first count of the story to the last:** run the room's opening script at both ends and at every count it
  asks about. Read once, at count 0, it put three marks in rooms the story had left (Final Fantasy VIII, 2026-12-31).
- **"Never names a later place" is held to who was beaten in real saves,** not only to the marks of places: a save that had beaten three enemies
  of a cove had never been there. A step being over is no proof of its fight either: find the script that begins it (Breath of Fire IV).
- **`! grep …` never stops a script under `set -e`.** Write `if grep …; then exit 1; fi`: a commit went on past a failing test (2026-12-31).
- **Do what Next says and see that it ends.** Leave one thing to do at a time, start from several states, follow Next, and ask for a real goal within a few
  turns. "Grow more blue Pikmin" passed every test, though what was short has no Onion to grow it (Pikmin 2, 2026-12-31).
- **After a change to what every game does at load, measure processor time too,** the versions taking turns: the counted steps don't see time
  spent inside one built-in call (2026-12-31).
- **A puzzle's hint is played by the puzzle's own scripts, from the state the game leaves it in.** Four chests that flip each other begin with two open;
  guessed as all shut, a right hint looked wrong (Final Fantasy VIII, 2027-01-01).
- **Two lists of ours that agree prove nothing.** One hand wrote the needs and their test: one need was missing and one wrong. Run the game's script for every value of the byte
  it asks about, and compare each part of a row: one test held only the ids, and passed with a wrong place beside a right one (Final Fantasy VIII, 2027-01-01).
- **A made-up state breaks one thing at a time.** One fight's end cleared the enemies and the party together, so no test saw enemies stay on the Map
  (Breath of Fire IV, 2026-12-31).
- **"Nobody you have met yet" is a promise:** hold it to the list of enemies the app shows, not to the disc's table. Five pages could never have kept it
  (Final Fantasy VIII, 2027-01-01).
- **A count is run over every pinned pack, and its odd results read, before it is trusted.** One passed its tests while it took "may be told
  early" for "hidden", and stopped on 22 of 74 packs, whose conditions have names no made-up pack used (2027-01-01).
- **Ask the game's own routine, not a table the test wrote.** Calling the cartridge's routine for a hit, for every enemy and class of harm, found two
  wrong cards; its set-up routine in each room found two enemies under each other's names, pictures and all (A Link to the Past, 2027-01-01).
- **Test every marked door against the game's file:** does it lead to the part of the room where its person stands? A room is often two houses. It
  found an inn marked at the house beside it after every other test and two looks at pictures had passed (A Link to the Past, 2026-12-31).
- **A break-it run shows three things: the edit landed, the test ran, and it failed.** vitest writes FAIL to stderr, so a script that
  read only stdout said "not caught" eight times of tests that all bite; a gated test that was skipped looks like a pass (2027-01-01).
- **A survey of many things has one in it that must fail.** Without it, "none found" and "never looked" read the same (2027-01-01).
- **A hint's answer is tied to its words.** A test that read the right answers from the cartridge passed with the hint's sentence changed: build the
  sentence from what was read, and ask for it in the hint (Final Fantasy VI, 2027-01-01).
- **Commits picked onto another game's branch conflict on the generated support rows each time.** Use `git cherry-pick -X ours`, make the rows anew
  (`yarn support --write`) in the release commit, and compare each game's folder with its own branch afterwards: `git diff <branch> -- plugin/<id>`
  is empty but for `support.json`'s rows (the Super Nintendo's 0.8.0, 2027-01-01).
- **A step that uses a thing up is played to the moment after:** the thing gone from the bag and the game's own mark made, Next must not ask for it
  again. Read that mark in the script of the place itself. Saves from the end of a game prove only that a mark is ever set: one door's number off
  was open there too (Resident Evil 4, 2027-01-01).
