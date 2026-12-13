---
description: Run the plugin review lenses over a change or a release and report ranked findings
argument-hint: '[git range, default: uncommitted changes; e.g. v0.1.0..HEAD before a release]'
---

Review the change `$ARGUMENTS`. If no range is given, review uncommitted work (`git diff HEAD`);
if there is none, the last commit (`HEAD~1..HEAD`). Before a release, review everything since
the last release's tag (`v0.1.0..HEAD`).

The lenses are the prompts in `.claude/agents/review-*.md`. An agent without slash commands or
subagents (Gemini CLI, Codex, any other) runs the same steps: read each lens file and apply it
to the range itself, one lens at a time, then verify and report as below.

1. Run `git diff --stat <range>` to see what changed.
2. Launch the lenses **in parallel** (one Agent call each, in a single message), giving each the
   range and nothing else; they read the rules themselves:
   - `review-data-licensing`: game text, traced positions or geometry, table values, assets.
   - `review-evidence`: addresses and image sha1s traced to a recorded source, labels no
     stronger than the runs behind them.
   - `review-fail-loud`: unknown shown as 0 or false, softened throws.
   - `review-correctness`: logic, bit and byte maths, id mismatches.
   - `review-test-quality`: missing, weak or weakened tests.
   - `review-type-safety`: `any`, casts, unvalidated input.
   - `review-security`: what the manifest asks for, what leaves through state and text, the
     release workflow and dependencies.
   Skip a lens only when the range touches nothing it reads (a README-only change still gets
   data licensing and evidence), and say which you skipped.
3. Verify before reporting: for each high or medium finding, open the cited lines yourself and
   confirm them. Drop anything you can't confirm, and say how many you dropped.
4. Report one merged list ranked by severity, de-duplicated across lenses, each with file:line,
   the concrete failure and the fix. High findings must be fixed before a release. Then ask
   whether to apply the fixes.
