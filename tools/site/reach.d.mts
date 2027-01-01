import type { SupportBuild, SupportData, SupportGame } from './support.mjs';
export const UPDATES_PLUGINS_SINCE: string | null;
/** What of `builds` of a game the Mabel on offer can't bring (SITE-53). */
export function needsNext(
    support: SupportData,
    of: {
        plugin: SupportData['plugins'][number];
        game: SupportGame;
        builds: readonly SupportBuild[];
    },
    updatesSince?: string | null,
): 'all' | 'some' | '';
