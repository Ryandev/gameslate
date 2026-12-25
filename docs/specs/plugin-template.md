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
- **TEMPLATE-15** `@gameslate/sdk/testing` exports `playAsNext`, the walk a plugin's tests use to
  play a pack's walkthrough as the Next step (what Next shows, in order, and each held-back thing a
  step's title names), so the template's next-step test and a pack's own tests import one copy.
  Nothing a plugin's `live.ts` imports from `@gameslate/sdk` or `@gameslate/sdk/plugin` reaches it,
  and the template's next-step test carries no copy of the walk.
