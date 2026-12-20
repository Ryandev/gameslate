---
description: The ESLint warning/error ratchet — caps only go down
---

# Lint caps

Workspace3's ratchet:

- New rules start as `warn`. Each area's error and warning counts are capped in `lint-caps.json`.
- `yarn lint:caps` fails if any count rises above its cap. After fixing problems, run
  `yarn lint:caps --update` to lower the caps and commit the file with the fix.
- A pre-commit hook (`.githooks/pre-commit`, enabled by `yarn install`) runs `yarn lint:caps`, so a
  commit that raises a cap is refused. It is a backstop: still run `yarn check` before committing.
- A cap may only rise in a **formatting-only** commit (reformatting changes line counts), and the
  commit message must say so.
- The one other exception: a lint-config fix that makes files lint for the first time (they
  previously failed to parse, which counts as one error per file) may raise a warning cap to the
  problems it reveals, in the same commit that fixes the config, and the commit message must say so.
- A **new rule** may raise a cap to its first count (from 0), in the commit that adds the rule;
  the commit message says so. From then on the cap only goes down.
- When an area reaches 0 warnings for a rule across the repo, promote the rule to `error`. Both
  GameSlate rules below are at zero everywhere and are `error`; a new rule starts as `warn` again.
- GameSlate's own rules (`gameslate/no-manual-guard`, `gameslate/catch-recovers`) live in
  `tools/eslint-plugin-gameslate.mjs`, tested in `tests/eslint-plugin-gameslate.test.ts`.
