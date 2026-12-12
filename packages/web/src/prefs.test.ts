import { describe, expect, it } from 'vitest';
import {
    activePanelFromSaved,
    chatOptionsFromSaved,
    inventoryOptionsFromSaved,
    mapOptionsFromSaved,
    missionsOptionsFromSaved,
} from './prefs.js';

describe('saved preferences', () => {
    it('MISSIONS-15, MISSIONS-16, MISSIONS-21, ITEMS-12: the hiding options start off, and a saved choice is kept', () => {
        expect(missionsOptionsFromSaved({})).toMatchObject({
            hideFinishedChapters: false,
            hideNotReached: false,
        });
        expect(inventoryOptionsFromSaved({}).hideNotFound).toBe(false);
        expect(missionsOptionsFromSaved({ hideNotReached: true }).hideNotReached).toBe(true);
        expect(inventoryOptionsFromSaved({ hideNotFound: true }).hideNotFound).toBe(true);
    });

    it('ITEMS-22: "Hide items found" starts off and is saved apart from "Hide items not found yet"', () => {
        expect(inventoryOptionsFromSaved({}).hideFound).toBe(false);
        expect(inventoryOptionsFromSaved({ hideFound: true })).toMatchObject({
            hideFound: true,
            hideNotFound: false,
        });
        expect(inventoryOptionsFromSaved({ hideNotFound: true }).hideFound).toBe(false);
    });

    it('MISSIONS-21: the walkthrough\'s old "Hide chapters still ahead" doesn\'t turn on hiding for every game', () => {
        expect(missionsOptionsFromSaved({ hideAhead: true }).hideNotReached).toBe(false);
    });

    it('falls back to the Map for an unknown saved panel', () => {
        expect(activePanelFromSaved('chat')).toBe('chat');
        expect(activePanelFromSaved('quests')).toBe('map');
        expect(activePanelFromSaved(null)).toBe('map');
    });

    it('keeps saved chat options and fills the rest', () => {
        expect(chatOptionsFromSaved({ hintTier: 3 })).toEqual({
            hintTier: 3,
            drawMapTrails: true,
            fastMode: false,
        });
    });

    it('a saved field of the wrong type gets its default, the rest are kept', () => {
        expect(chatOptionsFromSaved({ hintTier: 7, drawMapTrails: 'no', fastMode: true })).toEqual({
            hintTier: 2,
            drawMapTrails: true,
            fastMode: true,
        });
        expect(mapOptionsFromSaved({ showSecrets: 'yes', hideCompleted: true })).toMatchObject({
            showSecrets: true,
            hideCompleted: true,
        });
    });

    it.each([null, 'map', 42, ['map']])(
        'a saved value that is not an object (%j) is a new device',
        raw => {
            expect(chatOptionsFromSaved(raw)).toEqual(chatOptionsFromSaved({}));
        },
    );
});
