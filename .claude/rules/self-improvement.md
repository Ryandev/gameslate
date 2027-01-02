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

- **A machine stood idle while a list of jobs existed (2026-12-28, again 2027-01-01).** The rule was written and read each tick, yet the iMac and the Thinkpad were reported idle for hours while dozens of tickets were open. Guard: every tick's log line names, for each machine, the job it runs or the ticket that was checked and why it is blocked (`unattended-work.md`); "no safe item" is never written without a ticket number after it. A tick with an idle machine and an unchecked ticket is a miss.
- **A changed decision was swept through `packages/` only (2027-01-01, #1495).** Two tests in `tests/` kept the old rule and CI found them. Guard: `git grep` the criterion ids and the old words over the whole repo, then run `tests/`, before the push (`CLAUDE.md`, "A changed decision sweeps what enforced the old one").
- **A merge of `main` dropped an import with no conflict (2027-01-01, #1503).** Guard: `yarn typecheck` and `yarn lint:caps` right after every merge, before the commit (`unattended-work.md`); the stray-merge check sees files, not lines.
- **A new chained ternary arrived on `main` while the rule that refuses them waited (2027-01-01, #1440).** Guard: a rule PR that turns a rule on is merged before more code lands (or the lead is told each day it waits): every merge of main into it costs a fix.
- **A process was stopped by a name pattern (`pkill -f`, 2027-01-01, the iMac).** Guard: stop only by the id the starting command recorded (`unattended-work.md`); when an agent's session must stop, use its recorded pid or let it finish.
- **A `sed` meant for one line changed every match (2027-01-01).** Guard: a scripted edit names a line that occurs once (python `count == 1` assert), and `git diff --stat` is read right after (`unattended-work.md`).
- **A new CSS value went in bare although the browser floor does not know it (2027-01-01, #1517).** Guard: a new value or API is checked against `docs/specs/browser-check.md` before it is written, and the self-review lens is asked about it.
- **A reused scratch file name kept an old commit message (2027-01-01).** Guard: message and body files get a name of their own under `set -o noclobber` (`unattended-work.md`).
- **Worktrees were removed by a batch that was not read first (2027-01-01).** Guard: before anything is deleted, list what is in it (`git status`, `git log origin/main..`), and never delete in a batch an agent chose.
- **The session's checkout stood 826 commits behind `main` (2027-01-02),** so it and every agent it briefed read old rules; this file had never been loaded. Guard: the lead's script brings the checkout along after every merge and every hour; the repo's own check is #1611, not built yet.
- **Findings were kept in private notes as "left for later" (2027-01-02):** sixteen merged pull requests had low findings in no ticket. Guard: the hourly reminder asks for the ticket number beside each such line; the repo's own check, that a fix says where else the fault could be, is #1599, not landed yet.
- **One ticket was given to two machines (2027-01-02, #1610):** named in a mail, then handed to an agent. Guard: a ticket is handed out only after its comments were read for "Taken" and the last mails to the other session too; the one who starts writes "Taken" first (`unattended-work.md`).
