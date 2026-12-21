# Nightly mutation testing

The maintainer, 2026-12-21 (#178): mutation checks run nightly in GitHub Actions, not locally.
Why: "falsifiable" is the property GameSlate checked only by hand (`testing.md`: break the code,
watch the test fail); on 2026-12-20 the #137 check passed without its fix three times before that
was caught. The dev machine has 11 GB, and the last local run (2026-12-06 to 07) ended with a
runaway watchdog killing about 650 test runs (`unattended-work.md`).

- **MUTATION-01** A scheduled GitHub Actions workflow, nightly and by hand, runs Stryker (the
  vitest runner) on the sdk, the daemon and the web app, each its own job with a time limit, and
  never two runs of one branch at once.
- **MUTATION-02** Each job uploads Stryker's HTML and JSON report as an artifact and writes the
  score and the surviving mutants to the job summary.
- **MUTATION-03** A scope's score below its floor in `mutation-score-floor.json` fails that
  night's run; it blocks no pull request and no commit.
- **MUTATION-04** A floor only rises: updating it from a run raises it to the score, and leaves
  it alone when the score is lower.
- **MUTATION-05** The score is Stryker's own: mutants killed or timed out, over those and the
  ones that survived or no test reached; compile errors and ignored mutants don't count. The
  score is compared with its floor unrounded (79.96 is below a floor of 80); a floor is stored cut
  down to 2 decimals, never up.
- **MUTATION-06** A workflow file GitHub would reject (a bad expression, a context a key can't
  read) fails the pull request's CI: every file in `.github/workflows/` is linted with actionlint,
  pinned by version and by the sha256 of its download. Why: #195's first version held a job `if`
  reading `matrix`, which no run would have started with (found by review, 2026-12-21).

## Design calls made while building (2026-12-21, for the maintainer's review)

- **The floors start at 0.** No run has measured them yet; a number made up here would be a
  guess that either fails the first night or hides a weak score. One manual run of the workflow
  (all scopes), then `node tools/mutation-floor.mjs <scope> --update` from each report, sets them.
- **Only the scope's own tests run** (`vitest.mutation.config.ts`): Stryker's dry run needs the
  suite green, and the whole repo's holds tests that read the machine (tests that need a built
  demo or Windows) and have nothing to say about a mutant.
- **Incremental mode, kept in the Actions cache** (`stryker.config.mjs`): only mutants whose code
  or tests changed since the last night are re-run, so the daemon and the web app fit the limit
  after their first, long run.
- **The plugin repos** (n64, ps1 first, through the sdk template) are a later change.
