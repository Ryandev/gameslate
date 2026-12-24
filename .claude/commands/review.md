---
description: Run the GameSlate review lenses over a change and report ranked findings
argument-hint: '[git range, default: uncommitted changes, or e.g. main~3..HEAD; or #<issue> for a design]'
---

Review the change `$ARGUMENTS`. If no range is given, review uncommitted work (`git diff HEAD`);
if there is none, review the last commit (`HEAD~1..HEAD`).

A design (`#<issue>`, or a change only to `docs/specs/`): read it (`gh issue view <n> --comments`),
then launch `review-security` and `review-correctness` on it, plus `review-fail-loud` and
`review-ui` when it describes what the UI shows. Give each the issue number or the spec range.
Verify and report as in steps 3 and 4, citing the design's words. Specs are written before code
(`testing.md`), so this is the review a feature gets before it's built.

A core PR that already has a review of ours (`.claude/rules/pull-requests.md`, "Two rounds, and
only what changed"): run `node tools/pr-review-scope.mjs <pr>` first. It prints the round, the
last reviewed sha and the files changed since. Give each lens **only those files and the held
findings**, and skip a lens none of whose files changed. No files: no review. Round 2 is the last:
what isn't high goes into a follow-up ticket and the PR is `ready`.

A PR reviewed by its own session (`pull-requests.md`, "Who reviews"): check there first that it
isn't the lead session's to review. Then run only the lenses that section names, not all six.

For code:

1. Run `git diff --stat <range>` and decide which lenses apply. All six apply to most code
   changes; skip `review-data-licensing` when no data/tools/registry files changed. Add
   `review-security` when the change touches the sandbox, daemon routes or access, the web app's
   storage, network calls or HTML, the memory reader, deploy tools, workflows or dependencies.
   Add `review-ui` when the change touches `packages/web` styles or components (rebuild and
   retake `.harness/shots/` first), or to review a mockup by itself.
2. Launch the applicable lenses **in parallel** (one Agent call each, in a single message):
   `review-correctness`, `review-fail-loud`, `review-test-quality`, `review-type-safety`,
   `review-pack-boundary`, `review-data-licensing`, `review-security`, `review-ui`. Give each
   the range and nothing else. They read the rules themselves.
   When the change claims spec criteria (ids in its commits or PR), launch `blind-approver`
   in the same message. Give it only the criterion ids, the base commit and a worktree of the
   head; never the range, the PR text or a summary (`docs/mfic.md`). A criterion it calls "not
   met", or "can't tell blind", that the lenses passed is reported as its own finding, unresolved.
3. Verify before reporting: for each high/medium finding, open the cited code yourself and
   confirm it. Drop anything you can't confirm, and say how many you dropped.
4. Report one merged list ranked by severity, de-duplicated across lenses, each with file:line,
   the concrete failure, and the fix. Then ask whether to apply the fixes.
