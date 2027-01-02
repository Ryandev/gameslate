---
description: What to do each time a slip is found, so the same one is not made twice (the general rule, and the slips so far)
---

# Self-improvement

**Every slip, whoever finds it (the maintainer, the lead, a reviewer, a check, or you), gets the same four steps in the same turn, before the next task:**

1. **Say the cause in one line**, not "I should have": what was true at the time, and which step was skipped.
2. **Make the cheapest guard that fails without anyone remembering**, in this order: a test or lint rule, a tool that removes the step, a line in a review lens, a line here. A rule in prose is the last resort: prose is what already failed.
3. **Put it where the next session reads it** (this folder, a test, a tool), never only in the chat or a personal memory. Name the guard in the commit (`Lessons: <where>`).
4. **Look for the same slip elsewhere** (`git grep` the old wording, the other worktrees, the other repos) and fix those in the same change.

**A slip made a second time means its guard failed.** Replace the guard with a stronger one (a check in place of a line); never add a second line beside it. Lessons replace old lines: when a line is added, the one it makes stale goes.

**"I should have" is a request for a guard, not an apology.** When you find yourself writing it, write step 1 to 4 instead, and say in a line where the guard went.

**Before a task, read the lessons for that kind of task** (this folder; the commit messages' `Lessons:` lines of the last work of the same kind). Before a brief, give the agent the ones that apply, and ask it for its own: agents propose, the lead (or the session's owner) writes.

Not a reason to stop or to ask: nothing here waits for the maintainer's yes unless it changes what the maintainer decided, or a permission.

## The slips so far, and their guards

Each line is the guard in place. When one fails again, replace it here.

- **A machine stood idle while tickets were open (2026-12-28, 2027-01-01, again 2027-01-02).** A line in a prompt failed twice: the iMac and the Thinkpad idled for hours while each tick's status read "no safe item", "merges are held" or "waits for 2.7.0", and the maintainer had to say so. Guard: each tick starts with a check that lists every machine as busy or idle and the open tickets that are not backlog-labelled, and an idle machine with any ticket listed is briefed a job in that same tick, before any status is written. Held merges and a release's wait are not blockers: the work waits on a branch. Only the gaming PC, a picture the maintainer must see first, or the lead's decision block a ticket, and then the next one is taken. A tick's log names each machine's job, or the ticket checked and what it waits for; a tick with an idle machine and a ticket left is a miss. Why (the maintainer, 2027-01-02): "why do i have to keep nudging you on this, we have compute available & you just leave it there idling?"
- **A changed decision was swept through `packages/` only (2027-01-01, #1495).** Two tests in `tests/` kept the old rule and CI found them. Guard: `git grep` the criterion ids and the old words over the whole repo, then run `tests/`, before the push (`CLAUDE.md`, "A changed decision sweeps what enforced the old one").
- **A merge of `main` dropped an import with no conflict (2027-01-01, #1503).** Guard: `yarn typecheck` and `yarn lint:caps` right after every merge, before the commit (`unattended-work.md`); the stray-merge check sees files, not lines.
- **A new chained ternary arrived on `main` while the rule that refuses them waited (2027-01-01, #1440).** Guard: a rule PR that turns a rule on is merged before more code lands (or the lead is told each day it waits): every merge of main into it costs a fix.
- **A process was stopped by a name pattern (`pkill -f`, 2027-01-01, the iMac).** Guard: stop only by the id the starting command recorded (`unattended-work.md`); when an agent's session must stop, use its recorded pid or let it finish.
- **A `sed` meant for one line changed every match (2027-01-01).** Guard: a scripted edit names a line that occurs once (python `count == 1` assert), and `git diff --stat` is read right after (`unattended-work.md`).
- **A new CSS value went in bare although the browser floor does not know it (2027-01-01, #1517).** Guard: a new value or API is checked against `docs/specs/browser-check.md` before it is written, and the self-review lens is asked about it.
- **A reused scratch file name kept an old commit message (2027-01-01).** Guard: message and body files get a name of their own under `set -o noclobber` (`unattended-work.md`).
- **Worktrees were removed by a batch that was not read first (2027-01-01).** Guard: before anything is deleted, list what is in it (`git status`, `git log origin/main..`), and never delete in a batch an agent chose.
