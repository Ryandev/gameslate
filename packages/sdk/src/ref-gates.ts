import type { Catalogue } from './catalogue/catalogue.js';
import type { Condition } from './condition.js';

/*
 * The gates a game's manual (its Ref) keeps writing by hand, said once (SPOILERS-32 to 34): a part
 * only the player's Reveal opens, and a flag no run has proved held back by one that has.
 */

/** The prefix of a flag no decoder streams: `revealOnly`'s flag always reads unknown. */
export const REVEAL_ONLY_PREFIX = 'revealOnly:';

/**
 * A gate nothing but the player's Reveal opens (SPOILERS-32): it reads a flag no game state
 * carries, so it is unknown, a "?" below level 3, whatever a run reads or an evidence group lifts.
 * `why` names the part, so two gates are two conditions to `spoilerProblems`.
 */
export function revealOnly(why: string): Condition {
    return { flag: `${REVEAL_ONLY_PREFIX}${why}` };
}

/**
 * A flag no run has proved, paired with a condition that has been (SPOILERS-33): both must hold,
 * so a misread flag can only hold a part back, never open it. `atLeast` is the proved half
 * (Super Mario 64's stars, Banjo-Kazooie's nine worlds); a proved flag is not itself proved to be
 * the one read, so it must not read an unproven flag.
 */
export function openAfter(unprovenFlag: string, { atLeast }: { atLeast: Condition }): Condition {
    return { all: [{ flag: unprovenFlag }, atLeast] };
}

/* the parts of an `all` or an `any`; null for any other condition */
function partsOf(c: Condition): readonly Condition[] | null {
    if ('all' in c) return c.all;
    if ('any' in c) return c.any;
    return null;
}

/* Whether `c` can only hold when a proven condition does, at any depth. A leaf that is not an
 * unproven flag is proven; an `all` needs one such part, an `any` needs every part to, and a `not`
 * swaps which of the two a part is (so `negated` is odd under a `not`). */
function needsProven(c: Condition, flags: ReadonlySet<string>, negated: boolean): boolean {
    if ('flag' in c) return !flags.has(c.flag);
    if ('not' in c) return needsProven(c.not, flags, !negated);
    const parts = partsOf(c);
    if (parts === null) return true;
    return 'all' in c !== negated
        ? parts.some(p => needsProven(p, flags, negated))
        : parts.every(p => needsProven(p, flags, negated));
}

/* The unproven flags a condition reads where nothing proven also has to hold. `negated` is odd
 * under a `not`: there an `any` is the one that needs both parts and an `all` opens on either. */
function unpairedFlags(
    c: Condition,
    flags: ReadonlySet<string>,
    paired: boolean,
    negated: boolean,
): string[] {
    if ('flag' in c) return flags.has(c.flag) && !paired ? [c.flag] : [];
    if ('not' in c) return unpairedFlags(c.not, flags, paired, !negated);
    const parts = partsOf(c);
    if (parts === null) return [];
    const needsAll = 'all' in c !== negated;
    const covered = paired || (needsAll && parts.some(p => needsProven(p, flags, negated)));
    return parts.flatMap(p => unpairedFlags(p, flags, covered, negated));
}

/**
 * Ref entries whose `revealWhen` reads one of `unproven` where no proven condition has to hold
 * beside it (SPOILERS-34): an unproven flag alone, or in an `any`, or under a `not`, can open a
 * part on a misread. A plugin's pack test asserts the list is empty. A `revealOnly` gate reads no
 * flag a state carries, so it is not listed.
 */
export function unpairedUnprovenGates(cat: Catalogue, unproven: readonly string[]): string[] {
    const flags = new Set(unproven);
    return [...cat.reference.flatMap(sec => sec.entries), ...(cat.itemGuide ?? [])].flatMap(e =>
        e.revealWhen === undefined
            ? []
            : [...new Set(unpairedFlags(e.revealWhen, flags, false, false))].map(
                  f =>
                      `reference ${e.id}: revealWhen reads the unproven flag "${f}" with no proven condition beside it`,
              ),
    );
}
