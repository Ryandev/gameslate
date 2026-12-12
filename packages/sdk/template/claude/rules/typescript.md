---
description: TypeScript strictness, types at boundaries, imports
paths:
    - '**/*.ts'
---

# TypeScript

> The core repo's `.claude/rules/typescript.md` (in the core repo), the parts a plugin needs, word
> for word: the sdk's template test fails when they drift. Paths are the core repo's, except those
> under `plugin/`, `tools/` and `verify/`, which are this repo's too.

- No `any`, no `as` (except `as const`) outside tests. Narrow with zod, `in` checks or
  discriminated unions instead.
- Zod schemas are the source of truth for data crossing a boundary: `type X = z.infer<typeof
  XSchema>`. Don't hand-write a parallel interface.
- `import type` for type-only imports (enforced by `consistent-type-imports`).
- Discriminated unions get exhaustive `switch`es (`switch-exhaustiveness-check`), so a new
  `Condition` kind fails to compile wherever it isn't handled.
- Numbers from memory are explicit about width and sign (`readUInt16LE`, `>>> 0` for u32).
