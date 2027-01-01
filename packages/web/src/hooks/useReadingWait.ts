import type { ConsentState } from '../session/consent-messages.js';
import { useGivenUp } from './useGivenUp.js';

/** How long the page says "Waiting for <game>…" with no data (FIRSTRUN-22): after it the page
 * says what it did before, that no game streams and what to start. A game the PC allowed but that
 * never sends (a plugin that fails, a build it can't read) is not waited for for ever. */
export const READING_WAIT_MS = 30_000;

/**
 * The consent state the page draws from: `reading` is emptied when the wait is over, or while a
 * game the PC can't read is running or its reading has stopped (their own lines say why, and the
 * two would contradict), so the
 * banner and the next steps, which both read it, agree in the same render.
 */
export function useReadingWait(
    consent: ConsentState | null,
    cannotRead: boolean,
): ConsentState | null {
    const key = consent?.reading.map(r => r.game.id).join('\n') ?? '';
    const waiting = useGivenUp(key !== '', READING_WAIT_MS, key);
    if (consent === null || key === '' || (waiting && !cannotRead)) return consent;
    return { ...consent, reading: [] };
}

/** Whether the PC still names a game it reads that the page (`waited`) has stopped waiting for. */
export const gaveUpWaiting = (consent: ConsentState | null, waited: ConsentState | null): boolean =>
    (consent?.reading.length ?? 0) > (waited?.reading.length ?? 0);
