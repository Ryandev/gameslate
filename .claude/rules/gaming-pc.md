---
description: Working with the gaming PC — access, deploy, verification, and what never to do
---

# The gaming PC

- Host `$MABEL_PC` from the git-ignored `.env.local` (ChimeraOS, Wi-Fi only; load it with
  `set -a && . ./.env.local && set +a`). SSH keys are set up from the dev machine.
  Machine docs live in the parent `gamingpc/README.md`.
- **It may be off.** Check with `ping -c1 -W2 "${MABEL_PC#*@}"`. When it's off, verify with
  `yarn ui:demo`, and list what remains for the PC in the change (a runsheet: what to check, where, and how to make it show).
- Deploy: `yarn verify && yarn deploy:chimeraos`. The deploy refuses unless `yarn verify` passed
  on exactly this working tree (`tools/verify-stamp.mjs`): twice a deploy went out after a failed
  `ui:demo` because a shell chain read grep's output instead of the exit code. It copies the
  bundle, web app, plugins and registry, then restarts `mabel.service`. It never touches
  a running game. When a plugin's asset code changed, check the player's next build ended well:
  `lastRun` in the game's `.last-build.json`, beside its built maps. Why: a picture format change
  failed every rebuild and the old maps went on showing all evening (2026-12-24, #461).
- Local assets: the cog's build button, or `extract-assets mm|oot|doom` on the PC (sandboxed, across
  builder threads). A first Zelda build takes minutes (about 11 for OoT with the HD pack on the
  dev machine); later runs rebuild only what changed. Safe to rerun.

## The check runner

**Decided (the maintainer, 2026-12-23): the PC runs agents' full checks** ("yes", to a runner in
`~/mabel-runner` with Node installed there, and checks pausing whenever a game runs). Whose
games pause: the player's (decided by the lead, 2026-12-23, #290). An agent's own
`gs-game headless` run, proved by its recorded gamescope and start time, doesn't pause them,
and while one runs at most two checks run (REMOTE-14).
`yarn check-and-commit --remote …` sends the tree being committed to the PC, checks it there and
commits on the laptop on its pass; up to three run at once, and none runs while a game does
(`docs/remote-check.md`, `docs/specs/remote-check.md`). Set up or update it with
`yarn runner:setup`, from landed code only: every agent's checks share the PC's runner, so the
setup refuses runner files that differ from `origin/main` (on 2026-12-23 an unlanded runner
failed six repos' installs); try a runner change in a folder of your own first
(`MABEL_RUNNER_DIR=mabel-runner-<name>`, `docs/remote-check.md`). Everything it adds is inside `~/mabel-runner`: a tool a check needs that
the PC lacks goes there as a shim (`deploy/gs-runner-shasum`), never into the system. A check
there runs in a sandbox that sees none of the player's files and, but for yarn's fetch, no network
(`docs/remote-check.md`). The PC's address comes from `MABEL_PC` (the environment, the
checkout's `.env.local`, or its main checkout's); a plugin repo has none, so export it from the
core's first: `export MABEL_PC="$(sed -n 's/^MABEL_PC=//p' <core>/.env.local)"`.
A check that won't pass there but passes here is a runner bug: say so, never commit past it.
The demo goes there too: `yarn ui:demo --remote` (and `yarn verify --remote`,
`yarn release-plugins --remote …`) builds and runs it on the PC, with Chromium there and this
laptop's WebKit driven through a socket ssh forwards for the run (the PC's WebKit won't start: no
EGL driver for its software rendering). `yarn verify --remote` runs the check there as well, from
a clean checkout, so a busy laptop doesn't stop a deploy (REMOTE-15). It writes the demo stamp here only for a full pass on the
tree's pins, and brings the screenshots back into `.harness/`.

## Launching games to test

The maintainer allowed it (2026-12-01): when testing needs a game running, start and stop it yourself with
`ssh "$MABEL_PC" .local/bin/gs-game launch|quit|list` (`quit <name>` closes a non-RetroArch game, such as a native port, that you launched) (`deploy/gs-game`, installed by the
deploy). It launches through the Steam shortcut, so N64 games run under the wrapper. First check
nothing is running with `gs-game running`, which prints `player: … | agent: …`: start a game, or
deploy, only when both say none, and never close a game someone is playing. Don't ask by process
name (`pidof`, `pgrep -x`): Xenia's is cut to `xenia_canary.ex` and RetroArch renames itself, so
on 2026-12-23 two agents' games ran at once and the lead's check before a deploy couldn't have
seen an Xbox 360 game. Why test yourself: on 2026-12-01 a 20-minute PC window was lost waiting for the maintainer to launch Dr. Mario.

**The screen may be off: test headless.** "You need to be able to test with the screen off as I
plan on being elsewhere" (the maintainer, 2026-12-14). `gs-game headless <name>` runs the
shortcut's own command (its exe, start folder and launch options, so still under the wrapper) in
a headless gamescope, with no Steam and no display, and prints its X display;
`gs-game shot <name> <out.png>` takes a screenshot on the PC (scp it back to read it);
`gs-game stop <name>` stops only the gamescope it recorded and what runs under it. It refuses a
game already running, from Steam or headless. A memory reader that must start the game goes in
`gs-game headless <name> --under <program> [args]`; never a start script of your own, whose run
the check runner takes for the player's and pauses every check for (2026-12-23: a batch's demo
stopped for 205 s and failed). A game with no Steam shortcut goes in the PC's `headless-games.json`
(`docs/emulator-driving.md`), never into Steam's list.

**Pressing buttons headless** (the maintainer, 2026-12-14): `gs-game press <name> "<steps>"` and
`gs-game recipe <name> <file.steps>` press the console's buttons (`Cross`, `Start`, `A`) in a
headless game, and a recipe saves `shot <label>` screenshots into a run folder it prints. Write
the recipe before the run, follow it blind, read the screenshots after (`unattended-work.md`),
then scp the run folder back. Headless runs use their own RPCS3 and RetroArch profiles under
`~/.local/share/mabel-dev/` (own settings, own saves: `gs-game save-import <folder>` puts a
PS3 save there), never the player's. How, and which buttons each emulator takes:
`docs/emulator-driving.md`, "Headless runs on the gaming PC".

**Never restart Steam (`steam -shutdown`, Chimera's "Restart Steam") with no display
connected**, e.g. to pick up new shortcuts. Why: on 2026-12-14 the TV was off, the Steam
session's gamescope crash-looped waiting for a display, and Steam stayed down until one was
connected, so `gs-game launch` (which goes through Steam) couldn't start anything. Headless
needs no Steam; new shortcuts can wait for the maintainer.

On the PC, check a game from its **attract demos**: launch it, send no input, sample the state.
Don't play it by screenshot and keypress (the maintainer, 2026-12-06): reach deeper moments with a TAS
replay in the emulator on the dev machine, and leave the rest to a short sanity list for the maintainer
(the verify skill, §2).

## Plugin releases

**Decided (the maintainer, 2026-12-14): new plugins may be created as needed** ("You have permission
to create new gameslate plugins as needed too & link them to the gameslate core project"): create
the GitHub repo (`gh repo create mabelguide/mabelguide-<id> --public`), scaffold it from the sdk
template, release it, and pin it in the core, without asking. Its tickets and the core's link
(`plugins.lock.json`, the plugin list in the README and `CLAUDE.md`'s repo list) go in the same work.

The maintainer allowed it (2026-12-01): release a plugin version when it has new work, without asking. Bump
`package.json` and `plugin/manifest.json`, commit through the check, push the `vX.Y.Z` tag, check
the release asset's sha256, then pin it in `plugins.lock.json` and commit the pin once
`yarn build && yarn ui:demo` pass on it (`testing.md`). `yarn release-plugins` does that
chain for several repos in one command (`tools/release-plugins.mjs`); verify and deploy stay separate.

A plugin's first release goes by hand: `yarn release-plugins` and `tools/pin-plugin.mjs` take only an id that
`plugins.lock.json` already holds (#1191, 2026-12-30).

A release from a repo this session doesn't review (another agent's or tool's) gets the lenses before `tools/pin-plugin.mjs`: clone it read-only into
the scratchpad and run `/review v<last pinned>..v<new>` there. Pin it only with no high
(must-fix) finding open; report the findings to its owner instead. Why: 2026-12-13, mabelguide-ps1
v0.2.0 committed disc-traced coordinates and title cards and pinned disc sha1s no run recorded;
its repo carried the rules but not the review.

**Decided (the maintainer, 2026-12-14): mabelguide-ps1 is this session's repo now.** Gemini paused
and handed it over, and its history is rewritten to drop the game data committed before then.
Its changes are reviewed as they're made, like the other repos this session works in.
`mabelguide-psx` is not another repo: it's the same one under its old name (a link on disk, a
redirect on GitHub). No plugin repo is another agent's today.

**Decided (the maintainer, 2026-12-14), for unattended work:**

- Publish `@mabelguide/sdk` patch and minor versions to npm as needed (CLAUDE.md's publish line);
  never a major.
- Change a per-game emulator setting in the player's own profile when it fixes a bug they'd hit
  (Demon's Souls' Write Color Buffers): per game where the emulator allows, the old file backed up
  beside it, the change written in the runsheet.
- Reboot the PC if it stops responding (a GPU hang), only when no game of the player's is running.
- Bug reports to other projects (RPCS3, Xenia, ChimeraOS's cores) are drafted and held for the
  maintainer's review, never posted unasked.

## Never, without asking

- Quit or restart a game you didn't launch. Read state through the daemon or a headless browser.
- Change home automation, SSH `authorized_keys`, or system config on the PC.

## Known gotchas

- **In zsh, brace the PC's variable before a colon**: `scp f "${MABEL_PC}:dir/"`. Unbraced,
  `"$MABEL_PC:mabel-runner/"` reads `:g` as a history modifier, and scp's error then
  prints the mangled address. Why: on 2026-12-23 an scp to the runner folder did both.
- Plugin changes reach a running game only after it's relaunched through the wrapper (ptrace).
- Phones cache aggressively. `/local-assets` is served `no-cache` + ETag and URLs carry `?r=`.
- An open page reloads itself when it wakes from the background, or its link returns after the
  PC's Mabel restarted, and the PC serves another app than the one it runs (SHELL-62 to
  SHELL-68). **Decided (the maintainer, 2026-12-27, replacing the 2026-12-12 decision): the page
  becomes the new one by itself; there is still no "updated · reload" bar and nothing to press.**
  A deploy changes the built files, so an open page picks it up on its own; only a page that
  stays hidden keeps the old app until it wakes. When a deployed fix looks missing, check that the
  page woke and is on the served app before suspecting the fix.
- **A new game's Steam entry goes in `~/.local/share/chimera/shortcuts/chimera.<console>.yaml`**, and Steam lists it after
  the PC's next restart. ChimeraOS reads every file in that folder, a backup copy too, so backups go in
  `~/.local/share/mabel-dev/shortcut-backups/`. It numbers a new entry by how many there are, so once one has been taken out
  each new game overwrites the last one: never remove an entry or set `hidden`, and after a restart read the names in
  Steam's own list, not the file you wrote. Why: on 2026-12-31 five new games were missing from Steam with every file right.
- **A one-off command on the PC has its limit there:** `ssh "$MABEL_PC" 'timeout 60 <command>'`, with no `**` in a large folder and nothing that
  searches the home folder. Why: a search outlived its ssh and ran for 10 hours on a whole core (2027-01-02).
- "Homefront launched by itself" means a home-automation "launch last game" action (TS2 runs inside
  Homefront's install). It isn't Mabel. Check `journalctl | grep "Accepted publickey"`.
- **Dolphin GPU hangs on the PC's AMD card.** RetroArch's Dolphin core under OpenGL (`glcore`:
  `retroarch.cfg`, and ChimeraOS's `/usr/share/chimera/config/ngc.cfg`, a system file: don't
  edit it) hung the GPU (amdgpu "ring gfx timeout", then a failed reset). The fix in place, with
  the maintainer's yes: a per-game override `~/.config/retroarch/config/dolphin-emu/<content
  name>.cfg` with `video_driver = "vulkan"`, and a per-game `.opt` beside it setting EFB scale x2
  and async shaders (the lighter settings alone didn't stop the hangs). No hang since in one
  session's play: a "try first", not proven. Undo: delete the per-game files. Remap files
  (`config/remaps/...`) hold no video settings, even when one carries a `video_driver` line.
  Before blaming a plugin for a GameCube game that froze, read `journalctl -k | grep amdgpu`.
  Why: on 2026-12-16 three hangs (11:53, 16:41, 16:52) were all in the Dolphin core; heat was
  ruled out (GPU 45 °C, no thermal events).
