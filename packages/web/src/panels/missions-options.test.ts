import { describe, expect, it } from 'vitest';
import { missionsOptionRows } from './missions-options.js';

const rows = (hasWalkthrough: boolean) =>
    missionsOptionRows(hasWalkthrough).map(([key, label]) => `${key}: ${label}`);

describe('missionsOptionRows', () => {
    it('MISSIONS-15, MISSIONS-16: a walkthrough offers hiding finished chapters and what is not reached', () => {
        expect(rows(true)).toEqual([
            'hideFinishedChapters: Hide finished chapters',
            'hideNotReached: Hide quests not reached yet',
            'hideCompletedSideQuests: Hide completed side quests',
            'showPersonalNotes: Show personal field notes',
        ]);
    });

    it('MISSIONS-15, MISSIONS-21: without a walkthrough, completed main quests and those not reached', () => {
        expect(rows(false)).toEqual([
            'hideFinishedChapters: Hide completed main quests',
            'hideNotReached: Hide quests not reached yet',
            'hideCompletedSideQuests: Hide completed side quests',
            'showPersonalNotes: Show personal field notes',
        ]);
    });

    it('MISSIONS-21: one option, one label, on every game', () => {
        const label = (w: boolean) =>
            missionsOptionRows(w).find(([key]) => key === 'hideNotReached');
        expect(label(true)).toEqual(label(false));
    });
});
