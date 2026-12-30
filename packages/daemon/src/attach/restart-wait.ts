import type { GamePlugin } from '@mabelguide/sources';

/** Whether a game found may not be opened yet: its plugin was switched off, with no session left
 * to wait on, and may not restart now (REPORTS-54). */
export const waitsToRestart = (plugin: Pick<GamePlugin, 'switchedOff'>): boolean =>
    (plugin.switchedOff?.()?.retryInMs ?? 0) > 0;
