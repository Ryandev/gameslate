import { describe, expect, it } from 'vitest';
import { pairedEnd, type Way } from './floorPair.js';
import type { RoutePoint } from './navMap.js';

/* MAP-450: the way you came through, paired by the links alone. Every id and place is made up. */

const at = (x: number, z = 0): RoutePoint => [x, 0, z];
/** A tap on a way off floor "a" to floor "b", coming out at (10, 0). */
const tapped = { from: 'a', to: 'b', arrive: at(10) };
const back = (x: number, to = 'a'): Way => ({ to, points: [at(x)] });

describe('MAP-450: the far end of the way just taken', () => {
    it('is the way on the new floor that leads back to the floor it left', () => {
        expect(pairedEnd(tapped, [back(10)])).toEqual(at(10));
    });

    it('is the nearest of several ways back, by where the way came out', () => {
        expect(pairedEnd(tapped, [back(40), back(12), back(90)])).toEqual(at(12));
    });

    it('is a way at the same spot first, at distance nothing', () => {
        expect(pairedEnd(tapped, [back(11), back(10)])).toEqual(at(10));
    });

    it('leaves out a way that leads to another floor than the one left', () => {
        expect(pairedEnd(tapped, [back(10, 'c'), back(60)])).toEqual(at(60));
    });

    it('is none for a way with no way back', () => {
        expect(pairedEnd(tapped, [])).toBeNull();
        expect(pairedEnd(tapped, [back(10, 'c')])).toBeNull();
    });

    it('reads every place a merged way stands for, and answers the one nearest', () => {
        const merged: Way = { to: 'a', points: [at(70), at(14)] };
        expect(pairedEnd(tapped, [back(40), merged])).toEqual(at(14));
    });

    it('is none for a tap that stays on the floor', () => {
        expect(pairedEnd({ from: 'b', to: 'b', arrive: at(10) }, [back(10, 'b')])).toBeNull();
    });
});
