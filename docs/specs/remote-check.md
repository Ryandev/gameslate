# Remote checks on the gaming PC

`yarn check-and-commit --remote -m "<message>" <path>...` (or `MABEL_CHECK_REMOTE=1`) runs
the full check on the gaming PC and commits here, as the local one does, only on its pass
(`tools/remote-check.mjs` here, `tools/remote-check-runner.mjs` on the PC; the runbook is
`docs/remote-check.md`). Decided by the maintainer, 2026-12-23: "yes", to a runner in
`~/mabel-runner` on the PC with Node installed there, and checks pausing whenever a game runs.
Why: the laptop runs one full check at a time, which held the team to about four agents.

- **REMOTE-01** The tree checked on the PC is the tree the commit will have: HEAD plus the named
  paths as they are on disk, the same tree the hook is handed. Its node_modules come from a cache
  keyed by its lockfile and every package.json in it. An untracked file, or a staged one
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
- **REMOTE-14** Only the player's games pause checks and demos (#290, decided by the lead on
  2026-12-23: the maintainer's rule is that their play comes first, and an agent's headless run
  in the dev profiles isn't their play). A game is an agent's only on proof: it runs under, or in
  the session of, the gamescope `gs-game headless` recorded, and that record names a live
  gamescope with the start time gs-game wrote beside its pid, leading its own session, started
  with `--backend headless` (so a record naming the player's own gamescope proves nothing). No
  record, a record with no start time or another one (a
  reused pid), and a game anywhere else are the player's, and pause; with both kinds running, the
  player's pauses. A process's name, arguments or environment prove nothing. While an agent's
  headless game runs, at most two checks run (memory); a third waits, and no running check is
  stopped for it. The limit is the PC's: every runner folder (the shared one and a developer's
  own) claims slots in the shared one's `slots/`, and leaves every runner's checks out of its
  games. A developer's runner takes the landed sandbox only, and no checks a day after its
  install.
- **REMOTE-16** The reset before a rerun never reads the run's own `.git` (#285). The check wrote
  into that folder, so its `.git/config` or `.git/info/attributes` may name a filter driver or
  other config that git would honour outside the sandbox. The reset's git runs against the
  runner's mirror (`--git-dir`), with an index of the runner's own outside the run's folder and
  the run's folder only as `--work-tree`; a filter planted in the run's config doesn't run. Its
  `HOME` and `XDG_CONFIG_HOME`, which the check can write, point at an empty folder of the
  runner's own (made and removed with the index's), so the check's `git/attributes` and
  `git/ignore` are not read either.
- **REMOTE-17** Stopping `check-and-commit --remote` here (Ctrl-C, SIGTERM, SIGHUP, SIGKILL, or an
  exit with the run live) tells the PC to stop that run, so it gives its slot back at once and
  not at its next write to a closed channel (a quiet check, or a run waiting for its turn, never
  writes). A watchdog process of its own group, started before the PC's `run` and holding a pipe
  from this process, sends `gs-check cancel <run>` when the pipe closes without the word `done`;
  this process says `done` when the run has ended, so a finished run is never cancelled. The
  watchdog is a separate process because the check runs under `spawnSync`, which no signal
  handler here can interrupt, and a second signal reaches only this process, never the watchdog.
- **REMOTE-18** `gs-check cancel <run>` ends only that run: it reads the pid and process start
  time the run recorded in its own `pids/<run>.json`, and signals that pid with SIGTERM only
  when its start time is still the recorded one (a reused pid is never signalled), whereupon the
  runner stops the check's process group as for a closed connection. It never matches by name
  and never touches another run. It does nothing, and says so, for a run with a result, a run
  with no record, or a record whose process has gone; sent twice, the second changes nothing.
- **REMOTE-19** A cancel that reaches the PC before its run has started leaves a mark
  (`pids/<run>.cancelled`) and the run, when it starts, exits 1 without taking a slot or
  running anything. A cancel for a run that already has a result leaves no mark.

- **REMOTE-24** A run whose laptop has vanished (power lost, Wi-Fi gone: nothing closes the pipe
  or the ssh channel, so REMOTE-17's cancel can't arrive) ends by itself. The laptop's watchdog
  sends `gs-check beat <run>` every 15 s, which touches the run's lease file
  (`pids/<run>.lease`); a run whose lease exists and whose file time has not changed for more
  than 90 s (six beats), counted on the PC's monotonic clock from the poll that saw it change,
  counts as abandoned like a closed connection: the check's process group is stopped and the
  slot is given back. A step of the PC's wall clock never ends a run, since the file time is
  only compared with itself. The runner reads the lease on the same poll as its other
  abandonment checks, with no clock but the one it is given. This holds for a check and for
  `ui:demo --remote` alike: the demo starts the same watchdog before its run.
- **REMOTE-25** A run whose lease was never touched is never ended for that: a watchdog that
  failed to start, or a beat that hasn't arrived yet, leaves the run as REMOTE-17 had it. `beat`
  does nothing for a run that has a result, takes a run id only, and never signals a process.
  A run's lease goes with its pid record when it ends.
- **REMOTE-26** The watchdog beats at once and then every 15 s while it waits for `done`, one ssh
  at a time with a time limit, and stops beating when the pipe closes; a beat that fails (no
  link) is only missed, never fatal.
- **REMOTE-27** A run ended for its lapsed lease records why: `ended: 'lease'` in its result and
  in the attempt it stopped, never "the laptop closed the connection" (a closed connection is
  not a lapse). When the laptop comes back, whether its ssh reports the check's own exit status
  or a lost connection, it reads that record and says the PC heard nothing from this laptop for
  90 s and the check should be run again, never only "failed (exit 143)".
- **REMOTE-28** With no clock passed in, the lease's 90 s is counted on the monotonic clock, in
  `leaseWatcher` and in `withLease` alike: a wall clock that steps forward (WSL does, about 3.6 s
  every 36 s) between two polls ends no run.

## The demo on the PC (#254)

`yarn ui:demo --remote` (or `MABEL_CHECK_REMOTE=1`; `yarn verify --remote` and
`yarn release-plugins --remote` pass it on) builds and runs the whole offline demo on the PC's
runner (`tools/remote-demo.mjs` here, the runner's demo job on the PC). Chromium runs on the PC;
WebKit, whose software rendering finds no EGL driver there, runs on the laptop and is driven
from the PC through a socket the laptop's ssh forwards for that run alone.

- **REMOTE-08** The tree a remote demo sends is the tree the demo here would build from: HEAD's
  files with every tracked change and every new file git doesn't ignore, as they are on disk
  (never an ignored file, such as `.env.local`), scanned for secrets before it is sent. The
  checkout's own index is left as it was.
- **REMOTE-09** The demo stamp (what the pre-commit hook reads before a pin commit) is written on
  the laptop only when the PC's record says the demo passed, on the tree sent, as a demo job, and
  the demo there stamped the lock that tree holds (a full demo on plugins built from exactly those
  pins). A failure, a run cut off by a dropped connection, a record of another tree or of a check, or
  a demo that stamped nothing or another lock, writes nothing. A run that goes on from a cut-off one
  (REMOTE-36) writes it only when every part has a whole pass on the same tree, pins and build.
- **REMOTE-22** During a merge (the hook sees `MERGE_HEAD`, also in a worktree), a staged
  `plugins.lock.json` whose every pin (entry for entry) is in `origin/main`'s lock needs no demo
  stamp: those pins were checked and demoed on main, so taking main in costs no second demo. Only
  the demo stamp is skipped: the manifest copies and the known-plugins index of the staged lock are
  checked as ever (a merge that takes main's lock and keeps this side's copy or index is refused,
  naming it). A lock with a pin `origin/main` doesn't have, a merge when there is no `origin/main`,
  and every staged lock outside a merge or a pins branch (REMOTE-31) are checked in full, demo
  stamp included.
- **REMOTE-31** On a branch named `lead-pins-<n>` a staged `plugins.lock.json` needs no demo stamp:
  the branch reaches main as a pull request, and a changed lock starts the Release rehearsal there
  (`release.yml`), which runs the whole demo. The manifest copies and the known-plugins index are
  checked as ever, and on every other branch the stamp is asked for as before. _(the maintainer,
  2026-12-28: the demo ran here, on GitHub and again before each deploy)_
- **REMOTE-10** A remote demo's screenshots come back into the laptop's `.harness/`, passed or
  failed; only plain PNG files at the top of the run's `.harness/`, within a size limit, are sent,
  and the laptop keeps only those again.
- **REMOTE-11** The build on the PC runs offline, on plugin releases the runner fetched first:
  only from release URLs on GitHub named in the tree's `plugins.lock.json`, and kept only when
  their sha256 is the lock's, into a folder of the runner's that the build's sandbox sees
  read-only, never into the run's folder (which the tree's code writes, and could link
  elsewhere). The lock is read from the mirror. A lock naming another host, a path that climbs
  (`..` or `.` in any segment), or no sha256 fetches nothing.
- **REMOTE-12** The laptop's WebKit is reached only by the run's demo, and holds nothing of the
  laptop's: its server runs in namespaces with no network and none of this user's files, on a
  unix socket, behind a random path given to the runner on stdin (never as an argument), to one
  client, while the run lasts; its gate admits only Playwright's WebKit connect exposing nothing
  but loopback, with no launch options. The demo's ssh asks for that one forward, refuses a
  config that adds others, and still forwards no agent or X11. Only the demo step (offline) gets
  the socket and the path, and the browsers' folder read-only; the install never does. The PC's browsers must be the tree's Playwright's, and so
  must the laptop's, or the demo fails naming the fix. With one of the remote variables set and
  not the other, the demo fails rather than launching WebKit on the PC.
  A check that is a script of its own (DEMO-58) can't be a second client: in a remote demo it leaves
  WebKit to the demo's own browser (the place plate, MAP-210, is measured there).
- **REMOTE-13** The demo runs on the PC with `--remote` or `MABEL_CHECK_REMOTE=1`, and here,
  saying why, when it picks some games (`MABEL_DEMO_GAMES`) or approves screenshots
  (`MABEL_APPROVE_BASELINES`, which writes into this checkout), local plugin builds or not: the
  PC runs only the full demo, and compares. When the PC can't be
  reached, before anything is sent, it runs here and says so. `verify --remote` and
  `release-plugins --remote` pass `--remote` to their demo.
- **REMOTE-32** A remote demo over unreleased plugin builds (`MABEL_LOCAL_PLUGINS`) sends, with
  the tree, the files of each folder it names and nothing beside them. A folder is sent only when
  it is a `dist/<id>` (its real path: the folder itself may be a link) whose manifest names that id
  and it holds no symlink; a file or folder whose
  name starts with a dot, or isn't plain (letters, digits, `.`, `_`, `-`), an id named twice, and builds over 64 MB
  are refused; and the secret check reads the very bytes that go. Any refusal sends nothing. The files go on
  the run's stdin after the WebKit path, never as an argument, in a form that can only say plain files.
- **REMOTE-33** On the PC the builds are checked again by the same rules, held in the runner's
  memory until the run's turn, and written into that run's own releases folder
  (`run-presets/<run>/local/<id>`), which its sandbox already sees read-only and which goes with
  the run; the sandbox gets no new path and no network. Only the demo step is told of them, by
  `MABEL_LOCAL_PLUGINS`, so the build installs them over the pins as on the laptop. Demos at
  once see only their own (two first runs at once on a new runner make one mirror, and a half-made one is finished), and wait for games and slots like any other (REMOTE-05, 07, 14).
- **REMOTE-34** A demo over unreleased builds is a job of its own (`demo-local`) and never writes
  the pins' demo stamp, whatever the PC's record says it stamped; it says so. A record of a demo on
  the pins doesn't pass it, nor does one that doesn't name every build sent, id and version, among
  those the build on the PC says it installed. A runner from before this refuses the job rather than
  demo the pins, and the laptop says first to run `yarn runner:setup`. It is no proof for a deploy,
  which ships the `dist/` here: over unreleased builds `yarn verify` runs its demo here, whatever
  `--remote` or `MABEL_CHECK_REMOTE` says, and says why.
- **REMOTE-35** Its screenshots come back into `.harness/local-<id>+<id>/`, so two at once from one
  checkout keep apart. It doesn't wait for the laptop: the Doom extractor's check (DEMO-57), which
  gates a pin, runs here first only when the extractor's plugin is among the builds, or when the demo
  falls back to here; otherwise one line says it isn't run. A demo here over unreleased builds, a
  fallback's too, and that check on one, fail unless `dist/plugins/<id>` here is each named build
  file for file ("build here first"); the check then takes that build's own version, not the pin's.
- **REMOTE-36** A remote demo whose connection to the laptop drops goes on when the PC answers again,
  in a new run that starts the parts (DEMO-69) without a whole pass over from their beginning. A part
  that had ended with a pass keeps it, and one that ended with a page open on the shared WebKit has
  none until the demo closes it, when what a check left behind is heard (DEMO-71); one cut off midway
  counts for nothing. Only a lost connection
  (ssh's own failure, or a lapsed lease) leads to this, before the run, while it waits its turn,
  installs, builds or tests, or as it ends; a run that had already passed when only its last word was
  lost has passed. Each run has a connection, a socket, a token and a WebKit of its own (REMOTE-12).
  _(2026-12-31: three demos were lost to a cable going in or out, one with five parts of six passed)_
- **REMOTE-37** A real failure fails the demo, also when the connection drops after it: the demo writes
  each failure down as it is found, and a run with one is not gone on from. A failure is set aside, and
  its part started over, only when the check had WebKit in use and the laptop's WebKit no longer
  answers, or when it came as the run was being stopped (within 250 ms). A failure in a check with no
  WebKit in use stands, link or no link. One that can't be laid to a part and is set aside costs every
  part its pass. A failure heard as the demo itself closes WebKit is judged by whether WebKit answered
  just before. A run that ended by itself with no failure set aside is a failed run; one stopped by a
  signal as its connection went (the PC restarting) is a cut-off one. _(2026-12-31: the PC restarted in
  a demo whose six parts had passed)_
- **REMOTE-38** A check that met its subject in no game (`... reached no ...`) is judged over the kept
  parts and the new ones together: what a check met is kept with the part that met it, and what it met
  in a part cut off counts as not met.
- **REMOTE-39** The PC decides whether a run may go on from another, by its own record of that run: not
  from one that passed or failed, one of another repo, commit, tree or job, or one sent other plugin
  builds. The record carries a sum of itself and is on the disk whole or not at all; where the PC went
  down before it had one, or its sum is wrong, nothing is kept, every part runs again, and it says so.
- **REMOTE-40** The new run installs and builds again. The demo sums what it tests (the web build, the
  daemon's bundle, the plugins' folders) in every run; when the sum isn't the first's, no part is kept,
  all start over, and it says so.
- **REMOTE-41** A demo goes on at most twice and waits for the network ten minutes in all; past either
  it fails, saying so. Before it goes on, the cut-off run has ended on the PC and given its slot back,
  and its WebKit and watchdog here are gone. The lease (REMOTE-24) and the pause for a game (REMOTE-14)
  hold for each run as for any.
- **REMOTE-42** An exit 0 of the demo is a pass only when every part has a whole pass with no failure
  written down, and each part it kept was one the PC gave it, on the same build. The run's record and
  the demo's last lines name each part started again, why, and each failure set aside with its words.
  A PC whose runner is from before this fails a dropped demo as before, naming `yarn runner:setup`.
- **REMOTE-15** `verify --remote` runs its check on the PC too: on HEAD's own tree when nothing in
  the checkout differs from it, and here when anything does. The test files that need this
  machine's own files or settings (`LOCAL_FILE_TESTS`), whose tests the PC skips, run here after
  it. _(three deploys stopped on time budgets on a loaded laptop, 2026-12-23)_
- **REMOTE-20** A remote check paused for a game gives up the laptop's full-check marker while it
  is paused, and takes it again when it resumes (#585). The marker (`wait-for-quiet.mjs`) is held
  by `yarn verify` for the whole run, so a check paused for an evening of play kept every other
  full check on the laptop waiting. `verify --remote`'s check step reads the runner's own
  "paused" and "resumed" lines as they stream back; on "paused" it removes the marker of the
  holder above it (`MABEL_QUIET_HOLDER`), on "resumed", or when the run ends, it writes it
  back, stamped with the time it was taken again. With no holder above, or a holder whose marker
  isn't there, it changes nothing. Every line still reaches the screen, and the run's exit status
  is the ssh's.
- **REMOTE-21** The marker is given back only for a pause: a "paused" line before "resumed" gives
  it up once, a second "paused" (the runner's repeat every minute) does nothing more, and a run
  that ends while paused takes it again, so a finished check never leaves the laptop without its
  marker or with a second one.
- **REMOTE-29** A remote check that prints nothing for `SILENCE_LIMIT_MS` (5 minutes) of running
  time is stopped, and says so (#668). Time the check was paused for a game (REMOTE-14) doesn't
  count, and a paused check is never stopped for silence; any output restarts the count. The
  runner names the test files vitest has not reported (a file's line is printed when it ends, so
  a started file can't be told from one still queued; with the other workers done, what is left
  is the hung one), at most 20. The limit is ~8 times the longest single file in a healthy
  local run (36 s, the 2026-12-26 run of 154 files in 48 s), and on the PC healthy checks take 28
  to 134 s in all, a healthy core run reading 767 of 767 test files (the hung run read 766 of
  767, so the stop names exactly the one): five minutes has plenty of room.
  The stop is a `ended: silence` record and "stopped: no output", not a failing test: the
  laptop says to run it again and commits nothing, as for a lapsed lease (REMOTE-27). The group
  is ended first and the files named after: an error in naming them (`git ls-files` failing, a
  hang record that isn't JSON) is said as "couldn't name the files: …" and the stop stands, with
  the check gone. _(a worker
  spun 16 minutes with every file but one reported, 2026-12-26)_
- **REMOTE-30** A file named as unreported in a silence stop on this repo before is a bug of its
  own: the runner keeps the files of each repo's last silence stops (`hangs/<repo>.json`), and
  when one comes again the stop's text says "hung before: a bug to ticket, not a flake to rerun". Only a stop whose
  unreported files could be what hung is kept and compared: none left over unnamed, and no more than
  16 (`MAX_RUNNING_FILES`, the files vitest runs at once). An earlier stop (the typecheck, the first
  seconds of the tests) names files still queued, which never ran: it records none. The record is written whole: to a temporary file that is renamed over it, since up to three
  checks run at once.
- **REMOTE-43** A test run makes one temporary folder, `gs-suite-<pid>-<start in base 36>` (short: a Unix socket's path holds 104 letters on macOS), in the machine's
  temp folder, points `TMPDIR`, `TEMP` and `TMP` at it before any worker starts (so a test's
  `os.tmpdir()`, and the children it spawns, use it), and removes it whole when the run ends, on a
  pass and on a failure. A full `yarn test` leaves no more entries in the temp folder than it
  found (#1548). _(from 2026-12-24 to 2027-01-02 the suite left 174,664 folders, 15.3 GB)_
- **REMOTE-44** A run's start clears the folders a killed run left: only real folders (never a
  symlink) whose whole name is the suite's mark and whose age is over a day; nothing else in the
  temp folder is touched.
- **REMOTE-45** A test file never makes a temporary folder in a place of its own (`mkdtemp` of a
  quoted absolute path): it makes it under `os.tmpdir()`, which the run's folder holds. A scan of
  the tracked and new test files fails on one that doesn't.
- **REMOTE-46** When the connection drops as the laptop asks for the record of a run that ended well, it
  asks again, four times in all, 15 s apart. Only the record makes a pass: none, or one that says
  anything else, commits nothing, and an answer is never asked for twice. _(2027-01-02: two passed checks
  were thrown away in one night, each on one dropped connection)_
- **REMOTE-48** With `--remote`, before anything is sent, ESLint runs here on the named `.ts`, `.tsx` and
  `.mjs` files, and the run is refused, nothing sent and nothing committed, when a warning or an error sits on
  a line the commit changes (the named files against HEAD, staged or not; a file HEAD lacks is all new, but a
  renamed one is its old self: only the lines it changed are new, and a pure rename brings nothing; a file
  gone from the disk is not linted). `max-lines` and `max-lines-per-function` measure the whole file or
  function, so they refuse only what HEAD's copy did not already have: an edit inside a function that was
  already too long goes through. A rename git has not been told of (the old file deleted, the new one not
  added) reads as a new file and counts all new, and with the whole tree in the diff a new file that looks like
  one deleted elsewhere may be taken for its rename: the caps still hold what slips through. The message names each as `file:line  rule`. A problem on a line the commit leaves alone doesn't refuse: the caps
  hold those, and the PC's check stays the one that counts (#1615). _(2027-01-02: two commits in a row lost a
  round on the PC to a one-letter name, a function a line too long and a test too complex)_
- **REMOTE-49** That lint runs without type information: the rules it exists for (`id-length`,
  `max-lines-per-function`, `complexity`) read syntax alone, and a type-aware run of a few files started a
  TypeScript service and took four times as long (6.6 s against 1.6 s for four files on a busy laptop). Rules that need types are
  switched off there (`mabel/no-ignored-result` stops ESLint without them), and a disable comment for one is
  not reported unused. If
  ESLint or git can't run, or ESLint says nothing parseable, the run is refused and says why: a lint that failed is not a lint
  that found nothing.
