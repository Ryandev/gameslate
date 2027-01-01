/* Order by code unit, not by locale, so a file written from a sorted list is the same on every
 * machine. */
export function compareText(first: string, second: string): number {
    if (first === second) return 0;
    return first < second ? -1 : 1;
}

/* the same order over the key of a `[key, value]` pair */
export function compareByKey(
    first: readonly [string, unknown],
    second: readonly [string, unknown],
): number {
    return compareText(first[0], second[0]);
}
