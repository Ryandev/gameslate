import type { MissionsOptions } from '../settings/appConfig.js';

type MissionsOptionKey = keyof MissionsOptions;

/**
 * Missions' option rows. A game with a walkthrough hides finished chapters (MISSIONS-15); one
 * without, its completed main quests. What isn't reached yet is the spoiler level's (SPOILERS-10).
 */
export function missionsOptionRows(
    hasWalkthrough: boolean,
): Array<readonly [MissionsOptionKey, string]> {
    return [
        hasWalkthrough
            ? ['hideFinishedChapters', 'Hide finished chapters']
            : ['hideFinishedChapters', 'Hide completed main quests'],
        ['hideCompletedSideQuests', 'Hide completed side quests'],
        ['showPersonalNotes', 'Show personal field notes'],
    ];
}
