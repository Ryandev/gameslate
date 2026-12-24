/*
 * A shared result for failures a caller can act on (no save, game not running, file missing):
 * each function names its own kinds in plain words, `Success<'loaded', Save> | Failure<'no-save'>`.
 * A broken invariant still throws (`.claude/rules/code-quality.md`, "Expected failures are
 * returned; bugs throw"). A `cause` that comes from a plugin is plugin-controlled text: log it on
 * the PC only (`security-design.md`). Pure, so plugins get it too.
 */

export type Success<Kind extends string, Value = undefined> = {
    readonly success: true;
    readonly kind: Kind;
    readonly value: Value;
};

export type Failure<Kind extends string> = {
    readonly success: false;
    readonly kind: Kind;
    readonly cause?: Error;
};

/**
 * Throws `message` unless `result` is a success; afterwards TypeScript knows it is one. A failure's
 * `cause` rides on the thrown error as its `{ cause }`, so the top of the stack shows why.
 */
export function guardSuccess<R extends Success<string, unknown> | Failure<string>>(
    result: R,
    message: string,
): asserts result is Extract<R, { success: true }> {
    if (!result.success) {
        throw new Error(message, result.cause === undefined ? undefined : { cause: result.cause });
    }
}
