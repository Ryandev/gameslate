# Remote checks on the gaming PC

`yarn check-and-commit --remote -m "<message>" <path>...` (or `GAMESLATE_CHECK_REMOTE=1`) runs
the full check on the gaming PC and commits here, as the local one does, only on its pass
(`tools/remote-check.mjs` here, `tools/remote-check-runner.mjs` on the PC; the runbook is
`docs/remote-check.md`). Decided by the maintainer, 2026-12-23: "yes", to a runner in
`~/gameslate-runner` on the PC with Node installed there, and checks pausing whenever a game runs.
Why: the laptop runs one full check at a time, which held the team to about four agents.

- **REMOTE-01** The tree checked on the PC is the tree the commit will have: HEAD plus the named
  paths as they are on disk, the same tree the hook is handed. An untracked file, or a staged one
  that isn't named, doesn't go, and nothing goes when the hook's secret check refuses the change.
  On the PC the check's folder has HEAD at the laptop's HEAD and its
  index and files at that tree, and a folder holding any other tree is refused before anything
  runs.
- **REMOTE-02** Nothing is committed unless the PC's check exits 0 and the PC's own record of the
  run names that same tree as passed: a failing check, a failed push, a dropped connection, or a
  missing or different record commits nothing, and says which. A check whose laptop has gone is
  stopped on the PC. The local refusals (the named files or HEAD moved during the check) hold as
  before.
- **REMOTE-03** When the PC can't be reached (ssh fails before anything is sent) the check runs on
  the laptop instead, and says so. When the PC answers but its runner isn't set up, nothing is
  checked or committed, and the message says to run `yarn runner:setup`.
- **REMOTE-04** No text of a path reaches the PC's shell: the paths go base64-encoded, the laptop
  sends only arguments of a safe alphabet, and the runner refuses any argument outside its
  pattern.
- **REMOTE-05** Games come first. A check doesn't start while a game runs on the PC (an emulator or
  native port, known by its executable, or anything under Steam's launcher), stops (SIGSTOP of its
  own process group, never a signal to anything else) when one starts, and continues when it ends;
  the check's own processes are never taken for a game. A check that failed after a pause runs
  once more, since the pause can time a test out, on the commit's files put back first (what the
  first run wrote, gone); when they can't be, it doesn't run again.
- **REMOTE-06** A check on the PC runs in a sandbox (bubblewrap) that starts from nothing: the
  system's /usr and /etc and the runner's tools read-only, its own run's folders read-write, an
  empty /tmp, and its own processes, IPC and network; with a home, temp and XDG folders of its own
  and none of the ssh session's variables. Only yarn's fetch, which runs no package's scripts, has
  the network and may write yarn's cache. So neither a test nor a dependency's install script can
  read or write the player's files, signal their games, reach the PC's loopback services or
  poison the cache for the next check. Why: the security reviews of 2026-12-23.
- **REMOTE-07** At most three checks run on the PC at once; the others wait for a slot and say so.

Not built: `ui:demo`, `verify` and `release-plugins` run on the laptop only (#254).
