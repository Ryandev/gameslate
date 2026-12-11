---
description: TypeScript strictness, types at boundaries, imports
paths:
    - '**/*.ts'
    - '**/*.tsx'
---

# TypeScript

- New code (`packages/sdk`, `packages/sources`, `packages/drive`, plugin repos) compiles with `tsconfig.strict.json`:
  `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`,
  `noUnusedLocals`/`Parameters`, `isolatedModules`. Legacy packages adopt it as they're migrated.
- No `any`, no `as` (except `as const`) outside tests. Narrow with zod, `in` checks or
  discriminated unions instead.
- Zod schemas are the source of truth for data crossing a boundary: `type X = z.infer<typeof
  XSchema>`. Don't hand-write a parallel interface.
- `import type` for type-only imports (enforced by `consistent-type-imports`).
- Discriminated unions get exhaustive `switch`es (`switch-exhaustiveness-check`), so a new
  `Condition` kind fails to compile wherever it isn't handled.
- Numbers from memory are explicit about width and sign (`readUInt16LE`, `>>> 0` for u32).
