# Strict TypeScript

The maintainer, 2026-12-22 (#235): every package compiles with the strict options in
`tsconfig.strict.json`, not only the base config. Why: the daemon and web had stayed on the loose
base unnoticed until #235 moved them.

- **STRICT-01** Every `packages/*/tsconfig.json` extends `tsconfig.strict.json`, so a package
  can't go back to the loose base unseen. No package is exempt.
- **STRICT-02** The lint rule `mabel/no-bare-min-max` (`tools/eslint-rule-no-bare-min-max.mjs`, in the repo's own
  plugin) reports `Math.min` or `Math.max` handed as it is to `reduce`, `reduceRight`, `map` or `flatMap`, in every
  `.ts`, `.tsx`, `.mjs`, `.mts` and `.js` file: those call it with the index and the whole list after the value, and
  the answer is NaN. An arrow that names the two values, a spread into one call, `apply`, and any other callback are
  accepted. It is an error, as the repo has none (`yarn lint:caps` does not rise). _(Metroid Prime 2, 2027-01-01)_
