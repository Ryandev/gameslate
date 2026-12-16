import { describe, expect, it } from 'vitest';
import { missionsOptionRows } from './missions-options.js';

const rows = (hasWalkthrough: boolean) =>
    missionsOptionRows(hasWalkthrough).map(([key, label]) => `${key}: ${label}`);

describe('missionsOptionRows', () => {
    it('MISSIONS-15, SPOILERS-01: a walkthrough offers hiding finished chapters; what is not reached is the spoiler level', () => {
        expect(rows(true)).toEqual([
            'hideFinishedChapters: Hide finished chapters',
            'hideCompletedSideQuests: Hide completed side quests',
            'showPersonalNotes: Show personal field notes',
        ]);
    });

    it('MISSIONS-15, SPOILERS-01: without a walkthrough, completed main quests', () => {
        expect(rows(false)).toEqual([
            'hideFinishedChapters: Hide completed main quests',
            'hideCompletedSideQuests: Hide completed side quests',
            'showPersonalNotes: Show personal field notes',
        ]);
    });
});
