# Lint for what a plugin's bundle can reach

A plugin's bundle carries every sdk file its entry reaches, and the sandbox it runs in has no
`debug` and refuses a call of more than 65535 arguments. Until now both failed only in CI
(`tests/node-free.test.ts`, DEMO-20; `packages/sdk/src/host/spread-limit.test.ts`), which cost two
PRs a red run: #487 (a `debug` import in the sdk's actor cells) and #564 (`problems.push(...a, ...b)`
in the catalogue). The same two rules now fail at lint time, in the files they hold for. The scope
is in `tools/sdk-reach-scope.mjs`; a test keeps it in step with what the entries reach.

- **SDKREACH-01** A `debug` import in an sdk file a plugin entry can reach is a lint error
  (`no-restricted-imports`), whatever its form: default, named, `import type` or side-effect.
- **SDKREACH-02** A call, `new`, `.apply` or `Reflect` call in an sdk file a plugin ships that
  passes an array's length of arguments is a lint error (`gameslate/no-spread-call`), by the build's
  own check (`spreadProblems`), so a `/* spread-ok: <why> */` marker above the statement is
  accepted exactly as the build accepts it, and a bad marker is reported.
- **SDKREACH-03** The lint scope and the files the entries reach agree: every non-test file
  reachable from `@gameslate/sdk`, `@gameslate/sdk/plugin` or `@gameslate/sdk/assets-core` is under
  the `debug` rule, every non-host, non-`testing/` sdk file is under the spread rule, and nothing
  reachable is outside both. A file the entries reach that the scope misses fails a test, not CI.
- **SDKREACH-04** The `debug` ban holds in every form a bundle could load it by: a subpath
  (`debug/src/browser`, by `no-restricted-imports`), and `require('debug')` or a dynamic
  `import('debug')`, subpaths included (`gameslate/no-debug-module`), in the same files as
  SDKREACH-01. A computed specifier can't be read and is left to the build.
- **SDKREACH-05** `gameslate/no-spread-call` is tested as a rule, on snippets: an array or object
  spread, a rest, `.apply` or `Reflect.apply` with a literal list and a marked statement are
  accepted; `push(...x)`, `new X(...a)`, `.apply` or `Reflect.apply` or `Reflect.construct` with a
  list that isn't a literal, and a marker without a reason are reported.
- **SDKREACH-06** The import walk lives in `tests/walk-imports.ts`, which both
  `tests/node-free.test.ts` and `tests/sdk-reach-lint.test.ts` import: importing it registers no
  test blocks, so no describe runs twice.
