import { describe, expect, it } from 'vitest';
import type { MapLandmark } from '@mabelguide/sdk';
import { act } from 'react';
import { useLitExit } from './useLitExit.js';
import { floorLeftNow } from './useExitFloor.js';
import { pin } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

/* MAP-640 (#1409): the way back lights for the tap just made, and only in the place it was made in */

const exit = (id: string, over: Partial<MapLandmark>) =>
    pin(id, { kind: 'exit', label: id, world: [1, 0, 1], ...over } as never);

const drawn = [exit('to_meadow', { opensPlace: 'meadow' }), exit('to_f1', { opensFloor: 'f1' })];

function lit(
    from: { placeId: string } | undefined,
    floorLeft?: { floorId: string; placeId: string },
) {
    const out: { current: readonly string[] } = { current: [] };
    function Probe() {
        out.current = useLitExit(from, drawn, floorLeft);
        return null;
    }
    act(() => {
        render(<Probe />);
    });
    return out.current;
}

describe('MAP-640: the way back lights for the tap just made', () => {
    it('lights the way back to the place the player tapped in from', () => {
        expect(lit({ placeId: 'meadow' })).toEqual(['to_meadow']);
    });

    it('lights only the way back to the floor just left once a stair was tapped after that', () => {
        expect(lit({ placeId: 'meadow' }, { floorId: 'f1', placeId: 'cave' })).toEqual(['to_f1']);
    });

    it('floor ids repeat between places: a floor left in another place lights nothing here', () => {
        const tapped = { left: { floorId: 'f1', placeId: 'meadow' }, onFloor: 'f1' };
        expect(floorLeftNow(tapped, 'f1', 'meadow')).toEqual(tapped.left);
        expect(floorLeftNow(tapped, 'f1', 'cave')).toBeUndefined();
        expect(floorLeftNow(tapped, 'f2', 'meadow')).toBeUndefined();
        expect(floorLeftNow(undefined, 'f1', 'meadow')).toBeUndefined();
    });
});
