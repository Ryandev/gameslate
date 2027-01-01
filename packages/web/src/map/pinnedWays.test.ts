import { describe, expect, it } from 'vitest';
import type { MapLandmark } from '@mabelguide/sdk';
import { pin } from '../testing/fixtures.js';
import { pinnedWays } from './pinnedWays.js';

/* MAP-643: which pins mark a way to another floor already */

const exit = (id: string, over: Record<string, unknown> = {}): MapLandmark =>
    pin(id, {
        kind: 'exit',
        label: id,
        world: [1, 0, 1],
        opensFloor: 'f2',
        cell: 'a1',
        ...over,
    } as never);
const shown = () => 'shown';

describe('MAP-643: pinnedWays', () => {
    it('lists a drawn exit that names a floor of this place, with its cell', () => {
        expect(pinnedWays({ landmarks: [exit('a')], viewOf: shown }, 'meadow')).toEqual([
            { floor: 'f2', cell: 'a1' },
        ]);
    });

    it('leaves out a pin the level does not draw by name, another place, another kind, or no floor', () => {
        const landmarks = [
            exit('held'),
            exit('elsewhere', { opensPlace: 'cave' }),
            exit('chest', { kind: 'chest' }),
            exit('plain', { opensFloor: undefined }),
        ];
        const viewOf = (lm: MapLandmark) => (lm.id === 'held' ? 'unseen' : 'shown');
        expect(pinnedWays({ landmarks, viewOf }, 'meadow')).toEqual([]);
    });

    it('keeps a pin whose opensPlace is this place', () => {
        const landmarks = [exit('same', { opensPlace: 'meadow' })];
        expect(pinnedWays({ landmarks, viewOf: shown }, 'meadow')).toHaveLength(1);
    });
});
