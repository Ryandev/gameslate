# plugins:claude --commit

`yarn plugins:claude --write --commit "<message>" [--trailer "<line>"] [--skip <repo>]`
(`tools/plugin-claude-sync.mjs`) commits and pushes the synced agent files of each plugin repo
itself, so no shell loop does (#176). Why: on 2026-12-21 a hand-written loop in zsh kept an
unquoted `$files` as one word, and all nine commits failed with a pathspec error.

- **PCSYNC-01** For each repo whose synced files changed, `--commit` commits exactly those paths
  through the repo's own check-and-commit, rebases onto the upstream and pushes, and prints
  `<repo>: pushed <sha>`. Paths reach it as an argv array, so a path with a space or a newline
  stays whole.
- **PCSYNC-02** A repo whose to-be-synced paths hold uncommitted edits is skipped before anything
  is written there: the line reads `<repo>: skipped: uncommitted edits in <paths>` and the edits
  are untouched.
- **PCSYNC-03** A repo whose check-and-commit fails prints `<repo>: failed: <log path>`, nothing
  is pushed from it, and the other repos carry on; the log holds the check's output.
- **PCSYNC-04** `--commit` without `--write`, or without a message, is refused with exit 2.
