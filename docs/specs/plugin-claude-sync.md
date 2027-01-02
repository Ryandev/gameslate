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

- **PCSYNC-12** The repos beside the core are the folders named `gameslate-<id>` or
  `mabelguide-<id>` that hold a `plugin/manifest.json`, while the repos move one at a time; a link
  to one and a worktree of one are not visited. _(the rename, 2026-12-28)_
- **PCSYNC-13** `--skip <repo>` leaves that repo out whichever of its two names the flag or the
  folder has: a repo another agent owns stays left alone after its folder is renamed. _(the rename,
  2026-12-28)_

## The core's own copies, and what moves with them (#658)

`yarn plugins:claude` also keeps the files a plugin repo holds as copies of the core's own
(`CORE_COPIES` in `tools/plugin-core-copies.mjs`: the check-and-commit, remote-check, lease,
secret and identity checks, their tests, `.github/dependabot.yml`), which until 2026-12-26 were
updated by hand per repo. The table is the one the sdk's template tests read: a scaffold carries
each unchanged, and the sync brings an existing repo to it.

- **PCSYNC-08** A repo's copy of a file in `CORE_COPIES` follows the agent files' rule: a copy that
  matches an earlier version of the core's file is replaced, a missing one is written, one that
  matches no version is reported `edited` and left alone. `--write --commit` commits these paths
  with the rest. The sdk's template tests and the sync read the same table (the tests import it;
  none keeps a list of its own).
- **PCSYNC-09** A repo's `.mailmap`, hook, `vitest.config.ts`, `eslint.config.mjs`,
  `plugin/env-example.test.ts` and `plugin/sandbox-globals.test.ts` (`COMPANION_FILES`) are never
  written: a line of the template's that the repo's file lacks (not a blank line, a comment, or one
  holding a `{{` placeholder) is named as `<repo>: <file> lacks the template's line: <line>`, a
  missing file as `<repo>: <file> missing`, and either makes the run exit non-zero.
- **PCSYNC-10** `--repo <dir>` (repeatable) syncs that folder in place of every repo beside the
  core, a git worktree of a plugin repo included; a folder with no `plugin/manifest.json` is
  refused with exit 2, naming it.
- **PCSYNC-14** A repo's `.github/workflows/release.yml` follows the rule of PCSYNC-08 against the
  template's, with the plugin's id where the template says `{{id}}` (`FILLED_COPIES`). A repo with a step
  of its own there is reported `edited`: its copy is brought up to date by hand.
- **PCSYNC-15** A repo's `.github/workflows/ci.yml` is a companion of the template's (`COMPANION_FILES`), not a
  copy: a line of the template's that it lacks (the Node version, a step) is named as in PCSYNC-09 and
  nothing is written; a line the repo adds of its own is not named, and a current file names nothing.
- **PCSYNC-11** `yarn release-plugins` runs the sync's report on each repo it is about to release
  and says, before releasing, which are out of step and the command that updates them
  (`yarn plugins:claude --write`). It warns and goes on: a repo's edited copy can't be fixed by
  the release.
