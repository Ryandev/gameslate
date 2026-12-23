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
- The check runs in a bubblewrap sandbox (`tools/remote-check-sandbox.mjs`, REMOTE-06): /home is
  empty but for the run's folder, home and temp folder and yarn's cache (read-write) and Node,
  yarn, the runner's git identity and the repo's mirror (read-only); /tmp and /run/user are empty;
  it has a pid namespace of its own. So no test and no dependency's install script can read the
  player's GameSlate settings, paired devices, Steam login or `~/.ssh`, reach their desktop
  session, or signal their games. What it keeps: the network (yarn fetches packages), so loopback
  reaches the PC's own services, which check their callers themselves.

Timings (2026-12-23): TIMINGS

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
