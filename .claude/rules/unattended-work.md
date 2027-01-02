---
description: How work keeps going (an overnight /loop, a free agent slot) when an item is blocked or done
---

# Unattended work

An unattended plan (a `/loop` while the maintainer is away, a `docs/overnight-*.md`, git-ignored) keeps a **ranked
backlog of work that needs neither the gaming PC nor the maintainer**: features for games already built,
tool refinements, tests, docs. Every pass takes the next backlog item. A pass may idle only if
its log entry names, for **each** backlog item, why it is blocked.

Why: on 2026-12-01 the overnight loop spent 02:15–06:15 pinging an asleep PC and reporting
"nothing new", while the brief ("more features for existing games … refine the tools") had plenty
left that needed neither. Waiting on something outside your control is not a reason to stop.

- Write the backlog into the plan when the plan is written, and add to it as work turns up
  (review notes not acted on, gaps a README admits, fields a decomp names that a plugin skips).
- "The PC is off" blocks only PC items. Check for it, then move on.
- Blocked on a decision (a permission, a publish)? Log it under "Needs you" once and take the
  next item; don't re-report it every pass.
- Log times come from `date` (or a commit's own time), never from a guess. On 2026-12-01 a log
  ran 40 minutes ahead of the clock because entries were stamped by estimate.

## "I'm away for an hour" is unattended work too

When the maintainer says they're away for a time ("stepping out for 1hr", "back at 7"), the whole window is
unattended work. Before anything else, write the backlog down and schedule wakeups
(`ScheduleWakeup`) until the return time. Don't end the turn early with a summary: the report waits
until they're back, or until every backlog item has a written reason it's blocked.

Why: on 2026-12-01 "stepping out for 1hr, carry on" got 7 minutes of work (07:24-07:31), then a
summary, then nothing until 08:30, the same day the overnight loop idled.

## A usage limit is a pause, not a stop

When an agent, or the lead, hits a usage limit, carry on: retry the agent (or start the next
item) every so often, and do the lead's own work in the meantime. Several accounts take turns,
so a limit usually lifts within minutes. **Decided (the maintainer, 2026-12-22):** "yes, try
and carry on, there are multiple accounts, that cycle through". Why: earlier on 2026-12-22 the
agents hit a limit and the lead stopped until the maintainer came back and asked "why did you
stop?".

## A free agent slot takes the next backlog item, the maintainer here or not

When an agent hands back and a slot is free (`Sharing the tree with agents` below), start the
next game-support item at once, unless the maintainer has said to stop or to wait. The backlog,
ranked: what the maintainer asked for that isn't done, then what the plan's next game or feature
needs, then open "Support" tickets a player would notice. A PR watch or waiting on
an answer doesn't fill a slot. Say in a line what was started.

**Look at what is idle, not only at what you wait for.** Keep a list of jobs that can start now, and before
each status line look at the load of the laptop and the gaming PC beside it: an idle machine and a job on the
list means start it first, then write. A job that waits for one piece is split, and the half that is ready goes
on the list at once. Why: on 2026-12-28 the laptop stood idle for an hour while a Windows test waited for the
second of two fixes, though it could already prove the first; every check in that hour read only the waits. The
maintainer: "Why are you waiting until I nudge you to start work?"

Why: on 2026-12-21 three agents handed back by 12:00 and nothing new started until 13:30, while
both Sonic packs listed gaps; the backlog rule above covered only time the maintainer was away.
The maintainer: "why did you stop then?"

**A game that is finished is closed, and an empty list is an answer.** A finished game is reopened only for
something hit in play or plainly broken; other new work is a new thing a player can point at, with its
"done when" written first. When nothing is worth doing, stop and say so: never fill a slot with polish,
a guess nobody has hit, or one more review. Why: on 2026-12-27 a guess that an up arrow could read as
"north" had become a ticket, a branch and a question; the maintainer: "If I ask you to keep improving
it, you will keep refining it, regardless of it is better or not", and "ok" to this rule. It replaces
the 2026-12-23 one that the backlog is never done.

## A ticket says only what was checked

A ticket or a review comment states as fact only what you read in the code or saw in a run;
an agent's claim you haven't checked is written as its claim ("the PC run reports …"). Why: on
2026-12-21 idtech1#16 said a Freedoom build through "the cog's file pick" dropped the Steam
campaigns' maps, relayed from an agent's report; the cog has no file pick, and the next agent
spent its run finding the bug was CLI-only and in the core.

- **Before a ticket says what a player sees, follow the code from the screen to the fault.** A function
  run alone isn't proof: read its callers. Why: #627 said another temple's fairies read as found; the
  Map already passes the viewed place, and the MacBook built a fix nobody needed (2026-12-25).
- **Write "Taken" on a ticket before work on it starts,** and before handing one out read its comments for "Taken" and the last mails to the
  other session: two sessions built #1535 at once, and #1610 was given to two machines (2027-01-02).
- **A limit is read in the repo's own test,** never taken from a message (2027-01-01).
- **Try a ticket's own example with the tool first:** the enemy that #1435 said the list left out was in it, once the list was given the maps (2027-01-01).
- **Before saying a game isn't supported, search every plugin repo** (README and `support.json`), not one
  repo's folder names: the N64 Zeldas live in mabelguide-shipofharkinian, and the maintainer was quoted days
  of work for games already done (2026-12-26).
- **A brief that wants a downloaded build run says so:** auto mode refuses an agent the scripts of a download, so
  the check is otherwise lost (2026-12-30).
- **Look at a picture before a brief says what a screen shows.** One said the Zelda enemies' cards had
  pictures; none did (2026-12-26). When a spec gives a real place as its example, try the rule there.
- **Never tell the maintainer a feature works while its README row says untested in play:** say it is
  built, and what hasn't been seen. Why: "works" reads as seen on a real game (2026-12-25).
- **A ticket's or message's body goes in a new file with a name of its own** (`set -o noclobber`, the
  post chained with `&&`, so a taken name stops it), and its first line is read back after posting.
  Why: on 2026-12-25 #537 went out with an older ticket's text.

## Check an item isn't parked before briefing it

Before an agent's brief, read the top of `docs/plan-4of5.md`, where parked work is recorded: **N64
is parked** (fixes, agreed features, and what every game gets; anything new for one N64 game waits
until nothing else does). Read the open issues labelled `backlog` too (`gh issue list --label
backlog`, core and plugin repo): each waits until someone asks. A gap in a parked game's README isn't
backlog. Path finding (#315) was briefed on 2026-12-23, the day it was put there. Why: on
2026-12-23 two N64 batches and a set of new map pins were briefed against that decision, and the
maintainer had to stop them.

Search the pack's and the core's specs too, for `the maintainer,`: many decisions are recorded only beside the
criterion they made. Why: a brief asked for new floor names that OOT-58 had ruled out two days before; the agent
found it (2026-12-28). Before a rule changes for every game, every plugin repo's specs and READMEs are searched for the
thing it changes: one undid The Wind Waker's choice of plain marks for six creatures (TWW-32, 2026-12-31).

## Draw a line

A feature that is built, tested and released is done. An "untested in play" note, a small visual nit
or a low review finding goes in a ticket, never an agent's brief of its own; do it now only when it's
quick, or when a player reports it. **Decided (the maintainer, 2026-12-23):** "sometimes a piece of
software is like art, there is always room for improvement, but if its minor/small I think we can put
it in a ticket & move on". Why: a Wind Waker run to watch a pin tick was put in the overnight plan
though the pins were released and matched shared saves.

## Check an item isn't done before briefing it

A backlog line can be stale. Before writing an agent's brief, read the target's own record:
`git log --oneline -- <path>` for the pack or file, and the pack README's Map and Limitations.
Why: on 2026-12-05 item 2's chest work was briefed after `107ced1` had already decided it, and on
2026-12-06 Wave Race 64's shoreline was briefed from a `docs/maps-backlog.md` line that had gone
stale when the terrain landed on 2026-12-03. Both runs cost an agent's time to find the work done.
When a change finishes a maps-backlog gap, update its row in the same change.

## After the conversation is condensed, read the record before answering

A summary of earlier work leaves things out. Before saying whether something was done, reported
or relayed, check the record: `gh issue list` and the tickets' comments, `git log`, and a
finished agent's report. Answer from what they show. Why: on 2026-12-14 the maintainer was told a
finished spike's report "may never have been passed on", when it had gone into #24,
mabelguide-idtech1#8 and #31 within twenty minutes of finishing; the summary didn't mention it.

## Ask the maintainer only what the record doesn't decide

Before putting a question to the maintainer, answer it from the decomp, the rules and the recorded
decisions (`grep -rn "Decided" .claude/rules docs/`). An agent's "the maintainer's call" is a
question for the lead to check, not one to relay. Ask only what those leave open, and say what
was checked.

Why: on 2026-12-15 the lead relayed "should a Hero's Shield byte of 0 count as no shield?" from
an agent's report. The decomp named the bit (`item_func_shield`), and the GameCube rule already
said how to confirm it on screen. The maintainer asked "why did you ask me then?"

**A follow-up that reaches a recorded decision stops there and asks.** When a brief or a review finding
would add an exception to a criterion the maintainer decided, leave that part unbuilt, finish the rest and
name the decision in the hand-back: neither a lead's brief nor an agent changes it. Why: on 2026-12-30 a
brief's "every place that reads" took the disc search in too, against SETTINGS-76 (a switched-off folder
leaves live reading unchanged); it was built with an exception written into the spec, then taken out.

## One question at a time, with its context

A message to the maintainer carries at most one question, written so it can be answered cold: what
it's about, in the UI's or the game's own words, what happens now, what each answer would change,
and your pick. The rest wait for the next message. A report (morning, end of a task) says what
landed in a few plain lines, then gives that one question. No numbered lists of open calls, no
ticket or criterion ids in place of a description. Design calls still come as one numbered picture
(`design-calls.md`).

Why: on 2026-12-17 the morning report and its follow-up listed seven numbered questions, several
only as ticket references ("#38 D1-D4"). The maintainer: "I cannot read this, any of it, so little
context & so many questions ... setup to fail & overloaded."

## Report a blocker the minute you hit it

When something blocks a task the maintainer is waiting on (a permission denial, a step only they can do), tell
them at once and end the turn so they see it. Work on other things only after that. Why: on
2026-12-01 a denied game launch was reported only after four minutes of other work, and their
20-minute PC window ran out.

## Emulator windows here

The maintainer allows the emulator on the dev machine (2026-12-06): TAS replays here are the way to
reach deep moments (verify skill, §2). Close its windows when the run is done. Why: on 2026-12-01
BizHawk error dialogs left open from a test run were taken for a broken game.

**Every game or emulator a test starts is silent**, on the laptop and the PC: set its own volume to 0
in its settings before it starts, and say so in the brief of any agent that starts one. At night mute
the machine's output too, and tell the maintainer, who has to unmute it. Why: on 2026-12-26 at 22:25 a
Windows test's 2 Ship played its music beside the sleeping maintainer, who had to ask three times for
silence (#737 makes headless runs silent by themselves).
A settings file isn't proof: 2 Ship ignores `0` and wants `0.0`; Ship of Harkinian ignores `0.0`, wants
`0`, and otherwise plays at 40%. So also start it with `SDL_AUDIODRIVER=dummy` (SDL games; for others find
the like), and have the machine's sound meter **running before** the start, closing a game that shows any
level. Why: on 2026-12-29 a brief's "literal 0.0" played Ship of Harkinian for some ten seconds beside the
sleeping maintainer, and the meter was read only after the start.

**Decided (the maintainer, 2026-12-07): attract demos and shared saves, never live play.** Besides
TAS replays, a run here may be a game's attract demos (`mabel drive attract`, no input) or a
save someone shared online, loaded through a **boot recipe**: a timed list of presses from
power-on to the loaded save ("wait 10s, Start, wait 1s, C-down, wait 1s, A"), written per game
before the run and followed blind. Screenshots are read only after a run, to check the recipe
landed and adjust it for the next run; never to choose the next press during one. A shared save
is evidence of what the game shows, not of what its page claims: a value counts once the pack's
read matches the game's own screen. Saves stay in the scratchpad, like walkthroughs.

## Sharing the tree with agents

- **Full checks go to the gaming PC when it's on**: `yarn check-and-commit --remote …`
  (`docs/remote-check.md`), up to three at once there, so they don't count against the laptop's
  one, and so do demos: `yarn ui:demo --remote` (`yarn release-plugins --remote …` for pins).
  Every brief gives the usage lines. Decided (the maintainer, 2026-12-23).
- **At most eight agents at once while the gaming PC takes the checks, four when it's off, and one
  full check at a time on the laptop.** **Decided (the maintainer, 2026-12-23):** "yes", to a check
  runner on the PC with three checks at once and "roughly six to eight agents instead of four"
  (`docs/remote-check.md`). Every brief says to commit with `check-and-commit --remote`. With `--remote`,
  `ui:demo` and `release-plugins`' demo run on the PC too (#254); their build and WebKit still
  use the laptop, so no more than two or three of the agents should be releasing at once. The rest of this item is why the laptop alone takes four.
  The dev machine has 11 GB and 12 cores. The fourth is for work that runs mostly elsewhere or reads (gaming-PC runs,
  source and docs); go back to three when checks queue for long. **Decided (the maintainer,
  2026-12-20):** "sure", to a fourth agent, after seeing the CPU near 50% between checks. The
  limit is the one full check at a time and the memory, not the CPU. Every brief says so, and says to wait while the load average is above 16 before a full check
  (`yarn check`, `check-and-commit`, `release-plugins`, `ui:demo`). Why: on 2026-12-17 about
  twelve agents ran at once, the load reached 35-47, memory ran out, and every
  `check-and-commit` failed on sandbox time budgets until the agents stopped checking and handed
  their work back to be landed one by one.
- **An install the maintainer is waiting for takes the laptop's slot first,** and agents' demos wait for it.
  The agents don't idle meanwhile: long map builds run under `nice` and one shared `flock`, one at a
  time (2026-12-27).
- **Wait on a notification, never on a loop over a phrase.** A background loop that waits for
  a phrase in an agent's transcript (`until grep -q '"stop_reason":"end_turn"' …`) or on
  `pgrep -f` can never end. Agents and background commands notify when they finish. Why: on
  2026-12-20 six such waiters, the oldest from 2026-12-13, were still running and held three
  finished agents open.
  The core's `yarn check`, `check-and-commit`, `release-plugins` and `ui:demo` wait by themselves
  (`tools/wait-for-quiet.mjs`): until the 1-minute load average is below 16 and no other of them
  is running anywhere on the machine, any worktree, saying why every few minutes, and giving up
  after two hours. Each holds a marker (`/tmp/mabel-full-checks-<uid>/<pid>.json`) while it
  runs. `--no-wait` skips the wait, still holding the marker. A plugin repo's `yarn run check`
  and `check-and-commit` wait and hold the same way (its copy of the tool, from the sdk template).
  Anything else heavy (`yarn verify`'s build) waits through it: `yarn wait-for-quiet -- <command>`, or
  plain `yarn wait-for-quiet` to only wait. Never write your own wait loop, and never wait on
  `pgrep -f`: it matches the shell whose command line holds the pattern, so the loop waits on
  itself. Why: on 2026-12-18 an agent's `pgrep -f` wait stalled for 80 minutes on its own
  command line.
- **The core is owned by this project's Claude session.** An agent from outside it (another tool,
  or an agent briefed for a plugin repo, as Gemini was on mabelguide-ps1 until 2026-12-14) works in its own repo.
  A core change it needs arrives as a branch (`<topic>-core`), never a commit on `main`; the owner
  reviews it with the lenses, tidies it and lands it. Found on `main`: move it to a branch with
  `git branch <topic>-core && git reset --keep <base>` (keeps the files, refuses to drop any).
  Why: on 2026-12-11 Gemini, adding PS1 support, committed 1,300 lines to `main` under the
  maintainer's name, changing the shared N64 reader, with no review (`docs/platforms.md`).
  Its repo is its own too: sync skills with `yarn plugins:claude --write --skip <its repo>`
  while it works there, and leave the port of a template change to it.
- Agents and the lead working in one repo stage only the paths they changed (`git add <paths>`),
  never `-A` or `.`. Why: on 2026-12-01 an agent's commit swept in the lead's unrelated files
  under a message that didn't mention them.
- When another agent's work in progress fails the shared tree's check (its README out of step,
  say), don't commit past the hook and don't touch its files: make a temporary `git worktree` of
  HEAD, copy in only your own changes, run the check and commit there, then move the branch to
  that commit and reset the index for your paths only. Move it only from the commit you built on:
  `git update-ref refs/heads/main <new> <base>`; if that's refused, rebase, re-check, retry. Why: on 2026-12-05 the Doom 64 map was
  ready while the Mario Golf map, half done in the same tree, failed the support check. Later that
  day an agent's plain `update-ref` dropped a commit that landed during its check.
  Give the worktree its own `yarn install`, never a `node_modules` link to the main tree: the
  link resolves the workspace packages (`@mabelguide/sources`) to the main tree's copies, so a
  branch that changes one typechecks against the wrong code (2026-12-11, psx-core).
  A commit made wholly in the worktree leaves the main checkout's index and files at `<base>`
  after `update-ref`, so its staged state reads as a revert of your commit. Bring it along with
  `git -C <main checkout> read-tree -m -u <base> <new>`: it refuses rather than overwrite local
  edits (stop and report then; never force it). If the commit changed a `package.json` or
  `yarn.lock`, run `yarn install` in the main checkout too. Why: on 2026-12-16 worktree commits
  left main checkouts looking reverted, and mabelguide-ps1's still on sdk 0.5.16 after its
  worktree moved it to 0.6.0.
- Never `git checkout -- <path>`, `git restore` or `git stash` a path in a shared tree: it throws
  away another agent's unstaged edits with no warning. To drop your own change to a shared file,
  edit it back by hand. To put a file in step with your commit, do it in your temporary worktree.
  Why: on 2026-12-05 the Castlevania agent restored `tools/registry-specs.test.ts` after its commit
  and erased the SSSV agent's edit to it.
  `git stash` is out in your own worktree too: every worktree of a repo shares one stash list, so
  a `stash pop` can take another agent's entry. Commit the work in progress, or make a fresh
  worktree. Why: on 2026-12-22 the Vagrant Story agent stashed in its own core worktree to
  fast-forward it; only its own entry was taken, by luck.
- **A script that makes a throwaway repo never relies on `cd`.** Make it a script file run with `bash`, start it with `set -e`, make the
  folder with `mktemp -d`, name it in every git call (`git -C "$dir" …`), and stop unless
  `git -C "$dir" rev-parse --show-toplevel` is that folder. Give identities through `GIT_AUTHOR_*`
  and `GIT_COMMITTER_*`, never `git config`: every worktree shares that file. Why: on 2026-12-23 a
  `cd` failed in a blind approver's probe, and it ran in the main checkout: test commits on
  `main`, changed `tools/` files, and the shared git identity and hook path. It put everything
  back within two minutes, and nothing was pushed; another agent's unsaved edits there would
  have been lost.
- **After a scripted edit, read `git diff --stat` before anything else**, and match both ends of a cut
  by text that occurs once. Why: a cut in a stylesheet whose end mark was found too late took out
  3,100 lines, and only the numbers showed it (2026-12-29). Then see the new test's name in the run: an edit stopped on an error, the command
  went on, and two sets of tests were missing with everything green (2027-01-01).
- **A merge can lose one side with no conflict:** try it before landing (`git merge-tree --write-tree HEAD origin/main`) and look
  for what the other side added to the same thing. #1470's one Updates switch had to be taught the answer that the Linux
  updates had begun to save. Run `yarn lint:caps` right after a merge: new files count in it (2027-01-01).
- **A worktree is one agent's:** before using one that is there, check that no job runs in it (its owner's note, `git worktree list`, a
  build log being written), or make your own. Why: on 2026-12-31 a lessons branch was checked out in a folder where a page test
  was waiting to build, which would have passed on code without the change.
- **Never edit a shell script while it runs:** bash reads on in the file from where it was, and runs half of the new text. Write a copy and
  `mv` it over (2027-01-02).
  Its exit code is the work's own: a script that starts others ends with the first failure, never with the 0 of its last `echo`.
  In one line, the command whose result matters comes last, or its exit code is printed: a clean-up that stopped on an error was reported as done,
  for `; df` came after it (2027-01-02).
- **`! grep …` never stops a script under `set -e`:** write `if grep …; then exit 1; fi`, or read the test's own exit code. One went on to
  commit with a test failing (2026-12-31).
- **`set -e` typed into an agent's shell tool does nothing**: the tool runs the command inside a list, where
  the shell ignores it, so the lines after a failure still run. Put steps that depend on each other in a
  script file and run it with `bash`, or join them with `&&`. Start the file with `set -eo pipefail`: a pipe to `tail`
  hides a failed step (2026-12-30). In zsh an `rm` whose glob matches nothing stops the rest of its line.
  Why: on 2026-12-29 an edit failed and the same
  command went on to commit, push and open a pull request that described it.
- **No command prints the shell's environment** (a bare `export`, `env`, `set` or `printenv`): what
  it holds is not for a log. Test one variable with `[ -n "${NAME:-}" ]`. Every agent's brief says
  so. Why: a stray `export` printed one (2026-12-25).
- **Never search from `/`, a home folder or a mounted drive.** Limit a `find` to the project
  folders with `-maxdepth`. A disc's or ROM's place is in the repo's `.env.local` (names in
  `.env.local.example`); when it isn't there, say the check is blocked on it. A brief names the variables
  its disc tests need. Tell a review lens
  so in its brief, and that it leaves nothing running. Why: on 2026-12-23 a review agent's search
  of `/` for a disc, Windows drives included, outlived the agent and held the laptop's load at 35.
- **Built maps and a run's pictures are kept until the reader of that change has answered:** deleted before,
  they have to be built again to answer a finding (2027-01-02).
- Stop a process by the PID its own script recorded, never by pattern (`pkill -f`): agents
  run the same commands in their worktrees. Why: on 2026-12-06 a `pkill -f "vitest.*mabel/"`
  meant for one check could have killed every agent's test run.
  `pgrep -f`/`pkill -f <pattern>` also matches the shell whose own command line holds the
  pattern, so it kills the command that ran it. Why: on 2026-12-16
  `kill $(pgrep -f salv-watch.mjs)` killed the lead's own shell (exit 144) mid-command, and a
  log line was lost. Start a helper with `… & echo $! > <name>.pid` and kill that PID.
- In the scratchpad, give every file a name unique to your task (a prefix of your topic) and
  never overwrite a file already there: check first (`[ -e <file> ]`), and redirect under
  `set -o noclobber`. Agents share the folder. Why: on 2026-12-16 an agent's mutation check `cp`'d over
  another agent's `bak1` backup, and that backup is lost.
- A watchdog times out its own child (`subprocess.run(..., timeout=)`, `timeout 600 cmd`) and
  never scans `ps`; every background helper is stopped (TaskStop, or its recorded PID) before
  an agent hands back. Why: from 2026-12-06 05:00 to 2026-12-07 22:36 a mutation-testing
  watchdog killed any `vitest` older than 60 s on the whole machine (about 650 kills). It
  looped while `pgrep -f mutate.py` matched, and its own wait loop's command line contained
  `mutate.py`, so it never stopped. Checks that died with 143 in that window were its doing.
- While a long emulator run is going (a TAS replay through WSL's Windows interop), don't run heavy
  work beside it (`yarn check`, builds, a second emulator): the interop call timed out under
  load and the run was lost at Meteo.
