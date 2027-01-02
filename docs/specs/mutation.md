# Nightly mutation testing

The maintainer, 2026-12-21 (#178): mutation checks run nightly in GitHub Actions, not locally.
Why: "falsifiable" is the property Mabel checked only by hand (`testing.md`: break the code,
watch the test fail); on 2026-12-20 the #137 check passed without its fix three times before that
was caught. The dev machine has 11 GB, and the last local run (2026-12-06 to 07) ended with a
runaway watchdog killing about 650 test runs (`unattended-work.md`).

- **MUTATION-01** A scheduled GitHub Actions workflow, nightly and by hand, runs Stryker (the
  vitest runner) on the sdk, the daemon and the web app, each split into parts
  (`tools/mutation-scopes.mjs`), a job with a time limit per part, and never two runs of one
  branch at once.
- **MUTATION-02** Each part uploads Stryker's HTML and JSON report as an artifact; the job that
  judges them writes each scope's score, its surviving mutants and how many mutants were left out
  (static, errored) to the job summary.
- **MUTATION-03** A scope's score below its floor in `mutation-score-floor.json` fails that
  night's run; it blocks no pull request and no commit.
- **MUTATION-04** A floor only rises: updating it from a run raises it to the score, and leaves
  it alone when the score is lower.
- **MUTATION-05** The score is Stryker's own: mutants killed or timed out, over those and the
  ones that survived or no test reached; compile and run-time errors and ignored mutants don't
  count. The
  score is compared with its floor unrounded (79.96 is below a floor of 80); a floor is stored cut
  down to 2 decimals, never up.
- **MUTATION-06** A workflow file GitHub would reject (a bad expression, a context a key can't
  read) fails the pull request's CI: every file in `.github/workflows/` is linted with actionlint,
  pinned by version and by the sha256 of its download. Why: #195's first version held a job `if`
  reading `matrix`, which no run would have started with (found by review, 2026-12-21).
- **MUTATION-07** A scope is scored on all its parts together, against its one floor; with a part's
  report missing, a part with no mutant that counts, or no mutant killed or timed out in the whole
  scope, it has no score and the run fails: that night tested nothing. Each part's verdicts are saved for the next
  night, which re-runs only the mutants whose code or tests changed.
- **MUTATION-08** A red night opens one issue, "mutation: the nightly run is red", or updates it,
  and the next green one closes every one that is open. Only whole runs on `main` do. Only the Actions bot's own
  issues count, known by their author in gh's answer: `gh issue list --app` found none of them, so each red night
  opened another (#1461 and #1601, 2027-01-02). Why (#1121): the run failed every
  night from its first, 2026-12-22, to 2026-12-29, and nobody was told.
- **MUTATION-09** A test file that can't pass on code Stryker has rewritten is left out of the
  mutation run by name, with its reason (`LEFT_OUT` in `vitest.mutation.config.ts`), and still
  runs in every `yarn test`.
- **MUTATION-10** No test can signal its own process group or everything: in the test's own process
  `process.kill` takes a named process or group and refuses 0, 1, -1 and what is no whole number
  (`tests/safe-kill.ts`). A program a test starts isn't covered. Why: a mutant that never started
  the wrapped game left a test without its child's pid, and its `?? 0` stopped the whole GitHub
  runner (2026-12-29); an ordinary failure of that test would have stopped the session it ran in.
- **MUTATION-11** In the mutation run a test that reads a package's source file as text with
  `readFileSync` reads the original, not Stryker's rewritten copy (`tests/mutation-originals.ts`),
  and a package can be compiled (`disableTypeChecks`), so neither kind of test stops the night. The
  mutated packages' tests use no other file read (`readFile`, `?raw`), which would get the copy.
- **MUTATION-12** Sunday's night is a full one: every mutant is tested again, with no saved verdict
  reused, and so is a manual run started with `force`. Why: Stryker reuses a kill while the mutant's
  code and the killing test's own lines are unchanged, so on the other nights a weakened helper,
  fixture, `testing/` fake, `packages/sources`, `yarn.lock` or config doesn't show.
- **MUTATION-13** A test of how much a built file weighs holds its limit wherever the file is built from what we
  wrote, and has none where the build took in Stryker's counting code (`sizeCap` in
  `packages/sdk/src/host/testing/size-cap.ts`); everything else it checks of the file it checks there too. Why: a
  plugin's game file of under 40,000 bytes weighed 49,013 on rewritten code, and stopped a part of the sdk's night
  (2027-01-01); the guest's own cap (TEMPLATE-32) would have stopped it next.

- **MUTATION-14** A test file imports what it tests at its top. Loading a module inside a test, anew
  (`vi.resetModules`) or by a plain `import()`, which loads it there when the file hadn't yet, is only for a file named
  with its reason in `tests/mutation-loads-anew.test.ts`; one that needs the whole wrapper or server anew is a file of
  its own, which has them to itself. Why: code that runs as a file loads is left out of the score while no test runs it, and
  counts as soon as one does, with that one as its only judge. One test of a mistyped command loaded the whole wrapper
  again, 421 such mutants came into the daemon's score as survivors, and it fell from 79.58% to 78.55% with its tests no
  weaker (#1601, 2027-01-02). A plain import of the whole server in one test brought 46 more.

## Design calls made while building (2026-12-21, for the maintainer's review)

- **The floors started at 0** until runs had measured them: a number made up here would have been a
  guess that either fails the first night or hides a weak score.
- **Only the scope's own tests run** (`vitest.mutation.config.ts`): Stryker's dry run needs the
  suite green, and the whole repo's holds tests that read the machine (tests that need a built
  demo or Windows) and have nothing to say about a mutant.
- **Incremental mode, kept in the Actions cache** (`stryker.config.mjs`): only mutants whose code
  or tests changed since the last night are re-run. Its limit, and the weekly full night that
  answers it: MUTATION-12.
- **What the score leaves out (2026-12-30, #1121).** Mutants in code that runs once, as its file
  loads (schemas, tables): no one test owns them, so each would run every test, and on the web they
  were 8% of the mutants and three quarters of the time. And what only the two files in `LEFT_OUT`
  would notice shows as a survivor. Mutants that broke the run itself (errored) aren't counted
  either: no test judged them. On 2026-12-30 that was 4,792 static and 34 errored.
- **The first floors (2027-01-01) are the lowest of three whole runs, rounded down to a whole number:**
  sdk 66, daemon 79, web 76. A score wobbles by some tenths from run to run, and a floor set to one run's
  own score, as `--update` sets it, has no room for that: the next ordinary night would open a false alarm.

  | Run | sdk | daemon | web |
  |---|---|---|---|
  | 2026-12-30, the first | 66.62% | 79.17% | 76.24% |
  | 2026-12-30, 52711604747 | 67.02% | 79.5% | 76.54% |
  | 2027-01-01, 53153199723 | 68.70% | 79.58% | 77.10% |
- **The plugin repos** (n64, ps1 first, through the sdk template) are a later change.
