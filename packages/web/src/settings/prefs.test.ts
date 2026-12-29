import { describe, expect, it } from 'vitest';
import { withModePicked } from '../map/map-mode.js';
import {
    activePanelFromSaved,
    chatOptionsFromSaved,
    inventoryOptionsFromSaved,
    mapOptionsFromSaved,
    missionsOptionsFromSaved,
} from './prefs.js';

describe('saved preferences', () => {
    it('MISSIONS-15: hiding finished chapters starts off, and a saved choice is kept', () => {
        expect(missionsOptionsFromSaved({}).hideFinishedChapters).toBe(false);
        expect(missionsOptionsFromSaved({ hideFinishedChapters: true }).hideFinishedChapters).toBe(
            true,
        );
    });

    it('ITEMS-22: "Hide items found" starts off, and a saved choice is kept', () => {
        expect(inventoryOptionsFromSaved({}).hideFound).toBe(false);
        expect(inventoryOptionsFromSaved({ hideFound: true }).hideFound).toBe(true);
        /* SPOILERS-01: the old "not found" switch is no longer an inventory option */
        expect(inventoryOptionsFromSaved({ hideNotFound: true })).not.toHaveProperty(
            'hideNotFound',
        );
        expect(missionsOptionsFromSaved({ hideNotReached: true })).not.toHaveProperty(
            'hideNotReached',
        );
    });

    it.each([
        [{}, 'render'],
        [{ preferRenderedMaps: true }, 'render'],
        [{ preferRenderedMaps: false }, 'outline'],
        [{ mapMode: 'drawn' }, 'render'],
        [{ mapMode: 'hybrid' }, 'hybrid'],
        [{ mapMode: 'sepia' }, 'render'],
        /* an older app on this device toggled after the pick: its yes or no is the later word */
        [{ mapMode: 'hybrid', preferRenderedMaps: false }, 'outline'],
        [{ mapMode: 'outline', preferRenderedMaps: true }, 'render'],
    ])(
        'MAP-212: the Map opens on Render, and a saved pick %j carries over as %s',
        (saved, mode) => {
            const options = mapOptionsFromSaved(saved);
            expect(options.mapMode).toBe(mode);
            /* written beside the name, so an older app on this device still shows the pick */
            expect(options.preferRenderedMaps).toBe(mode !== 'outline');
        },
    );

    it('MAP-592: a pick on a map that opens in Outline is there after a reload, and none is none', () => {
        const picked = withModePicked(
            mapOptionsFromSaved({ mapMode: 'hybrid' }),
            'render',
            'outline',
        );
        const reloaded = mapOptionsFromSaved(JSON.parse(JSON.stringify(picked)));
        expect(reloaded).toMatchObject({ mapMode: 'hybrid', outlineFirstMode: 'render' });
        for (const saved of [{}, { mapMode: 'render' }, { outlineFirstMode: 'sepia' }])
            expect(mapOptionsFromSaved(saved)).not.toHaveProperty('outlineFirstMode');
    });

    it('MAP-316: "Ways to other floors" starts on, and a saved choice is kept', () => {
        expect(mapOptionsFromSaved({}).showFloorExits).toBe(true);
        expect(mapOptionsFromSaved({ showFloorExits: false }).showFloorExits).toBe(false);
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
