- **NEXT** (RELPAGE-20 to RELPAGE-25, #1433): `tools/gated-tests.mjs` keeps its record game by game. One game's failing test no longer costs the others their record, and a game with
  a failure is refused until a run of all its tests passes on that tree, with none skipped. A run with an error outside every test, or a file changed while it ran, records nothing and fails. `node tools/gated-tests.mjs run --only-gated --games <id>,<id>` runs only the games a release changes and adds them to the record of the same tree.
  A plain `yarn run check` with no disc set leaves a good record as it was. A "Not run" line may be written after the run: the record's tree leaves out `release-notes/`, so a disc or
  cartridge test that names that folder is refused. Settings read with `findLocalEnv('X')` are named when a test skips for want of them, and each game gets a line at the end. An older repo
  that has the 0.65.0 tool copies `tools/gated-tests.mjs`, `tools/gated-tests.d.mts` and `plugin/gated-tests.test.ts` from the template and nothing else; copying them changes the tree, so
  its next release needs a run of its own. A release already out keeps its record: nothing reads it again.
