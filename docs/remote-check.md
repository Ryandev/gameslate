# The gaming PC as a check runner

Agents' full checks can run on the gaming PC (16 cores, 30 GB) instead of queueing for the
laptop's one slot: `yarn check-and-commit --remote -m "<message>" <path>...`, in the core or any
plugin repo, and the core's demo too (`yarn ui:demo --remote`, below). The criteria are
`docs/specs/remote-check.md` (REMOTE-01 to 13). Decided by the
maintainer, 2026-12-23: "yes", to the runner in `~/mabel-runner` on the PC, with Node there,
and checks pausing whenever a game runs.

## Using it

```sh
yarn check-and-commit --remote -m "fix(x): what changes" path/one path/two
# or, for every check-and-commit in this shell:
export MABEL_CHECK_REMOTE=1
```

It needs `MABEL_PC` (the PC as an ssh target): from the environment, the checkout's
`.env.local`, or the main checkout's `.env.local` when run from a worktree. With none it stops
before checking anything.

What happens, in order:

1. The laptop builds the tree the commit will have (HEAD plus the named paths: the tree
   `check-and-commit` hands the hook) and makes a commit object of it on HEAD. Nothing else goes:
   no untracked file, no staged file that isn't named, no ignored file (`.env.local`,
   `node_modules`, `dist`). The hook's secret check (`tools/secret-check.sh range`) reads the
   change first; on a token, nothing is sent.
2. `ssh <pc> mabel-runner/bin/gs-check prepare <repo>`. If ssh can't connect, the check runs
   on the laptop instead, and says so. If the runner doesn't answer `ready`, it stops.
3. `git push` of that commit to the PC's mirror of the repo (`~/mabel-runner/repos/<repo>.git`),
   as `refs/mabel-runs/<run>`, with ssh's agent, X11 and port forwarding off. The mirror
   keeps the last run's base (`refs/mabel/last-base`), so only the objects it lacks travel.
4. `gs-check run …` on the PC, its output streamed back. The runner waits while a game runs and
   for one of three slots, makes a clone of the mirror (`--shared`, borrowing its objects) with
   HEAD at the laptop's HEAD and the index and files at the pushed tree (and checks that it is
   that tree), copies `node_modules` from a cache per lockfile and root `package.json`, then runs
   `yarn install --immutable` and `yarn run check --no-wait` in the sandbox (below).
5. `gs-check result <run>`: only a record naming the same tree with status 0 passes. Then the
   commit is made on the laptop, with the usual refusals (the named files or HEAD moved during
   the check). The core's pre-commit hook then runs its token and pin checks but not its lint
   caps, which the check already ran on that tree (it skips them only for the tree
   `check-and-commit` hands it in `MABEL_CHECKED_TREE`).

Differences from a local check, on purpose:

- Only the tree being committed is checked, not the whole working tree: another agent's
  unstaged edit in a shared checkout can't fail (or pass) your check.
- The environment is the runner's, not your shell's: a test gated on a variable for a local file
  (`describe.runIf(process.env.DEMO_ROM)`, `MABEL_NETCMD_LIVE`) is skipped on the PC as it is
  in any shell without the variable. A change to what such a test covers is checked locally,
  with the files set (`testing.md`).
- The check runs in a bubblewrap sandbox (`tools/remote-check-sandbox.mjs`, REMOTE-06) that
  starts from nothing: the system's /usr and /etc read-only, an empty /tmp, Node, yarn, the
  runner's git identity, yarn's cache and the repo's mirror read-only, and the run's folder, home
  and temp folder read-write. Nothing else of the host's root: ChimeraOS mounts the btrfs top
  level, every home in it, at /frzr_root. It has namespaces of its own for processes, IPC and the
  network. So no test and no dependency's install script can read the player's Mabel
  settings, paired devices, Steam login or `~/.ssh`, signal their games, read their shared memory,
  or reach the PC's loopback services (the Mabel daemon treats a loopback caller as the player).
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

## When the laptop vanishes

A check or a demo whose laptop loses power or its Wi-Fi closes nothing the PC can see, so a
watchdog on the laptop (started before the run, in a process group of its own) sends
`gs-check beat <run>` at once and every 15 s, which touches a lease file for the run. A run whose
lease file's time has not changed for 90 s (six beats, counted on the PC's monotonic clock, so a
step of its wall clock can't end a healthy run) stops its check and gives its slot back. A run
that never had a beat (no watchdog) is left alone. When the laptop wakes it reads the PC's
record, which says `ended: lease`, and tells you the PC heard nothing for 90 s: run it again
(REMOTE-24 to REMOTE-27).

## Games come first

Before a check starts, and every 5 s while it runs, the runner looks for a game: RetroArch,
RPCS3, Xenia, the native ports (`pd.x86_64`, `soh.elf`, `2s2h.elf`) by their executables, and
anything under Steam's launcher (`reaper SteamLaunch AppId=…`, which every Steam game and
non-Steam shortcut runs under, `gs-game launch` too). With one running, a check doesn't start, and
a running check is stopped with SIGSTOP to its own process group, then continued with SIGCONT when
the game ends. The game is never signalled. A paused check still holds its memory (about 5 GB at a
core check's peak); a check that failed after a pause runs once more, because the pause can run a
test past its timeout. The budget of two hours counts only running time.

## A silent check is stopped

A check that prints nothing for 5 minutes of running time (`SILENCE_LIMIT_MS`; pauses for a game
don't count, and a paused check is never stopped for this) is stopped, long before the two
hours (REMOTE-29, #668). A vitest worker that never yields can't be interrupted by vitest's own
30 s timeout: on 2026-12-26 one sat 16 minutes at 100% of a core with every file but one
reported. The limit is about 8 times the longest single file in a healthy local run (36 s; 154
files in 48 s). On the PC healthy checks take 28 to 134 s in all and a healthy core run reads 767 of 767 test files; the run that hung read 766 of 767, so the stop names exactly the one. Five minutes has plenty of room. The runner says `stopped: no output …` and names
the test files vitest hadn't reported (at most 20: vitest prints a file's line when it ends, so
a started file can't be told from a queued one, but with the other workers done only the hung
file is left). The run's record says `ended: silence`, and the laptop reports "stopped: no
output … run it again", never a failing test; a silent check is not run a second time on the
spot. If the same file is named in a second stop on the same repo, the text says it hung
before: that is a bug of its own to ticket, not a flake to rerun (REMOTE-30; the PC keeps
`hangs/<repo>.json` in the runner folder).

Only the player's games pause (REMOTE-14, #290). An agent's own `gs-game headless` run, in the dev
profiles, doesn't: it is known by proof, not by name. gs-game writes its gamescope's pid
(`~/.cache/mabel/headless/<appid>.pid`) and that process's start time beside it
(`<appid>.start`), and a game counts as an agent's only when it runs under a live gamescope
whose start time matches. Anything else, a stale or reused record included, is the player's
and pauses. While an agent's headless game runs, at most two checks run instead of three; a
running check is never stopped for it. A gs-game from before this (no `.start`) proves
nothing, so its games still pause until gs-game is deployed again.

To try a runner change before it lands, set `MABEL_RUNNER_DIR=mabel-runner-<name>` for
`yarn runner:setup` and the `--remote` command: the runner goes into `~/mabel-runner-<name>`
and the shared one is left alone. `yarn runner:setup` refuses to put unlanded runner files in the
shared folder, and unlanded sandbox code (`remote-check-sandbox.mjs`) in any. Both runners claim
slots in the shared folder's `slots/`, so the PC's limit of three (two beside an agent's headless
game) holds for both, and each leaves the other's checks out of its games. A developer's runner
refuses checks a day after its install (`deploy/gs-check`). Delete the folder when you're done.

## The demo on the PC

```sh
yarn ui:demo --remote            # the full offline demo, built and run on the PC
yarn verify --remote             # verify's check and demo on the PC; audit, build and the tests of local files stay here
yarn release-plugins --remote …  # the demo on the pins and the pin commit's check on the PC
```

The check half of `yarn verify --remote` is `tools/check-remote.mjs`: it sends HEAD's own tree to the PC, and runs
`yarn check` here instead, saying so, when the checkout has any change or new file HEAD lacks.

`MABEL_CHECK_REMOTE=1` does the same for `yarn ui:demo`. A demo over some games
(`MABEL_DEMO_GAMES`) or approving screenshots (`MABEL_APPROVE_BASELINES`) runs here, and
says so; so does one whose PC can't be reached.

**In parts** (#914, DEMO-69 to 74, `tools/demo-parts.mjs`): the demo, here and there, runs each game
as a part beside the others, with a demo daemon, a port and a Chromium of its own, over one build
and one WebKit. Four run at once on the PC, fewer on a smaller or busier machine (a part for every 4
threads and 2.5 GB free); `MABEL_DEMO_PARTS=1` runs a demo here in turn, to tell a check that minds
company from one that is broken. The log's `part <name> ended after N s` lines say where the time
went. What the parts share is a trap for a new check: WebKit's clipboard (take it through
`withClipboard`), and a module's own variables, which every part writes.

**Before a plugin's release** (REMOTE-32 to 35), build the plugin in its own repo, then, from a core
checkout:

```sh
MABEL_LOCAL_PLUGINS=/home/user/mabelguide-ps3/dist/ps3 yarn ui:demo --remote
```

The files of each `dist/<id>` named go with the tree (nothing else of the plugin's repo) into the
run's own folder on the PC, and the build there installs them over the pins. The core needs no
`yarn build` here first, and nothing queues on the laptop, unless the Doom extractor's plugin is
named: its check (DEMO-57) runs here on `dist/plugins/`, so build the core with the same variable
first (it refuses otherwise, and so does a demo that falls back to here with the PC off). Up to three run at once, from one checkout too: each one's screenshots come back into
`.harness/local-<id>/`. It never writes the demo stamp, so the pin still needs its own demo, and
`yarn verify` with the variable set runs its demo here: a deploy ships this checkout's `dist/`.

1. The laptop sends the tree the demo here would build from: HEAD's files with every tracked
   change and new file git doesn't ignore (as the policy scans see the tree), scanned for
   secrets, pushed like a check's. The checkout's own index isn't touched.
2. It starts its own WebKit server (`playwright run-server`, behind `tools/webkit-server.mjs`) in
   namespaces of its own (`unshare`: no network, a private `/home`, `/tmp` and `/mnt`, only Node,
   the checkout's `node_modules`, `tools/` and the browsers bound back read-only), listening on a
   unix socket, behind a random path, for one client; and ssh forwards a socket under the
   runner's `sockets/` on the PC to it (`-R <PC socket>:<laptop socket>`, the one forward this ssh
   asks for; still no agent or X11; refused if the ssh config would add its own). The gate in
   front lets one connection through, and only Playwright's WebKit connect that exposes no
   network but the browser's loopback, with no launch options of its own. The path goes to the
   runner on stdin. WebKit runs here because the PC's won't start: its
   software rendering finds no EGL driver on ChimeraOS's Mesa (2026-12-23). Chromium runs there.
3. On the PC, as for a check: games first, a slot, the run's folder at that tree, the install.
   Then the runner checks the browsers it installed are the tree's Playwright's, and fetches the
   plugin releases the tree's `plugins.lock.json` pins (read from the mirror; only GitHub release
   URLs, each kept only on the lock's sha256, cached in `presets/`), into a folder of its own
   (`run-presets/<run>`) that the sandbox sees read-only and the build reads through
   `MABEL_PRESETS_DIR`. Then, in the offline sandbox, `yarn run build` and
   `node tools/ui-check-demo.mjs` (once: the laptop's WebKit takes one connection, so a demo that failed after a pause for a game says to run it again). Only that step is told
   the socket and the path; the install before it never is. The demo reaches the laptop's WebKit through the socket (`tools/demo-webkit.mjs`),
   which loads the demo's pages from the sandbox's loopback through that connection.
4. The run's screenshots (plain PNGs at the top of its `.harness/`, read without following a
   link) come back into this checkout's `.harness/`, passed or failed.
5. The demo stamp (what the hook reads before a pin commit) is written here only when the PC's
   record says the demo passed on the tree sent and the demo there stamped that tree's lock.

**When the connection drops** (REMOTE-36 to 42), a cable in or out, or Wi-Fi gone, the demo waits up to
ten minutes in all for the PC to answer, ends the run that was cut off, and goes on in a new one with a
fresh WebKit, twice at most. It installs and builds again; parts that had passed whole are kept when the
build comes out the same, and the rest run from their beginning. The last lines say what was started
again and why. Read `tools/remote-check-resume.mjs` first: every rule on what may go on and what counts
as a pass is there. The demo writes what happened to `.cache/demo-progress.json`
(`tools/demo-progress.mjs`), and the PC keeps it in the run's record. A failure while the link is down
could be the link's: if the check had WebKit in use and WebKit doesn't answer within 10 s, it is set aside and
named, and its part starts over. A new check that must meet something in some game says so with
`reach` (`tools/demo-reach.mjs`), never a variable of its own, or a kept part's count is lost. A plain
check (`check-and-commit --remote`) has no parts to keep: run it again. **A pass is final only when nothing
more can be heard of it**: a wait a check leaves on a WebKit page is heard when the page closes, so a part
that ends with one open gets its pass at the end. A new check closes its pages, or its part is never kept.
A promise left with no page open can't be seen, and its part is kept: a check never leaves one.

The approved screenshots (`tests/ui-baselines/`, Chromium) match on the PC as here: the web app
carries its own fonts. Never approve new baselines from a PC run to get round a difference; say so
and look at the fonts.

What the tree's demo can reach here: one WebKit, in namespaces that hold none of this user's
files (empty folders over `/home`, `/tmp`, `/mnt`, `/var/tmp`, `/dev/shm`, `/run`, `/opt`, `/srv`,
`/media` and `/snap`) and no network, with every capability dropped (`setpriv`) so nothing in it
can undo those mounts; it drives it as the demo here would. On the PC, the socket is a file under
the runner's `sockets/` (mode 0700), and the path is in the demo step's environment: any process
of the PC's user could read it and connect first while the build runs. The gate takes one
client, only as a WebSocket upgrade with nothing sent behind it, and passes nothing more until
run-server has switched to WebSocket; whoever wins gets that WebKit, which sees nothing of the
laptop's, and the demo then fails.

Everything the runner itself does to the run's folder, outside the sandbox, only reads it and
never through a link (screenshots, the stamp). The run's `.git` stays writable to its steps: a
repo's postinstall sets its own git config there (`git config core.hooksPath .githooks`, with no
`|| true` in six repos), and a read-only `.git` failed those installs (2026-12-23). What the
runner's own git reads from it after a step, in the reset before a check's rerun, is #285.

## Setting it up

From the core, with the PC on: `yarn runner:setup` (`tools/runner-setup.mjs`). It copies the
runner's files (`tools/remote-check-runner.mjs` and the modules it imports, `tools/wait-for-quiet.mjs`,
`deploy/gs-check`, `deploy/gs-runner-shasum`) to the PC and runs `deploy/gs-runner-install.sh`
there, which ends by asking the runner itself (`gs-check ping`) and fails unless it answers, and:

- fetches Node 24.5.0 from nodejs.org, checked against the sha256 pinned in the script and the
  published `SHASUMS256.txt`, into `~/mabel-runner/node` (only when the version differs);
- enables corepack's `yarn` shim in `~/mabel-runner/shims` and fetches yarn 4.14.1 into
  `~/mabel-runner/corepack`;
- writes a git identity for the checks' own test commits into `~/mabel-runner/gitconfig`
  (the player's `~/.gitconfig` is never read by a check);
- puts a `shasum` shim on the checks' PATH (ChimeraOS has no perl `shasum`; the demo engine's
  scripts call it), and a `busctl` that answers as a system bus with no avahi (the sandbox has no
  system bus; the daemon asks avahi for the PC's name before it lets the network in);
- installs the demo's Chromium into `~/mabel-runner/browsers` with the laptop's own Playwright
  (`node_modules/playwright-core`, copied across to `~/mabel-runner/playwright-core`). Run the
  setup again after a Playwright upgrade: a demo on a newer Playwright fails naming the browser
  it lacks.

Run it again after changing any runner file. No sudo, nothing outside `~/mabel-runner`:
deleting that folder undoes it all.

## What's in `~/mabel-runner`

| Folder | What |
|---|---|
| `node/`, `shims/`, `corepack/`, `yarn-global/` | Node, yarn and yarn's package cache |
| `bin/gs-check`, `lib/` | the runner |
| `repos/<repo>.git` | a bare mirror per repo, named from its origin URL; never written by a check (read-only in the sandbox) |
| `runs/<run>`, `homes/<run>`, `temp/<run>` | one run's worktree, home and temp folder, removed when it ends |
| `cache/<repo>/<lockfile>-<package.json>` | `node_modules` saved after a fresh install, the newest three per repo |
| `slots/` | a marker per running check (at most three), like `wait-for-quiet`'s |
| `results/<run>.json`, `logs/<run>.log` | each run's record and full log, kept a week |
| `results/<run>-shots/` | a demo's screenshots, for the laptop to fetch, kept a week |
| `browsers/`, `playwright-core/` | the demo's Chromium (read-only to a run), and the Playwright that installed it |
| `presets/<sha256>.zip` | plugin releases fetched for demos' builds, by sha256 |
| `run-presets/<run>/` | a demo's releases as the build looks for them, and in `local/` the unreleased builds sent with it; read-only to its sandbox; removed with the run |
| `browsers/.playwright-version` | the Playwright that installed the browsers; a demo of another fails, naming `yarn runner:setup` |
| `sockets/<run>.sock` | a demo's forwarded socket to the laptop's WebKit, while it runs |

A runner killed outright leaves its run folders behind; the next run removes any no live slot
holds once they're ten minutes old. The folder is the player's alone (0700). A push whose `run` never started leaves a ref under `refs/mabel-runs/` in the mirror;
the next `prepare` removes those a week old.

## When something goes wrong

- `the PC's runner didn't answer "ready"`: run `yarn runner:setup`.
- A check failing only on the PC: read its log, `ssh "$MABEL_PC" cat mabel-runner/logs/<run>.log`,
  and look for what the PC lacks (a tool on PATH, as `shasum` was). Add it to the runner's
  folder (a shim, as `deploy/gs-runner-shasum`) rather than to the system.
- `waiting for a slot`: three checks are running there already; it waits.
