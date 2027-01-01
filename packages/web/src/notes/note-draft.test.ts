import { describe, expect, it } from 'vitest';
import type { CustomMapPin, MapLayer } from '@mabelguide/sdk';
import { newNoteDraft, noteDraftToPin, notePinCardText, playerNotePoint } from './note-draft.js';

/* identity affine: viewBox u/v are world x/z */
const layer = { id: 'ground', affine: [1, 0, 0, 0, 1, 0] } as unknown as MapLayer;
const view = { layer, vbW: 200, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };

describe('newNoteDraft', () => {
    it('places a note at the tapped point, kept inside the map edge, at the player height', () => {
        const draft = newNoteDraft({
            view,
            tilted: false,
            u: 2,
            v: 50.04,
            playerY: 7,
            now: 36,
            random: () => 0.5,
        });
        expect(draft).toMatchObject({
            layerId: 'ground',
            u: 8,
            v: 50,
            world: [8, 7, 50],
            createdAt: 36,
            isEdit: false,
        });
        expect(draft.id).toBe('note_10_i');
    });

    it('uses an exact world position when given', () => {
        const draft = newNoteDraft({
            view,
            tilted: false,
            u: 50,
            v: 50,
            playerY: undefined,
            exactWorld: [30, 1, 40],
            now: 0,
            random: () => 0.1,
        });
        expect([draft.u, draft.v, draft.world]).toEqual([30, 40, [30, 1, 40]]);
    });
});

describe('playerNotePoint', () => {
    it('is on the player (rounded to 0.1) when they are on the map, else null', () => {
        expect(playerNotePoint(view, { x: 20.04, y: 3.06, z: 30, headingDeg: 0 })).toEqual({
            u: 20.04,
            v: 30,
            world: [20, 3.1, 30],
        });
        expect(playerNotePoint(view, { x: 2, y: 0, z: 30, headingDeg: 0 })).toBeNull();
        expect(playerNotePoint(view, null)).toBeNull();
    });
});

describe('MAP-626: a note on the player, with another floor shown', () => {
    const shifted = { ...layer, id: 'wing', roomShift: { '8': [100, 0] } } as unknown as MapLayer;
    const shiftedView = { ...view, layer: shifted };
    const at = { x: 20, y: 0, z: 30, headingDeg: 0, roomId: 8 };

    it('is on the player where the shown floor is the one they are on', () => {
        expect(playerNotePoint(shiftedView, at, shifted)).toMatchObject({ world: [120, 0, 30] });
    });

    it('is not offered when either floor shifts its rooms and the shown one is not theirs', () => {
        expect(playerNotePoint(view, at, shifted)).toBeNull();
        expect(playerNotePoint(shiftedView, at, layer)).toBeNull();
    });

    it('is as before for floors that shift nothing', () => {
        const other = { ...layer, id: 'upper' };
        expect(playerNotePoint(view, at, other)).toMatchObject({ world: [20, 0, 30] });
    });
});

describe('noteDraftToPin', () => {
    const draft = newNoteDraft({
        view,
        tilted: false,
        u: 50,
        v: 50,
        playerY: 0,
        now: 1,
        random: () => 0.2,
    });
    it('needs a title, and trims what was typed', () => {
        expect(noteDraftToPin({ ...draft, label: '  ' }, 'loc')).toBeNull();
        expect(noteDraftToPin({ ...draft, label: ' Key ', note: ' ' }, 'loc')).toEqual({
            id: draft.id,
            locationId: 'loc',
            layerId: 'ground',
            u: 50,
            v: 50,
            world: [50, 0, 50],
            label: 'Key',
            createdAt: 1,
        });
        expect(noteDraftToPin({ ...draft, label: 'Key', note: ' behind wall ' }, 'loc')?.note).toBe(
            'behind wall',
        );
    });
});

describe('notePinCardText', () => {
    it("shows the note, with a reminder of how to undo once it's marked done", () => {
        const pin = { label: 'Key', note: 'behind wall' } as CustomMapPin;
        expect(notePinCardText(pin, false)).toBe('behind wall');
        expect(notePinCardText(pin, true)).toMatch(/^behind wall\n\nMarked as done/);
        expect(notePinCardText({ label: 'Key' } as CustomMapPin, false)).toMatch(
            /^Personal field note/,
        );
    });
});
