# Strict TypeScript

The maintainer, 2026-12-22 (#235): every package compiles with the strict options in
`tsconfig.strict.json`, not only the base config. Why: the daemon and web had stayed on the loose
base unnoticed until #235 moved them.

- **STRICT-01** Every `packages/*/tsconfig.json` extends `tsconfig.strict.json`, so a package
  can't go back to the loose base unseen. No package is exempt.
