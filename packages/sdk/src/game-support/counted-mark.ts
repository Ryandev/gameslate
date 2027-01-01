/*
 * The mark a share of things earns (docs/specs/game-support.md, SUPPORT-38).
 */

export type CountedMark = 'yes' | 'partial' | 'no';

/** The share of things that makes a `yes`, and a `partial`, in tenths (integers: no rounding at the edge). */
const YES_TENTHS = 8;
const PARTIAL_TENTHS = 1;

/** The mark for `found` of `total` things; with none to count there is nothing to see: `no`. */
export function markForShare(found: number, total: number): CountedMark {
    if (total <= 0) return 'no';
    if (found * 10 >= total * YES_TENTHS) return 'yes';
    return found * 10 >= total * PARTIAL_TENTHS ? 'partial' : 'no';
}
