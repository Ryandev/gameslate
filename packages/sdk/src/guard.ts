/*
 * Named guards: a function opens with the conditions it needs, each reading as a guard instead of
 * an `if (...) throw new Error(...)` (`.claude/rules/code-quality.md`, "Guards"). Pure, so plugins
 * get them too. Both narrow the type of what they checked.
 */

/** Throws `message` unless `condition` holds; afterwards TypeScript knows it did. */
export function guard(condition: unknown, message: string): asserts condition {
    /* eslint-disable-next-line gameslate/no-manual-guard -- the guard itself */
    if (!condition) throw new Error(message);
}

/** Throws `message` when `value` is `null` or `undefined` (0, '' and false pass); returns narrowed. */
export function guardNotNull<T>(value: T, message: string): asserts value is NonNullable<T> {
    /* eslint-disable-next-line gameslate/no-manual-guard -- the guard itself */
    if (value === null || value === undefined) throw new Error(message);
}
