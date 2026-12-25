# Nightly property tests

The maintainer, 2026-12-22 (#232): property tests (fast-check) run on everything that reads bytes
or messages GameSlate doesn't control, nightly in GitHub Actions like mutation testing, never on
a dev machine, with a fixed seed per night recorded in the summary. A failure opens an issue with
the shrunk input as hex; each find becomes a normal regression test. The tests themselves are the
`*.fuzz.test.ts` files; this spec holds the nightly run.

- **FUZZ-01** A scheduled GitHub Actions workflow, nightly and by hand, runs every
  `*.fuzz.test.ts` with a much larger run count than the normal check, with a time limit, and
  never two runs at once.
- **FUZZ-02** A night's seed is its UTC date as a number (2026-12-25 is 20261225), so a night is
  repeatable, and the seed is written to the run's summary. A manual run may name its own seed.
- **FUZZ-03** A failing night opens one issue, titled `fuzz: <seed>`, whose body carries the
  seed, the failing test files and each shrunk input as hex, so it can be run again and written
  down as a regression test. A night already reported opens no second issue.
- **FUZZ-04** Nothing the failing test printed reaches the issue as text: only digits, hex and
  the names of `*.fuzz.test.ts` files do (the log holds what a parser was fed). Only files on
  a `FAIL` line are named: the verbose log lists passing files too.
- **FUZZ-05** The job that writes issues checks out and runs nothing of the repo's; the job that
  runs the tests has a read-only token.
- **FUZZ-07** A night that selects no test file fails as its own error ("no property tests
  selected"), opening no issue as if it had found an input; and the file filter the workflow
  gives vitest selects every `*.fuzz.test.ts` file and no other. A manual run's run count is a
  positive whole number or it is refused, as the seed is.

## Not built yet

- _FUZZ-06 (not built: a change to the sdk template, synced to the plugin repos) The plugin
  template carries a harness for a plugin's own parsers (PVR, PRS and so on)._
