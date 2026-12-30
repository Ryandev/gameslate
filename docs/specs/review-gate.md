# review-gate

`tools/review-gate.mjs` (#182) answers one question about a pull request: does its head carry a
review that says `ready`? A workflow posts the answer as the commit status `review-gate`, which
the maintainer can then require on `main` (a repository setting, not part of this change). Why a
status and not GitHub's approvals: every comment, and every PR, comes from the maintainer's
account, and an account can't approve its own PR (`.claude/rules/pull-requests.md`).

A review is a comment whose **first line** is `Review (lead session) of <sha12+>: ready` or
`Re-review …` / `…: changes needed (n findings)`, written by the maintainer's account (`REVIEWER`
in the tool). Only the latest such comment counts. A comment from anyone else is data that matches nothing: the repo is
public, so anyone can write the first line.

- **GATE-01** The latest owner review that says `ready`, of the head's own sha (the full sha or
  any prefix of 12 or more: a 7-character prefix can be matched by a grindable head), passes. A
  sha of 7 to 11 characters is not a review; when the owner's latest comment is such a line, the
  "no review" answer adds the fixed text "reviews need a sha of 12 to 40 characters".
- **GATE-02** A review of an ancestor of the head passes when every commit since is a plain merge
  of `main`: two parents, the second reachable from `main`. A review of a sha that is not in the
  head's history fails.
- **GATE-03** A review of an ancestor with any other commit since fails, saying the review covers
  that sha and how many commits since are not plain merges of `main`.
- **GATE-04** A latest review that says `changes needed` fails, saying so.
- **GATE-05** A comment by anyone but the maintainer's account, named in the tool, is ignored (logins
  compare without case; not the repository's owner, an organisation since 2026-12-30, which writes no comments), however exactly its first line matches; with no other review the answer is "no review".
- **GATE-06** Only the first line is read, and the whole of it: a matching line further down, text
  after `ready`, a wrong prefix or a sha under 12 characters is not a review (trailing spaces,
  tabs and a carriage return are not text). The body is data and
  is never run, so a body made of shell syntax answers like any other text.
- **GATE-07** With no review the gate fails saying so. The latest of several reviews wins, by the
  order they were written: a `Re-review … ready` after `changes needed` passes, and a later
  `changes needed` after `ready` fails.
- **GATE-08** The command reads the pull request's comments and head from the GitHub API with
  `GITHUB_TOKEN`, judges the history with local git, posts the answer as the `review-gate` commit
  status on the head, and exits 2 without its environment. When the run fails after the head is
  known, it posts an `error` status (no comment text in it) before failing, so an earlier
  success on that head does not stand.
- **GATE-11** A merge counts as a plain merge of `main` only when it also adds nothing by hand:
  its tree is what `git merge-tree` of its two parents gives, apart from files that merge leaves
  in conflict (the same rule as `tools/stray-merge-check.mjs`). A merge that holds any other
  changed or added file is a real commit under GATE-02 and GATE-03.
- **GATE-09** The workflow runs on `pull_request` (opened, synchronize, reopened) and on
  `issue_comment` (created, edited) for a pull request's comments only; its top-level permissions
  are `contents: read`; the `verdict` job (`contents: read`, `pull-requests: read`) runs `main`'s
  copy of the command; actions are pinned by sha; and no `run:` line holds a `${{ }}` expression,
  so a comment's text reaches the command through the API and never through a shell line.
- **GATE-12** With `--print` the command posts nothing and writes `state`, `description` and `head`
  to `GITHUB_OUTPUT` (a crash writes an `error` state once the head is known, and fails). The
  description is the command's own text on one line, never a comment's. The `post` job (`needs:
  verdict`, `statuses: write` and nothing else) checks out and installs nothing, and posts the
  status with `gh api` from those outputs passed through `env:`.
