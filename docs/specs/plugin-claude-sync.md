# plugins:claude --commit

`yarn plugins:claude --write --commit "<message>" [--trailer "<line>"] [--skip <repo>]`
(`tools/plugin-claude-sync.mjs`) commits and pushes the synced agent files of each plugin repo
itself, so no shell loop does (#176). Why: on 2026-12-21 a hand-written loop in zsh kept an
unquoted `$files` as one word, and all nine commits failed with a pathspec error.

- **PCSYNC-01** For each repo whose synced files changed, `--commit` commits exactly those paths
  through the repo's own check-and-commit, rebases onto the upstream and pushes, and prints
  `<repo>: pushed <sha>`. Paths reach it as an argv array, so a path with a space stays whole. A
  path with a CR or LF is refused by check-and-commit itself (its argument parser, so a shell's
  one-word list of paths can't pass) and the repo is reported `failed:` (PCSYNC-03); the
  template ships no such path.
- **PCSYNC-02** A repo whose to-be-synced paths hold uncommitted edits is skipped before anything
  is written there: the line reads `<repo>: skipped: uncommitted edits in <paths>` and the edits
  are untouched.
- **PCSYNC-03** A repo whose check-and-commit fails prints `<repo>: failed: <log path>`, nothing
  is pushed from it, and the other repos carry on; the log holds the check's output.
- **PCSYNC-04** `--commit` without `--write`, or without a message, is refused with exit 2.
- **PCSYNC-05** The push goes only where it is meant to. A repo is committed to only on `main`
  (its `origin/HEAD` branch when set) with upstream `origin/<same branch>`, and with no commit
  ahead of that upstream; otherwise the line reads `<repo>: skipped: <why>` and nothing is
  written there. The push is `git push origin HEAD:<branch>`, never a force.
- **PCSYNC-06** A failed run leaves nothing silent. A repo with an uncommitted tracked edit
  anywhere (which `pull --rebase` would refuse) is skipped before anything is written. A failed
  `pull --rebase` is aborted (`git rebase --abort`), and every `failed:` line names what is left
  behind: the unpushed commit's sha, or the uncommitted synced files. A rerun finds them again
  (an unpushed commit or uncommitted synced files in a repo that matches the template) and exits
  non-zero, never "every plugin repo matches". A repo that fails the run exits non-zero too.
- **PCSYNC-07** A `--commit`, `--trailer` or `--skip` whose value is missing or starts with `--`
  is refused with exit 2, naming the flag. `--skip <repo>` leaves that repo out. One repo whose
  git call throws is reported `failed:` and the others carry on.
