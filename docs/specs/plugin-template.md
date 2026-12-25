# The plugin template

What a new plugin repo, scaffolded from `packages/sdk/template`, starts with.

- **TEMPLATE-01** A new plugin repo's README carries, in one row under its title, a CI badge and a
  Release badge, each linking to its own workflow's runs (`Ryandev/gameslate-<id>`), as the core's
  README does (#179).
- **TEMPLATE-11** A new plugin repo's README carries the disclaimer of the core's README (unofficial,
  not affiliated, trademarks of their owners, no games, ROMs or copied artwork or audio) and a link
  to that repo's own issues for rights holders (#306).
- **TEMPLATE-12** A new plugin repo has a `LICENSE` file, the core's MIT licence, so `package.json`'s
  `"license": "MIT"` is backed by a file (#306).
- **TEMPLATE-13** A new plugin repo's `yarn lint:caps` lints the files git tracks and the new ones it
  doesn't ignore, so a new file's warning is reported before the full check; a file git ignores
  (`private/`) is not linted.
- **TEMPLATE-14** A new plugin repo has a `vitest.config.ts` setting `testTimeout` and `hookTimeout`
  to 30 000 ms, as the core's has since #248, so `yarn test` doesn't fail an ordinary test on
  vitest's 5 s default on a slow runner.
