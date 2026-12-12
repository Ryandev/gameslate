---
description: When a fallback is legitimate and when the code must throw — the expected-absent test
paths:
    - '**/*.ts'
    - '**/*.mjs'
---

# Fail loud

> The core repo's `.claude/rules/fail-loud.md` (in the core repo), the parts a plugin needs, word
> for word: the sdk's template test fails when they drift. Paths are the core repo's, except those
> under `plugin/`, `tools/` and `verify/`, which are this repo's too.

From Workspace3's `fail-loud.md`.

A fallback (`null`, a default, skip, swallow-and-continue) is legitimate **only when both** hold:

1. **Expected.** The absent or failed state is a designed-for, normal case.

2. **Real value source.** The fallback resolves to a genuine value, not a guess.

If either leg fails, **throw**.

| Case | Expected? | Real value? | Do |
|---|---|---|---|
| A game without a Quick Reference | yes | the panel simply isn't offered | soft |
| A pack's `pinNotes` file absent (not extracted yet) | yes | no notes; pins show their label | soft |
| A `pinNotes` file in the older shape, or invalid | no | none | banner: rebuild in the cog |
| An older launch wrapper omits a counter or flag set the plugin lists in `wrapperMayOmit` | yes (until the game is relaunched) | the daemon's own read of it | soft |
| A flag set isn't streamed yet, so status is unknown | yes | status `untracked`, **not** "missing" | soft, and say so in the UI |
| Registry JSON fails the schema | no | none | **throw** |
| Unknown build id for a memory read | no | offsets would be guesses | **throw / refuse to attach** |
| Missing required config (port, token file) | no | none | **throw** |

## Two traps

- **Unknown is not false.** If the data isn't there, don't render "missing" or "not collected".
  Render "not tracked". The collectibles checklist does this.
- **Catch-and-report is a throw in disguise.** If you catch an error only to log it and continue
  with fabricated state, remove the catch.
