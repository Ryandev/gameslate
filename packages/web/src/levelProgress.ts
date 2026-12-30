import type { Catalogue, GameState } from '@mabelguide/sdk';

type LevelProgressNames = NonNullable<Catalogue['levelProgress']>;

/* How far the next level is (MAP-116, MAP-123), from the counters the pack names. */

const NUMBER = new Intl.NumberFormat('en-US');

/** an amount with its thousands separator ("8,450") */
export const formatAmount = (n: number): string => NUMBER.format(n);

export interface LevelProgressView {
    /** what is left to the next level, as the game holds it */
    toNext: number;
    /** "320 to level 14"; 0 left with the step still read "Ready for level 14"; at the cap "Top level" */
    text: string;
    /** how full the bar is, 0 to 1; null: no bar (no step read, or at the cap); 1 when the next level is ready */
    fill: number | null;
}

/** 0 left: the step still reported means the next level is due (not the cap) */
function atZero(
    names: LevelProgressNames,
    counters: Record<string, number>,
    level: number | undefined,
): LevelProgressView {
    if (names.step !== undefined && counters[names.step] !== undefined) {
        const text =
            level === undefined ? 'Ready for the next level' : `Ready for level ${level + 1}`;
        return { toNext: 0, text, fill: 1 };
    }
    return {
        toNext: 0,
        text: level === undefined ? 'Top level' : `Level ${level}, top level`,
        fill: null,
    };
}

/**
 * The level bar's text and fill for this state, or null when the pack names none or the game
 * doesn't report the amount left (untracked is no bar, not "0 to go").
 */
export function levelProgressFor(
    catalogue: Pick<Catalogue, 'levelProgress'> | undefined,
    state: GameState | null,
): LevelProgressView | null {
    const names = catalogue?.levelProgress;
    const counters = state?.counters;
    if (!names || !counters) return null;
    const toNext = counters[names.toNext];
    if (toNext === undefined) return null;
    const level = names.level === undefined ? undefined : counters[names.level];
    if (toNext === 0) return atZero(names, counters, level);
    const step = names.step === undefined ? undefined : counters[names.step];
    const target = level === undefined ? 'the next level' : `level ${level + 1}`;
    return {
        toNext,
        text: `${formatAmount(toNext)} to ${target}`,
        fill:
            step !== undefined && step > 0
                ? Math.min(1, Math.max(0, (step - toNext) / step))
                : null,
    };
}
