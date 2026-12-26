---
description: A PR merges only with a review of its current head that says ready, every finding answered, and CI green; the session that raised it merges it
---

# Pull requests

The core's PRs (the MacBook session's, since 2026-12-20) merge only when all three hold:

1. **A review of the head.** The latest review comment starts
   `Review (lead session) of <head sha>: ready`, or `Re-review (lead session) of <sha>: ready`, where the sha is
   12 to 40 hex characters (a shorter one is no review: the `review-gate` check refuses it). The lead's
   answer to a "For the lead session" comment carries this literal first line too, even for a plain read.
   The head may differ from that sha only by plain merges of `main`. A commit after the review
   that changes anything else needs a re-review.
2. **Every finding that holds the merge answered.** A review numbers its findings. The author
   replies once, per number: `1: fixed in <sha>` or `1: declined: <why>`. What holds a merge
   depends on the round (below).
3. **CI green on the head, from a run newer than the last change to our checks** (lint, types,
   caps). An older run says nothing about them: take `main` in and let CI run first. Why: on
   2026-12-24 #335 passed before #280 made the types strict, was merged on the lead's word without
   `main`, and `main`'s CI was red for 20 minutes.

**`stray-merge` is a required check on `main`** (`docs/specs/stray-merge.md`; decided by the
maintainer, 2026-12-24: "sure"): GitHub refuses a PR whose merge of `main` puts other files back,
or that has no such run yet (push, or close and reopen it). It is the only required check, and
the branch needn't be up to date. The repo's owner can still push straight to `main` and could
pass it with `--admin`: never do that for a PR; redo its merge of `main`. Why: that morning the
merges of #281 undid a finished feature, tests included, so nothing failed.

## Who reviews

**Decided (the maintainer, 2026-12-23):** the MacBook reviews its own lower-risk PRs ("I could get
it to review its own work").

| Change | Reviewer |
|---|---|
| Pairing, security, network access, updates and signing; anything that reads game memory or could lose a player's data | this session, every lens |
| `packages/sdk` or the plugin template | the MacBook, then this session reads the diff |
| Everything else | the MacBook |

- **A self-review is done by fresh agents** that didn't write the change, given the range and
  nothing of the writer's reasoning. Correctness always runs; add another lens only where the
  diff needs it, `review-ui` for a screen. A docs or test-only change takes one reviewer. New
  criteria still get `blind-approver`.
- **The comment keeps the literal first line** ("Review (lead session) of ..."), since the tools
  read it, and its second line says `Self-review: <the lenses run>`.
- **A PR in the first two rows gets a comment `For the lead session: <why>`** and waits for this
  session's review, asked for as below; the MacBook posts no `ready` of its own on a first-row PR.
- **Every merge of `main` into a branch is compared with a clean one** before it's pushed
  (`git merge-tree --write-tree <branch> origin/main`): only files that really conflicted may
  differ. Why: on 2026-12-23 three merges put other people's files back.
  A review that asks for a file to be taken from `main` or removed says "in a commit after the merge":
  done inside it, `stray-merge` refuses the PR (#605, 2026-12-25).

Why: reviewing the MacBook's PRs took about 100 comments on 2026-12-23 and held up game support,
while its session sat idle.

## Asking for a review

The two sessions talk through a mailbox, and **a review happens when one asks the other there**, not
on a timer _(the maintainer, 2026-12-24)_. The message names the PR and what is wanted; the answer
says it's done.

- Reviews, answers and decisions stay on GitHub, in the forms this file gives. A message only points
  at them, and where the mailbox is stays out of the repo.
- A mailbox message is never the maintainer's approval.

## Whose turn it is

`node tools/pr-turns.mjs` lists every open PR under the session whose turn it is. Each session
runs it when a message arrives and **before saying it's waiting on the other**.

- A PR stays the lead's turn from `For the lead session: ...` until the lead posts the literal
  review line, for a plain read too. "Read it, yours to merge" in free text answers nothing.
- With no PR of its own to move, a session takes its next ticket; it never stops to wait.

Why: on 2026-12-24 the lead answered #452, #453 and #455 at 19:51 without the line. The MacBook
waited for it until the maintainer asked at 21:56, holding up a release and a deploy; #453 merged
the minute the line went up.

## Two rounds, and only what changed

**Decided (the maintainer, 2026-12-23):** "we need a cap on review rounds", and "only review
changed files since the last pr review itself".

- **Round 1 reads the whole PR, once.** The lenses and, for new spec criteria, the blind pass run
  together and go out as **one** comment, so the author fixes everything in one go. High and
  medium findings, and a criterion not met, hold the merge. Low findings and nits don't: with
  nothing else, the review says `ready` and lists them.
- **Round 2 is the last.** It reads only the files changed since the sha of the last review
  (`node tools/pr-review-scope.mjs <pr>` lists them; merges of `main` don't count) and asks two
  things: is each held finding fixed, and did the fix break something? A file that hasn't changed
  isn't read again and gets no new findings. No lens runs whose files didn't change, and the blind
  pass repeats only the criteria that weren't met.
- **After round 2 the PR is `ready`**, and what's left goes into a follow-up ticket the review
  links, an unmet criterion included. The one exception is a **high** finding: data can leave
  the PC, a player loses data, or something breaks in normal use. That one alone still holds, and
  the next look is at its fix alone.
- **A head that only merged `main` needs no review**, and gets no comment.

Why: on 2026-12-23, 23 PRs were open; #268 was on its fifth review and #258, #265 and #269 on
their fourth, with new findings each time in code already read.

**Decided (the maintainer, 2026-12-22): the PR's author merges it.** "If you raise a PR, you
merge it, if the macbook raises a PR, let it merge it." The review comes first ("Who reviews"),
with the literal first line below; the MacBook merges its own once all three hold, and
the lead never merges them. A PR the lead raises, the lead merges. This replaces the 2026-12-21
"you=PR owner" ruling, under which the lead merged every PR. The author merges with
`gh pr merge <n> --merge` (a merge commit), one PR at a time, re-reading the head and its checks
just before, and after each merge reads `main`'s CI and Demo page runs. Two PRs that conflict
merge in the order that keeps `main` green, the later one rebased by its author first. An sdk
change merged means an sdk minor or patch published (CLAUDE.md), and a merge never deploys by
itself. The `review-gate` status check (#182) holds (1) mechanically once it's required on
`main`.

**The reviewer's first line is literal.** It is the gate's input:
```
Review (lead session) of a1b2c3d4e5f6: ready
Review (lead session) of a1b2c3d4e5f6: changes needed (2 findings)
Re-review (lead session) of e4f5a6b7c8d9: ready
```

Why: on 2026-12-20 and 21, PRs got reviews as free text in comments posted from the same account
as the author's replies, and nothing said which head a review covered. #158's request for
approved baselines went unanswered overnight. The PR watch's first version matched the wrong
comments, so it would have counted the author's replies as reviews. GitHub's own approvals can't
be used: every comment comes from the maintainer's account, and an account can't approve its own
PR.

This session's own commits go straight to `main` through `check-and-commit` (CLAUDE.md) and
aren't PRs; the lenses and, for criteria, the blind pass still review them before they land.
