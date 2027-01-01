/* What a guest's failure says: the value it threw, or the host's own stack run out under it. */

/* What a guest threw: its message and stack as the PC's log shows them, and its own words, for
 * the PC's page alone (REPORTS-26): a string it threw, or its error's string message; never
 * `String()` of another value ("[object Object]" isn't anything it said). */
export function thrownParts(dumped: unknown): {
    message: string;
    stack: unknown;
    words: string | undefined;
} {
    const message =
        typeof dumped === 'object' && dumped !== null && 'message' in dumped
            ? String(dumped.message)
            : String(dumped);
    if (typeof dumped !== 'object' || dumped === null)
        return {
            message,
            stack: undefined,
            words: typeof dumped === 'string' ? dumped : undefined,
        };
    const words =
        'message' in dumped && typeof dumped.message === 'string' ? dumped.message : undefined;
    return { message, stack: 'stack' in dumped ? dumped.stack : undefined, words };
}

/* the host's own stack ran out: runaway recursion of the guest's */
export const isHostStack = (e: unknown): e is RangeError =>
    e instanceof RangeError && /maximum call stack/i.test(e.message);
