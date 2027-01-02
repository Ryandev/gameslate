---
description: What to test, where tests live, test levels, and never weakening tests
---

# Testing

> The core repo's `.claude/rules/testing.md` (in the core repo), the parts a plugin needs, word
> for word: the sdk's template test fails when they drift. Paths are the core repo's, except those
> under `plugin/`, `tools/` and `verify/`, which are this repo's too.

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

## Acceptance criteria

What the maintainer asks for is written as criteria with ids in `docs/specs/` before it is built,
and every criterion is named by the test or offline check that holds it (`docs/specs/README.md`).
`tests/spec-trace.test.ts` fails on a criterion no test names. Why: until 2026-12-09 the requests
lived in the chat and fixes were checked by screenshot; listing them found two promised Settings
behaviours never built and the map ignoring beaten enemies' "hide" rule.

- A report becomes a criterion (or a corrected one), then a failing test, then the fix.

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

## Never weaken tests

- Never delete, skip or loosen a test to get green. Fix the code.
- Never change an assertion to match broken behaviour.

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
- A test about something else gets a budget with room for a loaded machine (seconds, not the
  production 250 ms); the budget is proved by its own test, on an injected clock.
- A test that runs a plugin's code in the core's sandbox and isn't about its budgets
  (`inspectPlugin`, `AssetSandbox`) passes it a clock that doesn't move (`now: () => 0`), every
  such call in the file. Why: on 2026-12-18, with the template's live test moved to one, its
  asset test still failed 1 run in 4 at a 50x slowed guest clock ("loading: interrupted").
- **One pass doesn't prove an intermittent failure gone.** Make it happen first (slow the page, step
  the clock) and see the fix stop it; else keep the ticket open until several runs pass where it
  failed. Why: a demo check failed again twice after a fix that had passed (2026-12-24, core #373).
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

Why: on 2026-12-05 and 06 the endless-loop test (1963 ms against a 1000 ms bound), the builder
deadline (2 s) and the WebAssembly reach test (300 ms, first call compiling) failed in loaded
full checks and passed on rerun, blocking commits and deploys.
