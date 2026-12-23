---
description: A PR merges only with a review of its current head that says ready, every finding answered, and CI green; the session that raised it merges it
---

# Pull requests

The core's PRs (the MacBook session's, since 2026-12-20) merge only when all three hold:

1. **A review of the head.** The latest review comment starts
   `Review (lead session) of <head sha7>: ready`, or `Re-review (lead session) of <sha7>: ready`.
   The head may differ from that sha only by plain merges of `main`. A commit after the review
   that changes anything else needs a re-review.
2. **Every finding that holds the merge answered.** A review numbers its findings. The author
   replies once, per number: `1: fixed in <sha7>` or `1: declined: <why>`. What holds a merge
   depends on the round (below).
3. **CI green on the head.**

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
merge it, if the macbook raises a PR, let it merge it." The lead session reviews the MacBook's
PRs and posts the literal first line below; the MacBook merges its own once all three hold, and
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
Review (lead session) of a1b2c3d: ready
Review (lead session) of a1b2c3d: changes needed (2 findings)
Re-review (lead session) of e4f5a6b: ready
```

Why: on 2026-12-20 and 21, PRs got reviews as free text in comments posted from the same account
as the author's replies, and nothing said which head a review covered. #158's request for
approved baselines went unanswered overnight. The PR watch's first version matched the wrong
comments, so it would have counted the author's replies as reviews. GitHub's own approvals can't
be used: every comment comes from the maintainer's account, and an account can't approve its own
PR.

This session's own commits go straight to `main` through `check-and-commit` (CLAUDE.md) and
aren't PRs; the lenses and, for criteria, the blind pass still review them before they land.
