import type { MissionsOptions } from '../appConfig.js';

type MissionsOptionKey = keyof MissionsOptions;

/**
 * Missions' option rows. A game with a walkthrough hides finished chapters (MISSIONS-15); one
 * without, its completed main quests. Every game hides what isn't reached yet with one option
 * (MISSIONS-21): chapters still ahead on a walkthrough (MISSIONS-16), quests on any list.
 */
export function missionsOptionRows(
    hasWalkthrough: boolean,
): Array<readonly [MissionsOptionKey, string]> {
    return [
        hasWalkthrough
            ? ['hideFinishedChapters', 'Hide finished chapters']
            : ['hideFinishedChapters', 'Hide completed main quests'],
        ['hideNotReached', 'Hide quests not reached yet'],
        ['hideCompletedSideQuests', 'Hide completed side quests'],
        ['showPersonalNotes', 'Show personal field notes'],
    ];
}
