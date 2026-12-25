- **NEXT** (REMOTE-17): the plugin template's `tools/remote-check.mjs` (and its `.d.mts` and test) is the
  core's again, and the template gains `tools/remote-check-watch.mjs` (+ `.d.mts`, test): stopping a
  `check-and-commit --remote` stops its run on the PC. An existing plugin repo copies the four tool files
  and the two tests by hand; no `minSdk` needed.
