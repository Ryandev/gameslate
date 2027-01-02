import type { SupportBuild, SupportData, SupportGame } from './support.mjs';
export const UPDATES_PLUGINS_SINCE: string | null;
/** The plugins the app keeps at this Mabel's pin on Windows (PLUGINS-102, SITE-68). */
export const HELD_WITH_MABEL: ReadonlySet<string>;
export const ON_LABEL: RegExp;
/** Where a build runs, by its label. */
export function systemOf(build: Pick<SupportBuild, 'label'>): string;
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
