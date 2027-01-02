---
description: What to test, where tests live, test levels, and never weakening tests
---

# Testing

Adapted from Workspace3's testing rules.

## Plan the test first

Before writing code, decide how it will be tested. If a function is hard to test, restructure it
(take its dependencies as parameters) before writing it, not after.

## Where tests live

- Co-located: `foo.ts` → `foo.test.ts`, `Widget.tsx` → `Widget.test.tsx`. Never both `x.test.ts` and
  `x.test.tsx`: the pair fails lint.
- Plugin repos too: a game's tests sit in `plugin/<game-id>/` beside its code, not in a `test/`
  folder. Why: until 2026-12-04 mabelguide-n64 kept all 37 test files in `test/`, so a pack's
  folder didn't show what it tested. The bundle takes only what `live.ts` imports, so tests in
  `plugin/` never ship (`template.test.ts` checks it).
- Cross-package integration tests (daemon + plugins + registry) live in `tests/`.
- Fixtures for a game live in its plugin repo, in `plugin/<id>/fixtures/`. Core tests use
  hand-made games (`tests/milestone1.test.ts`, `packages/web/src/testing/fixtures.ts`): the core
  has no game data.

## Always test

- **Decoders**: fixture snapshot → expected `GameState`, including the edge cases (menus, no
  save, child/adult, missing optional fields).
- **Conditions and evaluators**: table tests, one row per branch.
- **Catalogues**: the pack contract test (schema-valid, every condition references known ids).
- **Parsers** (WAD, BSP, O2R, registry formats): golden inputs → expected outputs.
- **Bug fixes**: a regression test that fails without the fix. Prove it: break the code, watch the
  test fail, restore it. Put no `timeout` round a script that does this: killed midway, it leaves the
  code broken (2026-12-27).
  Read the run's "Tests" and "Errors" lines: a run with every test green failed on one error, which its first run
  had shown too (2027-01-01). In zsh an unquoted `$var` of several paths stays one word, so `yarn vitest run $files` ran
  "No test files found" and looked like a pass (2026-12-08): pass paths literally or through `xargs -a <file>`.
  Look that the break was really made (`git diff`), and that no other fix covers the same case: a `sed` on macOS
  changed nothing, and two tests of a drag passed without its fix (2027-01-01).
  Keep a failing run's whole output in a file: cut by `tail`, its cause is lost and the run is made again.
  In vitest the file comes first and a flag after it, written with `=`: a bare `--disable-console-intercept` or `-u` before the file takes its name
  as the flag's value and runs the whole suite (2027-01-02).
- **Plugin releases and pins** (in the core) take no shell loop, so no word to split:
  `yarn release-plugins` and `node tools/pin-plugin.mjs <id>@<version>...` take every plugin in
  one call. Why: on 2026-12-16 a pin loop over "id version" pairs still passed a pair as one word,
  and the release chain was typed by hand about eight times.
- **A pin is committed only after `yarn build && yarn ui:demo` pass on it.** The core's checks
  open the plugins' pages and read what they draw, so a plugin's change can break a core check
  that the plugin's own check never runs. `yarn release-plugins` builds and runs the demo
  between pinning and committing; by hand, pin, then `yarn build && yarn ui:demo`, then commit.
  The pre-commit hook refuses a staged `plugins.lock.json` the demo hasn't passed on
  (`tools/demo-stamp.mjs`: a passing full demo records the pins it ran on, built). A merge that only
  brings in pins `origin/main` already has needs no demo of its own (REMOTE-22), and neither does a
  `lead-pins-<n>` branch (REMOTE-31): its PR's Release rehearsal runs the demo on GitHub, and
  `yarn verify` runs it before the deploy. **Decided (the maintainer, 2026-12-28)**, to double what
  gets finished: such a PR merges once CI is green, and its Release run is read after. A failing
  demo after a pin is fixed in the same change as the pin. Why: on 2026-12-17
  shipofharkinian 0.8.7 renamed Quest's "Sage Medallions" to "Medallions" (the word names the
  twist); the pin went in through `check-and-commit`, which runs no demo, and `yarn ui:demo`
  failed on main until `75918c9`.
  **A plugin change to what a page lists is demoed before its tag too**: build the plugin, then
  `MABEL_LOCAL_PLUGINS=<its dist/<id>> yarn ui:demo --remote` from a core checkout (up to three at
  once on the PC; it never writes the pins' stamp). On the laptop, or for idtech1, run `yarn build`
  with the same variable first. Why: Zelda 0.8.30 was released, then the demo on its
  pin showed every medallion twice where a state lacks a flag; all its pictures had come from real
  saves, which have it (2026-12-26).
- **A pin commit holds only its own pins, each with its manifest copy and the index they make.**
  `yarn release-plugins` refuses to start (and to pin) while `plugins.lock.json`, a
  `tests/fixtures/plugin-manifests/` file or `packages/daemon/src/install/known-plugins.json` has
  uncommitted changes (the README names no version, so a pin never touches it), and the hook refuses a staged lock whose pins' manifest copies, or whose
  index (`node tools/known-plugins-index.mjs` makes it), aren't staged with it; when another agent is pinning in the
  checkout, release from a worktree of your own. Why: on 2026-12-18 two agents pinned in the main
  checkout at once, and `4ea88139` took the other's three pins in the whole lock but not their
  manifest copies, so the core's CI failed until `7287dc79`.

## Acceptance criteria

What the maintainer asks for is written as criteria with ids in `docs/specs/` before it is built,
and every criterion is named by the test or offline check that holds it (`docs/specs/README.md`).
`tests/spec-trace.test.ts` fails on a criterion no test names. Why: until 2026-12-09 the requests
lived in the chat and fixes were checked by screenshot; listing them found two promised Settings
behaviours never built and the map ignoring beaten enemies' "hide" rule.

- A report becomes a criterion (or a corrected one), then a failing test, then the fix.
- Before a criterion is retired, read the reason its test gives: the next design may need the same promise. HK-48 went with an old
  drawing, and the Map then uncovered parts not found yet (Hollow Knight, 2026-12-31).
- A visual fix gets an offline check (`tools/ui-check-specs.mjs`, `ui-check-slots.mjs`) or an
  approved screenshot (`tools/ui-baselines.mjs`), proved to fail without it, as a logic fix gets
  a unit test. Prove a CSS check by adding the breakage for one run to the file its page really loads: the built
  CSS, or the source where the check builds its own (`ui-check-manual.mjs`); a break that passes proved nothing.
  Look at its picture at every size the CSS names, a TV's included, and have the check measure that nothing leaves its box, and the gap
  between things: a code's digits stood outside theirs (2026-12-29) and a line lay against the list over it
  (2026-12-31), every check green.
- **A check that presses a controller waits 700 ms after the page loads** and after a question opens:
  a press in the first half second is ignored on purpose (STEAMENTRY-04), which reads as a control
  that can't be reached (2026-12-29). What a press brings is waited for by what shows that it has come, and the last thing
  that moves the page is waited for before the press; a cause is reproduced before a wait is added (DEMO-74, 2027-01-01).
  The same holds for a press right after the page places the focus on a row or switch: it ignores a press
  for 300 ms then too (STEAMENTRY-28), so a check waits 450 ms after focus lands before the press that opens
  or changes it. A new guard that ignores input is searched for in `tools/ui-check-*` and `tests/` by the
  key it ignores before the demo is run (#1148 took three demo rounds, 2026-12-30).
- **What ends on a timer is never waited for by counting frames:** start watching before you make the change
  (a MutationObserver, as in `tools/ui-check-map-crossfade.mjs`). With late frames, the second came after a 200 ms fade
  was over, and the check crashed (MAP-335, 2027-01-01).
- `yarn ui:demo` also runs in WebKit (Safari's engine) at iPad size: install it once with
  `yarn playwright install webkit` (its system libraries need root:
  `sudo <node> node_modules/playwright-core/cli.js install-deps webkit`, node by its full path).
- **What a page fetches is tested with each request failing once**, and the page then draws: a picture
  whose one request was lost stayed blank for good, in every mode, with no word (MAP-585, 2026-12-29).
  A saved choice (Outline) is tried on each new kind of map too: a paper sheet's was a grey box.
  An old iPad (iPadOS 16) is Playwright 1.35's WebKit 16.4, in a folder of its own, not the current one.
  A picture drawn on the 3D card is also tried with the card refusing it: no context, the picture thrown
  back, an error only flagged, nothing drawn and nothing said. The last left an empty Map that no
  lost request explained, and the first fix cured only the requests (2026-12-30).
- A core UI change is looked at on a real game's data too, on a phone and an iPad: the area name lay
  over the boss's name on the Map, found only in pictures of Castlevania (#469, 2026-12-24).
  One drawn for a single game is looked at on a second before it is shared: Castlevania's moon was on
  Zelda's pages (2026-12-26). A drawn thing with a real shape is compared with the real one's outline.
- A before and after picture is taken on current `main`, at the spoiler level a new player has. One
  from an older build showed text that "Show how" already hid (2026-12-28).
- A deliberate change to an approved screen: look at and commit what
  `MABEL_DEMO_GAMES=ship-of-harkinian,doom MABEL_APPROVE_BASELINES=1 yarn ui:demo` writes (the games with baselines).
- A changed size or threshold is worked out for every demo floor at every demo size before the commit (2027-01-01).

## Test if meaningful

React components with logic (conditional rendering, user interaction) use React Testing Library,
driven by props. Skip pure layout.

## Levels

| Question | Tool |
|---|---|
| Given these props or this state, what renders or what's the result? | vitest (+ RTL) |
| Can a user do the task in the running app? | Playwright: `yarn ui:demo` (offline), `tools/ui-check.mjs` (live PC) |

Playwright is expensive. Use it for flows, not for things a unit test can pin.

## Gate on the exit code

A commit waits for `yarn check` to **exit 0**. Never decide from grepped output: on 2026-12-01 a
commit went in on `grep -E "Tests |error"`, which matched the lint-caps lines and hid a failing
test. Run it as `yarn check > log 2>&1; echo "exit $?"`, then read the log. In one command line, chain the commit
with `&&`, never `;`: on 2026-12-01 `yarn check > log; echo "exit $?"; git commit … && git push`
pushed a failing typecheck. Read it before telling anyone it passed, too: another agent was told "go" on a
failed check (2026-12-30). In plugin repos run `yarn run check`: under Yarn 1 (a CI runner
without the `packageManager` pin) plain `yarn check` is a built-in lockfile check that runs no
tests, which kept mabelguide-n64's CI green on nothing until 2026-12-01.

Commit with `yarn check-and-commit -m "<message>" <path>...` (`tools/check-and-commit.mjs`): it
runs `yarn run check` and commits only the named paths in one process, so a commit can't follow
anything but an exit 0. Each plugin repo carries a copy from the sdk template; the template test
keeps new scaffolds identical to the core's, but an existing plugin repo is updated by hand.
Why: on 2026-12-06 a commit was chained after `cat` while the check had died with 129; the rule
above already forbade it, a tool stops it. The same evening a mabelguide-n64 commit followed a
check killed with 129 through a `;`, so the plugin repos got the tool too.
Its children get no stdin (a background shell's SIGHUP killed the check through it, 129), and it
hands the pre-commit hook the tree it checked (`MABEL_CHECKED_TREE`), so a plugin hook skips
its second full check for exactly that tree; a plain `git commit` still runs the whole hook.
It also hands the check the paths it's committing (`MABEL_COMMIT_PATHS`): a plugin repo's
`lint:caps` lints only tracked files, so a new file went in unlinted until 2026-12-12, when
mabelguide-shipofharkinian's `187a239` carried a lint error the next check caught. Plugin repos
pick this up from the template by hand, like the tool itself.
It refuses to commit when the named files changed while the check ran: the core's hook doesn't
check again, so on 2026-12-15 an edit made during a check went into `9165325` unchecked. To go on
meanwhile, work on files it doesn't name, or commit from a second worktree.
It refuses too, and says so, when only HEAD moved (another agent committed during the check): run it again.
A commit stacked on another names it, `--on <sha>`: it refuses on any other HEAD. Why: one went on the wrong
parent, passed its check and was handed on (2027-01-01).

`yarn check-and-commit --remote …` (or `MABEL_CHECK_REMOTE=1`) runs the check on the gaming
PC instead (`docs/remote-check.md`): it sends exactly the tree it would commit, commits here only
on a pass the PC records for that tree, and checks here, saying so, when the PC can't be reached.
It doesn't wait for the laptop's slot. Gated tests on local files don't run there: check a change
to what they cover here, with the files set.

`yarn run check` and `check-and-commit` first wait for a quiet machine (`tools/wait-for-quiet.mjs`,
the same file in the core and every plugin repo): until the 1-minute load average is below 16 and
no other full check, the core's or a plugin's, runs anywhere on the machine, saying why while it
waits. `--no-wait` skips the wait and still holds the marker the others wait on. In the core,
`ui:demo`, `release-plugins` and `verify` wait too. Never write your own wait loop. Why: on
2026-12-17 about twelve agents' checks ran at once, memory ran out and every check failed on
sandbox time budgets; on 2026-12-18 an agent's `pgrep -f` wait loop matched its own command line.

After a push, read the CI run's result (`gh run list --limit 1`, or `gh run watch`), in the core
and in a plugin repo: CI runs with `CI` and `FORCE_COLOR` set, which the local check doesn't, so a
test can pass here and fail there. Why: from 2026-12-12 08:20 to 12-13 15:35 the core's CI failed
on 53 pushes in a row (a child vitest's colour codes broke an assertion) and nobody looked.

`vitest` checks no types and no lint: run `yarn typecheck`, and `yarn eslint` on the changed files, before a check on the PC, or a
missing import costs a whole round (2026-12-31).
A change to where tests write (the temp folder, its name, its removal) is checked on the PC's runner too: its longer path made a socket's
too long, and every check there failed until #1564, with CI green. On CI's Windows, removing the folder failed a run that had passed (#1548, 2027-01-02).
A new file in `packages/sdk/src/host` takes `tests/sdk-reach-lint.test.ts` here first (2027-01-01).
An edit to a skill or rule takes `tests/build-skill.test.ts` (size limits) and `packages/sdk/src/host/template-scaffold.test.ts` (the
plugin template's copy of a rule, word for word) here first: each cost a whole check on the PC (2027-01-02).
For a new sdk field, run the tests in `packages/sdk/src/game-support` here first: the full list must name it, a literal as
`field=true`, or `exempt-fields.ts` exempt it with a reason (2027-01-01).
A targeted run for a web change takes `tests/no-outbound-requests.test.ts` and
`tests/spec-trace.test.ts` too: a new request or a criterion fails only there (#871, 2026-12-28).

An installer or shell script change is done only once a run on the system it is for has passed: for
Linux, CI's `vitest`. Why: on 2026-12-29 #1090 passed on a Mac and failed four tests on Linux.

## Never weaken tests

- Never delete, skip or loosen a test to get green. Fix the code.
- Never change an assertion to match broken behaviour.
- When a new check replaces an old one, list what the old one covered first. Why: `unreadConditions` took the place of
  a check of flags, and the line beside it, that a state sends every flag set its pack declares, was dropped with it;
  nothing else asked that for the maps built on the player's PC (#1238, put back in #1246, 2026-12-31).
- Golden fixtures are never reformatted. Prettier ignores `tests/fixtures`.

## Tests that can fail

A test that passes on broken code holds nothing. Before calling one done, ask what it would
see if the code were wrong.

- **Failed reads abort.** Block each address a decode reads, one at a time, and check every
  failure aborts the sample (mabelguide-ps1's `readsThatDontAbort` lists the ones that don't;
  assert the list is empty and that it read the address under test; Zelda's `failReadsInTurn` also
  checks the next sample is whole).
- **Seed the sources apart.** Where a decoder could read one of two places (a party record and a
  battle unit), give them different values, so the test tells which was read.
- **Not null first.** A row asserting a field is `undefined` first asserts the state isn't
  `null`: `null?.flags.x` is `undefined` too.
- **A rule that changes what Next shows runs over every released walkthrough first,** step by step.
  Two made-up steps passed one that would have hidden 19 ordinary directions and no twist (#636,
  2026-12-25). So does a rule for which label or name is drawn, over every map: #649's tests passed
  and one floor of 73 changed (2026-12-26). And one that holds a picture back, over the real packs' pages: a
  row lost its picture of Bombchus, for the item is called "Bombchu" (2026-12-27).
- **A file copied to every plugin repo is first run in a scaffold installed with PnP:** a test that wanted `node_modules`
  failed in the first repo to take it (#1480, 2027-01-01).
- **After a pin, `mabel-plugin validate` is run on the pinned build itself,** not only on the branch it came
  from: Spyro's and Final Fantasy VII's pinned versions had lists that nothing could open (2027-01-02).
- **A shared check for the plugins runs over every pinned plugin and the branches in progress before it is kept,**
  and says when it found nothing to look at. One that passed all 13 pins failed two games being built, and
  passed a repo that keeps its pack elsewhere without reading it (#1238, 2026-12-31).
  A filter prints how many it looked at and how many it left out.
- **An injected clock leaves the real default untested:** one more test steps `Date.now` and passes no
  clock (#637, 2026-12-26).
- **Test the wiring, not only the function:** one test goes through the caller that should use it, or it
  passes with nothing calling it (floor signs, 2026-12-27). Before a signal is ignored as an echo, start the
  action from every page that has it in the real app: "Show on map" relied on the echo to change floor, and
  every unit test passed (#1183, 2026-12-30). A rule that two recorded decisions make together is tried through the
  real path as well: each was right, and together no plugin ever updated itself (#1484, 2027-01-01).
- **A check that a page quotes the app leaves out words only a screen reader gets** (`.visually-hidden`): nobody
  sees them on the screen being quoted (2026-12-27).
- **A new kind of file in the web build has its content type and caching tested in the daemon**
  (`http/static-files.ts`): an unlisted extension is served as `application/octet-stream` (2026-12-27).
- **"Nothing is X unless Y" is a claim about order,** so its test watches the calls as they come, not what is
  left at the end. An installer unpacked a download before checking its signature, and every test passed
  because the folder was cleaned up after (#736, 2026-12-26).
- **A check that never met its subject fails, and says so.** #843's zoom check ran in both browsers with no
  picture to zoom in any demo game and passed; the first time it met one it crashed in WebKit, which refuses
  `new Touch`, and stopped the night's deploy (#841, 2026-12-27). A PR that adds or touches a `ui-check-*`
  gives its exit code from a run that reached it, in both engines. Nor does a page test that passed say anything of a plugin
  none of whose games it opened: 10,429 checks passed over one with 21 games and opened none (#1552). A check that
  picks its games says which it left out (2027-01-02).
- **A limit is tried on the very thing it limits,** and its test accepts only that limit's own answer. One filled
  the memory and passed for months, because it took "interrupted" as well as "out of memory": the memory limit
  never answered (2027-01-01).
- **A failure simulated through a switch isn't the failure.** Also break the real `catch` and see a test fail
  (#849, 2026-12-27).
- **A layout test uses the real positions and the drawn sizes.** Four gates at made-up places all got names;
  at the real ones one had none, and its label measured 14 px short (#839, 2026-12-27).
- **A page that shows what the daemon holds is tested with it changing under an open page:** two tabs and one
  real daemon. A card with a fixed state in its tests said the network was off while it was on (#738).
- **A process is matched by a name recorded from the real program.** The notice for a console game
  started without Mabel passed its tests and never showed for RPCS3, whose process is `rpcs3.AppImage`
  (#888, 2026-12-28).
- **A tool that reads another program's report is tested against that program,** and its first real use includes a run that fails and one with no
  settings. A stand-in for vitest couldn't show an error its report loses, and those two runs found most of what was wrong (#1433, 2027-01-01).
- **A new printed list is tried on a real game before its form is settled:** every test passed on a first form nobody could read (#1435, 2027-01-01).
- **A stand-in's events keep the real order and the real gaps.** Compare them with a recording by the clock: a
  fake that closed and disconnected at once passed, and the real one says disconnected a turn later
  (2026-12-31).
- **What a browser does is read in that browser's source, or seen on the device,** never taken from a fake
  that agrees with the code. Keep the screen awake passed its tests and failed twice on the maintainer's iPad:
  the fake let a silent video hold the screen on, and Safari doesn't (2026-12-28).
- **A report that could mean several things gets each of them looked at** before it's closed: list every
  outline, button or link on that screen that differs from what was asked (2026-12-28).
- **A fault on someone's device starts with its system's version,** and the fix is read against that version's own
  source. Keep awake was fixed three times for the newest Safari; the iPad was on 16.7, where a Home Screen page is
  granted the lock and sleeps all the same (#838, 2026-12-28).
- **A wait is tested with an event longer than the wait,** or one counted from the wrong moment passes (2026-12-28). A wait
  of a day is tested with the clock set back too: a last look ahead of the clock stopped every later one (2027-01-01).
- **Two versions are timed in turns,** old, new, old, new, on one machine: one after the other, the second
  meets a warmer or a busier one (2027-01-01).
- **A test of a file's permissions checks the owner's bit alone** (`mode & 0o100`), and is run once under `umask 077`: the
  PC's runner unpacks a tree for its owner only, and a test that asked for everybody's run bit failed there (#1599, 2027-01-02).
- **Something shared is broken by another caller too,** not only by the one under test: a pack's views switched
  off the sandbox its session read through, and nothing said so (2026-12-28).
- **A field the sdk makes optional is sent once through the launch wrapper's road too:** a boss may have no position, and the daemon's own check of what
  the wrapper sends refused the whole state for it (Super Metroid, 2027-01-01).
- **What is held back leaves no trace in a size or a scale.** Next's picture was enlarged up to a limit counted from the
  whole floor, so a small room looked different on a big one. Add a room not found yet, change the floor's size, and
  assert that nothing on the page changes (2026-12-31). An entry left out of a list is looked for in all that is made
  from it: its chips, counts and filters. A chip still gave an absent boss away; the tests' one-choice filters hid it, for
  a filter is drawn only when another entry uses it too (#1499, 2027-01-01).
- **A verdict claims only what was looked at,** and what couldn't be looked at fails it. `disc-check` said
  "nothing wrong found" of a disc with its end missing: its made-up discs had four sectors and no stated size, so no
  test could show one. Give the made-up one what the rule depends on, and measure real ones before writing it (2026-12-31).
- **A judge that sorts by a value fails on one it doesn't know,** and settles before it reads on every
  branch: the no-game page's check passed an unknown system, and on Windows read too soon (#994, 2026-12-29).
- **A check on a ring, a colour or a size measures what the player needs, not only the width.** The
  Settings focus ring was 3 px wide on every control and white on a pale card (1.1:1, a ring needs 3:1).
  Measure the contrast against what is behind each control (`tools/ui-check-ring-judge.mjs`), and a
  check of a page the demo can't show says so (#1029, 2026-12-29).
- **A flag that answers a later question carries what it was said for, and when it ends.** A "Not now"
  kept when a launch wrapper took a game over was cleared only when that game stopped, so a game
  that never started, another build, or a forget left it answering the next question with no ask
  (#1039, 2026-12-29). Key it by the run's identity (build, start) and clear it on every exit. A yes covers exactly
  the lines that were shown: a card that lists less must accept less (#1484, 2027-01-01).
- **A test that mounts a page with `createRoot` unmounts it in `afterEach`.** A mounted hook that polls
  (the pad's) went on pressing Escape into later tests (#1029, 2026-12-29).
- **A test of a page that places focus mounts it attached to the document** (`render(..., { attached: true })`,
  `packages/web/src/testing/render.tsx`): in a detached tree focus lands nowhere, and the test passes on
  nothing, as #1148's first did (2026-12-30). Prove it: break the code and see it fail.
- **A changed criterion is looked for by id in `tools/` and `tests/`** (`git grep MAP-578 tools tests`): the
  demo check that holds the old wording is changed with it, not found by the demo. Before a criterion's words or a value
  in a closed list change, `git grep` the quoted sentence or the value in `tests/`, `tools/` and `packages/`; before how
  something is drawn changes, its class in `tools/`, and run each check found (a name drawn in several elements read as
  broken, 21 minutes into a demo, 2027-01-01). For a component's new prop or
  layout, or a function's new argument (`git grep` its name in `tools/` too), commit, `yarn build:web`, then
  `node tools/ui-checks-for-diff.mjs origin/main`: it runs every standalone check that draws a changed file, which
  the typecheck doesn't see (#1183; two crashed on a prop, 2026-12-31).
- **After a rename, compare the number of tests run before and after:** a file the pattern no longer matches
  stops running, and nothing fails.
- **When a field or key is removed, `git grep` its name in the fixtures and recorded states too:** they go on
  carrying it, and a test that reads it there proves nothing: take it out, or record the state again (2027-01-02).
- **Words built from another part's string are tested with that part's real string,** never one made up for
  the test: a reason that already ended in a full stop got a second one (#942, #1023, 2026-12-29).
- **After a reload a check waits for the bar to be live, never only for a tab to exist:** until the game streams
  all five tabs stand there greyed (SHELL-24), so "Chat is there" passes with no AI, and a list read then names
  tabs the device hasn't got. `panelTabs` waits by itself (DEMO-81, 2027-01-01).
- **A page that polls and changes things is tested with its answers late, lost and out of order**
  (`packages/web/src/testing/heldPc.ts` holds each until the test lets it in): a lost read, an older
  read answered after a change, a second press before the first is answered, an answer after the page
  was left. Why: Share's tests answered at once, and a lost poll threw away a half-typed name (2026-12-29).
- **Omitted means omitted with everything on.** A test of what a decoder leaves out decodes with
  every source or group on; one that decodes the shipped set passes while that set is empty.
- **A gated test sweeps the run.** A test on a real run's snapshots decodes every snapshot, not
  only the frames it names, and takes its expectations from the input at test time: no position,
  count or total traced from the game written into the test.

Why: the mabelguide-ps1 v0.3.1 review (2026-12-14) found tests that passed with the read they
checked removed, a `null` state or an empty tracked set.

## Policy scans

A test or tool that scans the repo's files for a rule (no documents, no home folders, notices,
port draws, env reads) scans the tracked files **and the new ones git doesn't ignore**:
`git ls-files --cached --others --exclude-standard`, or `git grep --untracked`. A file is tracked
only once it's committed, so a scan of `git ls-files` or plain `git grep` never sees the file a
commit adds, and passes it. Each scanner takes the repo's root and has a test that runs it on a
temporary repo with a new file breaking the rule; that repo's git calls drop every `GIT_*`
variable (`outsideGit`), which a pre-commit hook sets to the outer repo. A new folder that is its
own git repo (a clone left in the tree) is listed as `name/` and not searched: ignore it.
Why: on 2026-12-16 `602cbf8` added `deploy/windows/README-tester.txt` (`tracked-documents`) and
`c6cbe34` added tests naming a home folder (`machine-paths`); both passed `check-and-commit` and
failed on CI. New files rather than `MABEL_COMMIT_PATHS` alone, so a plain `yarn check` sees
them too (`spec-trace` already did). The cost: another agent's new file in a shared tree can fail
your check; commit from a worktree then (`unattended-work.md`). `lint:caps` lints new files
too.

## Time under load

A full check runs while emulators, builds and other agents load the machine, so a test can't
assert on the wall clock, and a budget the test isn't about can't be tight.

- To test a time budget, inject the clock (`now`, fake timers) and assert on what the budget
  did: stopped, at which clock reading, by which check. A real watchdog you can't fake (Node's
  `vm` timeout) is asserted by the budget it was given, not by how long it took.
- A shell tool's wait that must run out is held by counting its sleeps (a `sleep` of the test's own first on
  the PATH), not by sitting through it: faster, and it fails when the wait is cut short, which "gave up after
  30 s" in the output doesn't (`tests/gs-shortcuts.test.ts`, 2026-12-29).
- A run over a disc is ended and started again, never paused to save load: its tests' time limits count on while it stands still (2027-01-01).
- A test about something else gets a budget with room for a loaded machine (seconds, not the
  production 250 ms); the budget is proved by its own test, on an injected clock.
- A test that runs a plugin's code in the core's sandbox and isn't about its budgets
  (`inspectPlugin`, `AssetSandbox`) passes it a clock that doesn't move (`now: () => 0`), every
  such call in the file. Why: on 2026-12-18, with the template's live test moved to one, its
  asset test still failed 1 run in 4 at a 50x slowed guest clock ("loading: interrupted").
- **One pass doesn't prove an intermittent failure gone.** Make it happen first (slow the page, step
  the clock) and see the fix stop it; else keep the ticket open until several runs pass where it
  failed. Why: a demo check failed again twice after a fix that had passed (2026-12-24, core #373).
- **Record what the page did before explaining a rare failure:** each press, what was shown, and when. And a retry never repeats
  a press that a second press undoes: on a slow page a check pressed a floor twice, and the Map's turn was blamed (MAP-620, 2027-01-02).
- vitest's timeout (30 s, `testTimeout` and `hookTimeout` in `vitest.config.ts`, or what the test names) holds a synchronous test too: one that finishes late
  fails. Why 30 s: on 2026-12-23 six ordinary tests that spawn a tool or walk the disk hit the
  5 s default in three loaded full checks, a different one or three each time, and stopped two
  deploys (#248); naming a timeout per test only moved the failure to the next one. A slow synchronous test (a sandbox filling its heap, a search over a whole
  run's snapshots) names its timeout, with room, and says it isn't a budget. Why: vitest 2 timed
  only async tests, so two 6-8 s tests failed on the move to vitest 5 (2026-12-13).
- Room is tens of seconds, not twice the time: a loaded check here also swaps, and a 150 ms
  test took 7 s (2026-12-17). A budget in code keeps time on the monotonic clock
  (`performance.now()`), never `Date.now()`: WSL steps the wall clock about 3.6 s every 36 s
  (measured 2026-12-17), which spent a 1 s budget in a sample that had run 63 ms (NETCMD-07,
  2026-12-16 and 17). Its test steps `Date.now` and checks the budget held.
- In the core's sources, daemon and drive, time goes through `@mabelguide/sources`' `clock.ts`:
  `monotonicMs` and `deadlineIn` for a duration, `wallClockMs` for a time of day (a timestamp
  shown or stored). ESLint refuses `Date.now` anywhere else there.
- A test waits for a process it started to be running (the exec done, the child there),
  polled with room, never for a fixed time: `gs-shortcuts.test.ts`'s 0.5 s ran out in a loaded
  check (2026-12-16, "nothing runs under the headless gamescope").
- A tool that acts machine-wide (gs-game counts and closes every RetroArch) is told, in a test,
  a name only the test's fakes have, and a fake it sends commands to listens on a port of its
  own (`GS_GAME_RETROARCH_PORT`), never RetroArch's 55355. Why: on 2026-12-16 another agent's
  RetroArch on the dev machine failed two checks, and the test's `gs-game quit` would have
  closed it.

- Test files run in parallel. A daemon a test starts takes port 0 and connects to the port it
  was given (`daemon.port`); `tests/test-ports.test.ts` fails on a random port draw. Why: on
  2026-12-10 two files' overlapping ranges killed a commit's check with EADDRINUSE.
  `yarn ui:demo` asks the system for a free port too (`MABEL_DEMO_PORT` overrides): with a
  fixed one, two runs at once (a worktree beside the main tree) shared a demo daemon and failed
  on each other's notes and pins (2026-12-12).
- **A `ui:demo` check shares its process with the other games' checks, which run beside it** (DEMO-69):
  what it counts or remembers sits in the function, never compared before and after in a module's
  variable, and WebKit's clipboard is taken in turn (DEMO-72). Why: the first run in parts failed on
  both (#914, 2026-12-28).

Why: on 2026-12-05 and 06 the endless-loop test (1963 ms against a 1000 ms bound), the builder
deadline (2 s) and the WebAssembly reach test (300 ms, first call compiling) failed in loaded
full checks and passed on rerun, blocking commits and deploys.

## Mutation testing (nightly, in GitHub Actions)

`.github/workflows/mutation.yml` runs Stryker (`stryker.config.mjs`) on the sdk, daemon and web
every night, and by hand from the Actions tab (never on a dev machine: `unattended-work.md`).
A **surviving mutant** is a change to the code that no test noticed: a test that can't fail.
The report (an artifact) and the job summary name each one, with its file and line.

- **Kill it with a test**: one that fails on the mutant and passes on the code (break the code by
  hand as above, watch it fail). Never lower `mutation-score-floor.json` to make a night green.
- The floor per scope only rises, and is the lowest score of three whole runs, rounded down (`docs/specs/mutation.md`): one run's
  own score leaves no room, so don't set it with `yarn mutation:floor <scope> --update` (2027-01-01). A run's report:
  `gh run download <run> -D reports/mutation`.
- A red night opens the issue "mutation: the nightly run is red"; the next green one closes it. A new
  scheduled job tells someone when it fails, in the change that adds it. Why: this one failed every
  night for its first eight and nobody knew (#1121).
- Spec: `docs/specs/mutation.md` (MUTATION-01 to 12).

## Coverage

Aim for 60% on new code. `yarn test:coverage` reports it. Floors are set per package as packages
are migrated, and only rise.

## Asking someone to check the live app

**The lead looks first, as a player.** Before the maintainer is asked to test a game, a fresh agent
that knows nothing of the work gets pictures of its real screens (a phone and an iPad, on the
player's own maps, every tab, the Map with a fight, a boss and a floor change on it) and answers,
with no code, spec or README to explain them:

- What is each thing, at a glance? A boss that looks like a chest fails, though its pin exists.
- What does each thing do when tapped? One that opens nothing, beside one that does, fails.
- Can I do what Next says with only what it lists and what I hold? Where would I get the rest?
- On the phone, is every way out of this place there by name, with enemies about? A pin in the data that
  nobody can see is a missing pin (Termina Field's four gates to town, 2026-12-27).
- Does "on" still hold after a reload, and after the phone was locked and opened again?
- What would I ask next, and does the screen answer it ("how do I get to that floor")? Is the place
  Missions sends me to on the Map, by name, on the phone too?
  Press Show on map there with only the earlier places reached, then find the way back to where he stands.
- Is any number wrong on something untouched (an enemy never hit, a count never started)?
- Did anyone ask for this? What nobody asked for is off, or isn't there.

Take the pictures at about six points from the first minutes to the last fight: at two points nobody saw
that the Map hides where Next is (#635, 2026-12-25).

One agent per game, given the pictures' folder only: at most 5 findings, and "none" is a good answer.
Only what stops a player or sends them wrong, never taste, polish or "could be misread"; the rest is
dropped, with no ticket. Why: asked for 15, a judge finds 15 (the maintainer, 2026-12-27: "I'm worried
you are searching for problems that aren't there"). Check each in the code before acting on it, for a judge can be wrong. A save
put together by hand sets the items, the visited areas and the beaten counts as well as the totals, or its
screens contradict each other or stand empty, and the
judge is told which save it is. The pictures come from the branch about to be released.

Its findings are fixed or ticketed first, and what the maintainer is asked to check is only what a
picture can't show. In the games being launched, a gap a README admits is a finding, not an excuse.
What the maintainer still finds is a miss of this pass: add the question that would have caught it,
in place of one that catches nothing. Why: on 2026-12-25 one evening's test of Majora's Mask and
Castlevania found six such faults, every one visible on the screen, after all checks had passed. The
first pass, that night, took two minutes a game to judge, and both judges put the same fault at or near the
top: an enemy's card that never says how to beat it.

**Try it the way the maintainer will, before asking.** The shortcut's own command, the installed version, the
save already loaded, and Mabel on the kind of device they hold (their iPad runs an old Safari), with the Map
seen drawing. Offer nothing until every part is in place, and ask for one short thing. Why: on 2026-12-29 they
were sent to Silent Hill, whose Map had only been seen in a laptop's browser and was empty on their iPad, and to
four games whose saves weren't there yet. "I'm not faffing around with this. I'll test it, if its a quick test only."

Name only what you've found in `packages/web/src`, with the file, and say how to make it show
(the state it needs). On 2026-11-29 a "check the magic bar's percentage" went to the maintainer for a bar
that doesn't exist: magic only feeds the "Refill Magic here?" chat chip. An invented check wastes
the tester's session and hides what really needs testing.

Say where and what exactly: the panel, the label as the UI writes it, what the value is (a count,
a time, a percentage) and when it changes. On 2026-12-05 a runsheet asked the maintainer to check Smash's
Break the Targets "times", but the pack records counts of targets, so they looked for a number that
was never there; and an F-Zero X record was "added" with no panel showing it (no layout listed
it). Read the pack's layouts and labels before writing the check.
