# The gaming PC as a check runner

Agents' full checks can run on the gaming PC (16 cores, 30 GB) instead of queueing for the
laptop's one slot: `yarn check-and-commit --remote -m "<message>" <path>...`, in the core or any
plugin repo. The criteria are `docs/specs/remote-check.md` (REMOTE-01 to 07). Decided by the
maintainer, 2026-12-23: "yes", to the runner in `~/gameslate-runner` on the PC, with Node there,
and checks pausing whenever a game runs.

## Using it

```sh
yarn check-and-commit --remote -m "fix(x): what changes" path/one path/two
# or, for every check-and-commit in this shell:
export GAMESLATE_CHECK_REMOTE=1
```

It needs `GAMESLATE_PC` (the PC as an ssh target): from the environment, the checkout's
`.env.local`, or the main checkout's `.env.local` when run from a worktree. With none it stops
before checking anything.

What happens, in order:

1. The laptop builds the tree the commit will have (HEAD plus the named paths: the tree
   `check-and-commit` hands the hook) and makes a commit object of it on HEAD. Nothing else goes:
   no untracked file, no staged file that isn't named, no ignored file (`.env.local`,
   `node_modules`, `dist`). The hook's secret check (`tools/secret-check.sh range`) reads the
   change first; on a token, nothing is sent.
2. `ssh <pc> gameslate-runner/bin/gs-check prepare <repo>`. If ssh can't connect, the check runs
   on the laptop instead, and says so. If the runner doesn't answer `ready`, it stops.
3. `git push` of that commit to the PC's mirror of the repo (`~/gameslate-runner/repos/<repo>.git`),
   as `refs/gameslate-runs/<run>`, with ssh's agent, X11 and port forwarding off. The mirror
   keeps the last run's base (`refs/gameslate/last-base`), so only the objects it lacks travel.
4. `gs-check run …` on the PC, its output streamed back. The runner waits while a game runs and
   for one of three slots, makes a clone of the mirror (`--shared`, borrowing its objects) with
   HEAD at the laptop's HEAD and the index and files at the pushed tree (and checks that it is
   that tree), copies `node_modules` from a cache per lockfile and root `package.json`, then runs
   `yarn install --immutable` and `yarn run check --no-wait` in the sandbox (below).
5. `gs-check result <run>`: only a record naming the same tree with status 0 passes. Then the
   commit is made on the laptop, with the usual refusals (the named files or HEAD moved during
   the check). The core's pre-commit hook then runs its token and pin checks but not its lint
   caps, which the check already ran on that tree (it skips them only for the tree
   `check-and-commit` hands it in `GAMESLATE_CHECKED_TREE`).

Differences from a local check, on purpose:

- Only the tree being committed is checked, not the whole working tree: another agent's
  unstaged edit in a shared checkout can't fail (or pass) your check.
- The environment is the runner's, not your shell's: a test gated on a variable for a local file
  (`describe.runIf(process.env.DEMO_ROM)`, `GAMESLATE_NETCMD_LIVE`) is skipped on the PC as it is
  in any shell without the variable. A change to what such a test covers is checked locally,
  with the files set (`testing.md`).
- The check runs in a bubblewrap sandbox (`tools/remote-check-sandbox.mjs`, REMOTE-06) that
  starts from nothing: the system's /usr and /etc read-only, an empty /tmp, Node, yarn, the
  runner's git identity, yarn's cache and the repo's mirror read-only, and the run's folder, home
  and temp folder read-write. Nothing else of the host's root: ChimeraOS mounts the btrfs top
  level, every home in it, at /frzr_root. It has namespaces of its own for processes, IPC and the
  network. So no test and no dependency's install script can read the player's GameSlate
  settings, paired devices, Steam login or `~/.ssh`, signal their games, read their shared memory,
  or reach the PC's loopback services (the GameSlate daemon treats a loopback caller as the player).
  Offline it has its own loopback and one made-up address, 192.0.2.1 (a documentation range),
  for the tests that need an address on the network; it reaches nothing. To make that address
  the outer sandbox is root of a user namespace of its own (which owns nothing of the host's);
  the check runs in an inner one as the player's uid with no capabilities. `gs-check ping`, which
  `yarn runner:setup` ends with, runs a probe in it and fails unless all of that holds.
- Only yarn's fetch (`yarn install --immutable --mode=skip-build`, which runs no package's
  scripts) has the network and may write yarn's cache. The install that runs the scripts, and the
  check, run offline with the cache read-only, so no package's code can poison the cache (yarn
  skips the checksum of an optional package it finds there) or send anything anywhere. What yarn
  itself runs from the tree (a `.yarnrc.yml`'s `yarnPath` or plugins) is the repo's own code,
  trusted as on the laptop.
- A check that failed after a pause runs again only once its files are put back to the commit
  sent (what it wrote, gone; the install kept).

Timings (2026-12-23, the core): a remote `check-and-commit` took about 2 minutes end to end
(the check on the PC about 115 s with `node_modules` from the cache, a minute more without),
using about 2 s of the laptop's CPU. A local `yarn check` of the same tree took 14 min 47 s,
about 8 of them queued behind two other agents' checks, and 775 s of CPU. A plugin repo's check
takes 11-35 s on the PC. The PC runs three at once.

## Games come first

Before a check starts, and every 5 s while it runs, the runner looks for a game: RetroArch,
RPCS3, Xenia, the native ports (`pd.x86_64`, `soh.elf`, `2s2h.elf`) by their executables, and
anything under Steam's launcher (`reaper SteamLaunch AppId=…`, which every Steam game and
non-Steam shortcut runs under, `gs-game launch` too). With one running, a check doesn't start, and
a running check is stopped with SIGSTOP to its own process group, then continued with SIGCONT when
the game ends. The game is never signalled. A paused check still holds its memory (about 5 GB at a
core check's peak); a check that failed after a pause runs once more, because the pause can run a
test past its timeout. The budget of two hours counts only running time.

## Setting it up

From the core, with the PC on: `yarn runner:setup` (`tools/runner-setup.mjs`). It copies the
runner's files (`tools/remote-check-runner.mjs` and the modules it imports, `tools/wait-for-quiet.mjs`,
`deploy/gs-check`, `deploy/gs-runner-shasum`) to the PC and runs `deploy/gs-runner-install.sh`
there, which ends by asking the runner itself (`gs-check ping`) and fails unless it answers, and:

- fetches Node 24.5.0 from nodejs.org, checked against the sha256 pinned in the script and the
  published `SHASUMS256.txt`, into `~/gameslate-runner/node` (only when the version differs);
- enables corepack's `yarn` shim in `~/gameslate-runner/shims` and fetches yarn 4.14.1 into
  `~/gameslate-runner/corepack`;
- writes a git identity for the checks' own test commits into `~/gameslate-runner/gitconfig`
  (the player's `~/.gitconfig` is never read by a check);
- puts a `shasum` shim on the checks' PATH (ChimeraOS has no perl `shasum`; the demo engine's
  scripts call it).

Run it again after changing any runner file. No sudo, nothing outside `~/gameslate-runner`:
deleting that folder undoes it all.

## What's in `~/gameslate-runner`

| Folder | What |
|---|---|
| `node/`, `shims/`, `corepack/`, `yarn-global/` | Node, yarn and yarn's package cache |
| `bin/gs-check`, `lib/` | the runner |
| `repos/<repo>.git` | a bare mirror per repo, named from its origin URL; never written by a check (read-only in the sandbox) |
| `runs/<run>`, `homes/<run>`, `temp/<run>` | one run's worktree, home and temp folder, removed when it ends |
| `cache/<repo>/<lockfile>-<package.json>` | `node_modules` saved after a fresh install, the newest three per repo |
| `slots/` | a marker per running check (at most three), like `wait-for-quiet`'s |
| `results/<run>.json`, `logs/<run>.log` | each run's record and full log, kept a week |

A runner killed outright leaves its run folders behind; the next run removes any no live slot
holds once they're ten minutes old. The folder is the player's alone (0700). A push whose `run` never started leaves a ref under `refs/gameslate-runs/` in the mirror,
which costs only its objects.

## When something goes wrong

- `the PC's runner didn't answer "ready"`: run `yarn runner:setup`.
- A check failing only on the PC: read its log, `ssh "$GAMESLATE_PC" cat gameslate-runner/logs/<run>.log`,
  and look for what the PC lacks (a tool on PATH, as `shasum` was). Add it to the runner's
  folder (a shim, as `deploy/gs-runner-shasum`) rather than to the system.
- `waiting for a slot`: three checks are running there already; it waits.
