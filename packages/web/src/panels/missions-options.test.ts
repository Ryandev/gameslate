import { describe, expect, it } from 'vitest';
import { missionsOptionRows } from './missions-options.js';

describe('missionsOptionRows', () => {
    it('MISSIONS-15, MISSIONS-16: a walkthrough offers hiding finished chapters and those still ahead', () => {
        expect(missionsOptionRows(true).map(([, label]) => label)).toEqual([
            'Hide finished chapters',
            'Hide chapters still ahead',
            'Hide completed side quests',
            'Show personal field notes',
        ]);
    });

    it('MISSIONS-15: without a walkthrough the same option hides completed main quests', () => {
        expect(missionsOptionRows(false).map(([key, label]) => `${key}: ${label}`)).toEqual([
            'hideFinishedChapters: Hide completed main quests',
            'hideCompletedSideQuests: Hide completed side quests',
            'showPersonalNotes: Show personal field notes',
        ]);
    });
});
