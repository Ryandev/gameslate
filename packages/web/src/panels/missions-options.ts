import type { MissionsOptions } from '../appConfig.js';

type MissionsOptionKey = keyof MissionsOptions;

/**
 * Missions' option rows. A game with a walkthrough has chapters, and chapters still ahead to keep
 * quiet about (MISSIONS-15, MISSIONS-16); one without hides its completed main quests instead.
 */
export function missionsOptionRows(
    hasWalkthrough: boolean,
): Array<readonly [MissionsOptionKey, string]> {
    return [
        hasWalkthrough
            ? ['hideFinishedChapters', 'Hide finished chapters']
            : ['hideFinishedChapters', 'Hide completed main quests'],
        ...(hasWalkthrough ? ([['hideAhead', 'Hide chapters still ahead']] as const) : []),
        ['hideCompletedSideQuests', 'Hide completed side quests'],
        ['showPersonalNotes', 'Show personal field notes'],
    ];
}
