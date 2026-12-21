---
description: A PR merges only with a review of its current head that says ready, every finding answered, and CI green; the lead session merges it
---

# Pull requests

The core's PRs (the MacBook session's, since 2026-12-20) merge only when all three hold:

1. **A review of the head.** The latest review comment starts
   `Review (lead session) of <head sha7>: ready`, or `Re-review (lead session) of <sha7>: ready`.
   The head may differ from that sha only by plain merges of `main`. A commit after the review
   that changes anything else needs a re-review.
2. **Every finding answered.** A review numbers its findings. The author replies once, per
   number: `1: fixed in <sha7>` or `1: declined: <why>`. The reviewer reads the replies, and says
   `ready` only when each is fixed or its reason accepted. A nit may be declined without a fix,
   but it's still answered.
3. **CI green on the head**, and the blind pass's "not met" findings (`docs/mfic.md`) either
   fixed or accepted by the maintainer in a reply.

**The lead session owns the PRs and merges them** once all three hold (the maintainer,
2026-12-21: "I want you to merge, but once all the checks pass (you=PR owner)"). It merges with
`gh pr merge <n> --merge` (a merge commit, as before), one PR at a time, re-reading the head and
its checks just before, and after each merge reads `main`'s CI and Demo page runs. Two PRs that
conflict merge in the order that keeps `main` green, the later one rebased by its author first.
An sdk change merged means an sdk minor or patch published (CLAUDE.md), and a merge never
deploys by itself. The `review-gate` status check (#182) holds (1) mechanically once it's
required on `main`.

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
