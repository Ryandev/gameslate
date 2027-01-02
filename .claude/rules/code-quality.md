---
description: Naming, comments, simplicity, guards — the house style for all code
---

# Code quality

Distilled from Workspace3's `code-quality.md`.

## Principles

- **Slim first.** Build the simplest thing that fully works. Add an abstraction, a check or a file
  only when the simple version provably falls short. The expensive mistake is the unrequested
  abstraction.
- **Single responsibility.** If a function needs a comment to explain *what* it does, split it.
- **Reference, don't copy.** Import from one source of truth. A copy that must exist (e.g. a table
  mirrored between a TS pack and a Python tool) says why at its top and has a test that fails when
  the copies drift.
- **Constants over magic numbers.** Name them, with units: `timeoutMs`, `strideBytes`.

## Names

- Name the operation in plain words: verb + object (`readSceneFlags`, `markPinCollected`).
- `get` throws when missing, `find` returns `undefined`.
- Conversions name both sides: `snapshotToState`, `wadToFloorplan`.
- One concept, one word. Don't call the same thing `landmark`, `pin` and `marker`. (Today: a
  **pin** is a map marker; a **landmark** is its registry record. Keep it that way.)
- A result is a union of plain words (`'collected' | 'missing' | 'untracked'`), not a boolean
  pair.

## Comments

Explain *why*, never *what*. Use `/* */` style. No narration of the next line, no history essays,
no comment longer than the code it explains. A workaround comment says what it works around and
how to tell when it can be removed.

## Guards

- Validate untrusted input **once, at the boundary** (WebSocket messages, registry JSON,
  check-notes JSON, IPC) with zod. After that, trust the types.
- Don't guard what the type already guarantees.
- Unexpected conditions fail loud (`fail-loud.md`).
- **Expected failures are returned; bugs throw** (`Success`/`Failure`, `guardSuccess` in
  `@mabelguide/sdk`). A failure a caller can sensibly act on (no save, game not running, file
  missing) is returned as `Failure<'kind'>` beside `Success<'kind', Value>`, each function naming
  its own kinds in plain words. A broken invariant still throws, through `guard()` or
  `guardSuccess`. The test: would a caller ever `catch` it on purpose? A plugin's `cause` is logged
  on the PC only (`security-design.md`). No sweeping rewrite: a throw becomes a `Failure` when the
  code is touched.
- **A guard reads as a guard.** Write `guard(cond, msg)` or `guardNotNull(value, msg)` from
  `@mabelguide/sdk` at the top of the function, never `if (!x) throw new Error(msg)`. Both narrow
  the type, so `guardNotNull(row.id, 'row has no id')` leaves `row.id` non-null below. `guardNotNull`
  checks `null`/`undefined` only (0, `''` and `false` pass); anything else is `guard`. A throw of
  a typed error (`TypeError`, a class of ours), one with a `{ cause }` or one that does work first
  stays an `if` (the rule skips a throw with a second argument). The message is built before the
  check runs, so a guard in a hot loop passes a function, `guard(cond, () => \`bad ${n}\`)`, which
  runs only on failure. A message that has to `await` or does other work can't be lazy: keep the
  `if` under `/* eslint-disable-next-line mabel/no-manual-guard -- <why> */`. The rule is
  about `throw new Error(...)`; `throw Error(...)` (no `new`) is not covered.
  Backed by `mabel/no-manual-guard`, an `error` in every package: a guard that can't be a
  `guard()` stays an `if` under the disable above.
- **Files a tool loads without a bundler can't import `@mabelguide/sdk`.** `tools/*.mjs` and
  `scripts/*.mjs` run some `.ts` files with Node's own type stripping (`tools/unpack-preset.mjs` →
  `daemon/src/install/zip.ts`; `tools/ui-check-bar.mjs` → `sdk/src/theme/colours.ts`), which can't
  resolve the sdk index's `./x.js` specifiers. Those files keep their `if (...) throw` under an
  `eslint-disable mabel/no-manual-guard` that says so. `yarn build` fails on a `zip.ts` that does (through `fetch-presets.mjs`); for `theme/colours.ts`
  it is `tests/ui-check-bar.test.ts` that fails.
- Every `if / else if` chain over a closed set ends in an `else` that guards or says why it skips.

## An sdk field ships with what draws it

A field the core must act on (hide, filter, draw) is published in the same sdk version as the code
that acts on it. A core in between reads the field and ignores it, and a plugin's `minSdk` can't
tell the two apart. Why: on 2026-12-26 a pin's `goal` was merged before the Map filtered by it; a
plugin using it there drew 13 marks for one, so it waits for the version that has the drawing.

## Readable in one pass

Signs a function needs restructuring: more than about 5 hops to reach the real work; a parameter
that switches mode; two code paths doing the same job; data typed `unknown` where you need to see
it. ESLint warns at complexity 15, 80 lines per function and 400 per file. These are capped
warnings, so new code should come in under them.

- **One pass: read the changed path end to end before pushing.** If you can't explain it without
  opening a second file, neither can the reviewer; fold the hops or name them.
- **Collect, then decide.** A function that gathers data does not also choose what to do with it:
  it returns a `kind`-tagged result (`{ kind: 'found', ... } | { kind: 'missing' }`) and the
  caller decides in one place with a `switch` (the compiler checks it is exhaustive:
  `switch-exhaustiveness-check`). A `{ kind: 'failed' }` that carries no payload cannot be
  written to state by mistake.
- **No chained ternaries**: early returns in a small function that decides, then a `switch` that draws
  (`screenFor` and `Screen` in `packages/web/src/App.tsx`). One `a ? b : c` is fine. `no-nested-ternary`.
- **No one-letter names** but `x`, `y`, `z` and `_`, in an inline arrow or a loop too: `pins.map(pin => pin.id)`.
  `id-length`, and `mabel/short-name` for `const { a } = b` and `private a: string`; a type's own parameter names
  and imports are left. Each rule has a count of its own per area in `lint-caps.json`, so a new one is refused (#1440,
  the maintainer, 2027-01-01: "single character variables - not great", "I dont want to see chained ternary statements").
- **Argument shape.** An options object at 5 or more parameters (`max-params: 4`, a capped
  warning), and at 2 or more parameters of the same type, however few: `(siteId, documentId)`
  type-checks swapped, `({ siteId, documentId })` can't be. The same-type half is a review
  check: no lint rule can see it. Order doesn't matter for `min`/`max`-style maths.
- **Catch blocks.** Every `catch` rethrows or says in a comment how it recovers (and logs a
  `debug` line when someone would want to know). No empty or silent catch. Backed by
  `mabel/catch-recovers`; the full rule is in `fail-loud.md`.

## No machine paths in tracked files

A path or host that belongs to one machine (a home folder, the gaming PC's address, where a ROM
or a decomp sits) comes from the environment or the git-ignored `.env.local`, read with
`requireLocalEnv` (`tools/local-env.mjs`), which throws naming the variable when it's missing.
Never a default: list the variable in `.env.local.example`. Verify specs use `${NAME}`s and
paths relative to the spec. Tests use `/home/user/`. `tests/machine-paths.test.ts` fails on a
home folder in tracked code or config. Why: until 2026-12-05 tools defaulted to one person's
scratch folders and PC address, so they ran nowhere else and the repo couldn't go public.
