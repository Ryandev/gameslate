import { describe, expect, it } from 'vitest';
import {
    activePanelFromSaved,
    chatOptionsFromSaved,
    mapOptionsFromSaved,
    panelsFromSaved,
} from './prefs.js';

describe('saved preferences', () => {
    it('shows every panel on a new device', () => {
        expect(panelsFromSaved({})).toEqual({
            map: true,
            inventory: true,
            missions: true,
            reference: true,
            chat: true,
        });
    });

    it('gives a legacy three-tab device Missions only when all three were on', () => {
        expect(panelsFromSaved({ map: true, inventory: true, chat: true }).missions).toBe(true);
        expect(panelsFromSaved({ map: true, inventory: false, chat: true }).missions).toBe(false);
        expect(
            panelsFromSaved({ map: true, inventory: true, chat: true, missions: false }).missions,
        ).toBe(false);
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
            expect(panelsFromSaved(raw)).toEqual(panelsFromSaved({}));
        },
    );
});
