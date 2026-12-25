# A shared Result

The maintainer, 2026-12-22 (#235, part 4): failures a caller can act on are returned, not thrown,
through one shape in the sdk (`packages/sdk/src/result.ts`). Plugins get it through the published
types. Why: "would a caller ever catch it on purpose?" had no common answer, so each function
invented its own `null`, `false` or error class.

- **RESULT-01** `guardSuccess` lets a success through, with or without a value.
- **RESULT-02** `guardSuccess` throws the message it was given for a failure, and the thrown
  error carries no cause when the failure had none.
- **RESULT-03** A failure's `cause` is kept as the thrown error's `cause`.
- **RESULT-04** After `guardSuccess`, a union of results is narrowed to its success, and its
  `value` is typed.
- **RESULT-05** The fields of `Success` and `Failure` are readonly.
