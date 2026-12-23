import { guardNotNull, type CustomMapPin } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import {
    deleteCustomPin,
    MAX_COMPLETED_PINS_PER_GAME,
    resetGamePins,
    setPinDone,
    upsertCustomPin,
} from './pin-store.js';

const note = (id: string, extra: Partial<CustomMapPin> = {}): CustomMapPin => ({
    id,
    locationId: 'town',
    layerId: 'l0',
    u: 0.5,
    v: 0.5,
    world: [0, 0, 0],
    label: 'Note',
    createdAt: 0,
    ...extra,
});

describe('setPinDone', () => {
    it('marks and unmarks, trimming ids', () => {
        const marked = setPinDone({}, ' g ', ' town:chest ', true);
        expect(marked).toEqual({ g: ['town:chest'] });
        expect(setPinDone(marked ?? {}, 'g', 'town:chest', false)).toEqual({});
    });
    it.each([
        ['empty game', '', 'k'],
        ['empty key', 'g', '  '],
        ['game id too long', 'g'.repeat(81), 'k'],
        ['key too long', 'g', 'k'.repeat(161)],
    ])('rejects %s', (_name, gid, key) => {
        expect(setPinDone({}, gid, key, true)).toBeNull();
    });
    it('keeps the most recent marks per game', () => {
        const many = Array.from({ length: MAX_COMPLETED_PINS_PER_GAME }, (_, i) => `k${i}`);
        const next = setPinDone({ g: many }, 'g', 'newest', true);
        const marks = next?.g;
        guardNotNull(marks, 'the game has no marks');
        expect(marks).toHaveLength(MAX_COMPLETED_PINS_PER_GAME);
        expect(marks.at(-1)).toBe('newest');
        expect(marks[0]).toBe('k1');
    });
    it('does not touch other games', () => {
        expect(setPinDone({ other: ['x'] }, 'g', 'k', true)).toEqual({ other: ['x'], g: ['k'] });
    });
});

describe('resetGamePins', () => {
    it('clears one game', () => {
        expect(resetGamePins({ g: ['a'], h: ['b'] }, 'g')).toEqual({ h: ['b'] });
    });
    it('a game with nothing marked is no change', () => {
        expect(resetGamePins({ h: ['b'] }, 'g')).toBeNull();
    });
});

describe('upsertCustomPin', () => {
    it('adds, then replaces by id, trimming label and dropping a blank note', () => {
        const added = upsertCustomPin({}, 'g', note('n1', { label: ' Hookshot ', note: '  ' }));
        expect(added?.g).toEqual([{ ...note('n1'), label: 'Hookshot', note: undefined }]);
        const replaced = upsertCustomPin(added ?? {}, 'g', note('n1', { label: 'Bow' }));
        const pins = replaced?.g;
        guardNotNull(pins, 'the game has no pins');
        expect(pins.map(p => p.label)).toEqual(['Bow']);
    });
    it('rejects a blank label', () => {
        expect(upsertCustomPin({}, 'g', note('n1', { label: ' ' }))).toBeNull();
    });
});

describe('deleteCustomPin', () => {
    it('removes the note and its done mark', () => {
        const result = deleteCustomPin(
            { custom: { g: [note('n1'), note('n2')] }, completed: { g: ['town:n1', 'town:x'] } },
            'g',
            'n1',
        );
        expect(result).toEqual({ custom: { g: [note('n2')] }, completed: { g: ['town:x'] } });
    });
    it('the last note removes the game; an unmarked note leaves done marks alone', () => {
        const result = deleteCustomPin(
            { custom: { g: [note('n1')] }, completed: { g: ['town:x'] } },
            'g',
            'n1',
        );
        expect(result).toEqual({ custom: {}, completed: null });
    });
    it('a game with no notes is no change', () => {
        expect(deleteCustomPin({ custom: {}, completed: {} }, 'g', 'n1')).toBeNull();
    });
});
