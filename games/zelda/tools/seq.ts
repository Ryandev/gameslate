/** xs[i], throwing when out of range (Python's IndexError) instead of yielding undefined. */
export function at<T>(xs: readonly T[], i: number): T {
    const v = xs[i < 0 ? xs.length + i : i];
    if (v === undefined) throw new Error(`index ${i} out of range (length ${xs.length})`);
    return v;
}

/** Python's min(xs, key=…): the first element with the smallest key. */
export function minBy<T>(xs: readonly T[], key: (x: T) => number): T {
    let best = at(xs, 0);
    let bestKey = key(best);
    for (const x of xs) {
        const k = key(x);
        if (k < bestKey) [best, bestKey] = [x, k];
    }
    return best;
}

/** Python's max(xs, key=…): the first element with the largest key. */
export function maxBy<T>(xs: readonly T[], key: (x: T) => number): T {
    return minBy(xs, x => -key(x));
}
