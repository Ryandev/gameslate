import type { CustomMapPin } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { deleteCustomPin, resetGamePins, setPinDone, upsertCustomPin } from './pinState.js';

const note = (id: string, label = id): CustomMapPin => ({
    id,
    label,
    locationId: 'temple',
    layerId: 'f1',
    u: 0,
    v: 0,
    world: [0, 0, 0],
    createdAt: 0,
});

describe('pin marks', () => {
    it('adds a note, then replaces it in place', () => {
        const once = upsertCustomPin({}, 'g', note('a'));
        const twice = upsertCustomPin(
            upsertCustomPin(once, 'g', note('b')),
            'g',
            note('a', 'renamed'),
        );
        expect(twice.g?.map(p => [p.id, p.label])).toEqual([
            ['a', 'renamed'],
            ['b', 'b'],
        ]);
    });

    it('drops a game once its last note or tick is removed', () => {
        expect(deleteCustomPin({ g: [note('a')], h: [note('x')] }, 'g', 'a')).toEqual({
            h: [note('x')],
        });
        const ticked = setPinDone({}, 'g', 'temple:chest', true);
        expect(ticked).toEqual({ g: ['temple:chest'] });
        expect(setPinDone(ticked, 'g', 'temple:chest', false)).toEqual({});
    });

    it('resets one game without touching others', () => {
        expect(resetGamePins({ g: ['a'], h: ['b'] }, 'g')).toEqual({ h: ['b'] });
    });
});
