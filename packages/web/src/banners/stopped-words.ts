import type { ReadingStopped } from '@mabelguide/sdk';

/** When Mabel tries a stopped game again: by itself and soon, in so many minutes, or not until the
 * game is started again (REPORTS-58, 59). */
export type TryAgain = { kind: 'soon' } | { kind: 'minutes'; minutes: number } | { kind: 'over' };

/** A game whose reading stopped, as the page tells it now: the wait is counted down here. */
export interface StoppedReading extends Omit<ReadingStopped, 'retryInMs'> {
    next: TryAgain;
}

const inMinutes = (minutes: number): string =>
    `tries again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

/** The line under the tabs while a game's page is up (REPORTS-58, 59). */
export function stoppedLine({ game, next }: StoppedReading): string {
    switch (next.kind) {
        case 'soon':
            return `Mabel lost track of ${game}. Your game isn't affected, and Mabel is trying again.`;
        case 'minutes':
            return `Mabel lost track of ${game}. Your game isn't affected, and Mabel ${inMinutes(next.minutes)}.`;
        case 'over':
            return `Mabel can't read ${game} any more. ${startAgain(game)}`;
    }
}

const startAgain = (game: string): string =>
    `Your game isn't affected. To try again, save and restart ${game}.`;

/** What stands where the game's page would, and on Settings' first card, while nothing of the game
 * has been read (REPORTS-60). */
export function notReadYet({ game, next }: StoppedReading): { title: string; words: string } {
    switch (next.kind) {
        case 'soon':
            return {
                title: `${game} is running`,
                words: "Mabel can't read it yet, and is trying again. It'll appear here by itself.",
            };
        case 'minutes':
            return {
                title: `${game} is running`,
                words: `Mabel can't read it yet, and ${inMinutes(next.minutes)}. It'll appear here by itself.`,
            };
        case 'over':
            return { title: `Mabel can't read ${game}`, words: startAgain(game) };
    }
}
