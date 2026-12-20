/*
 * Folds and appends by loop, never by spreading an array into a call: the core's QuickJS sandbox
 * refuses a call of more than 65535 arguments where Node takes far more, so `Math.min(...xs)` over
 * a big map passes vitest and fails in the sandbox (`gameslate-plugin build` refuses the spread).
 */

import { guard } from './guard.js';

/**
 * The least and greatest of `values`. Throws on none, or on one that isn't a finite number: either
 * would frame or band a drawing on NaN or infinite pixels. `what` names the values in the error.
 */
export function extent(values: Iterable<number>, what: string): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    let seen = false;
    for (const v of values) {
        guard(Number.isFinite(v), () => `${what} include ${v}`);
        seen = true;
        if (v < min) min = v;
        if (v > max) max = v;
    }
    guard(seen, `no ${what}`);
    return { min, max };
}

/** Appends `items` to `into`, in order. */
export function append<T>(into: T[], items: Iterable<T>): void {
    for (const item of items) into.push(item);
}

/** Each id seen before in `ids`, in order (an id three times is listed twice). */
export function duplicates(ids: readonly string[]): string[] {
    const seen = new Set<string>();
    return ids.filter(id => (seen.has(id) ? true : (seen.add(id), false)));
}
