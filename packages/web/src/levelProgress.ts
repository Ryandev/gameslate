import type { Catalogue, GameState } from '@gameslate/sdk';

/* How far the next level is (MAP-116, MAP-123), from the counters the pack names. */

const NUMBER = new Intl.NumberFormat('en-US');

/** an amount with its thousands separator ("8,450") */
export const formatAmount = (n: number): string => NUMBER.format(n);

export interface LevelProgressView {
    /** what is left to the next level, as the game holds it */
    toNext: number;
    /** "320 to level 14"; at the cap "Top level" */
    text: string;
    /** how full the bar is, 0 to 1; null: no bar (no step read, or at the cap) */
    fill: number | null;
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
    if (toNext === 0) {
        return {
            toNext,
            text: level === undefined ? 'Top level' : `Level ${level}, top level`,
            fill: null,
        };
    }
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
