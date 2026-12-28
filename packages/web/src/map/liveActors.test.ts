import { describe, expect, it } from 'vitest';
import { actorsOnFloor, roomsCoveredLive } from './liveActors.js';

const actor = (id: string, roomId: number | undefined, y = 0) => ({
    id,
    label: id,
    x: 0,
    y,
    z: 0,
    roomId,
});

describe('actorsOnFloor', () => {
    const floor = (id: string, rooms: number[], yRange?: [number, number]) => ({
        id,
        rooms,
        ...(yRange ? { yRange } : {}),
    });
    type Floors = Parameters<typeof actorsOnFloor>[2];
    /** The floors that draw the actor. */
    const drawnOn = (a: ReturnType<typeof actor>, floors: Floors) =>
        floors.filter(f => actorsOnFloor([a], f, floors).length > 0).map(f => f.id);

    const ground = floor('ground', [1, 2], [0, 100]);
    const upper = floor('upper', [2, 3], [200, 300]);
    const both = [ground, upper];

    it("MAP-577: a boss on the ceiling of a room one floor lists is on that floor (Wart's numbers)", () => {
        /* margin 144 = 20% of 720, so the basement's height ends at -171 and Wart hangs at 20 */
        const floors = [floor('1F', [0, 1], [-300, 400]), floor('B2-1F', [8], [-1035, -315])];
        expect(drawnOn(actor('wart', 8, 20), floors)).toEqual(['B2-1F']);
    });

    it.each<[string, number, string[]]>([
        ['in the lower range', 50, ['ground']],
        ['in the upper range', 250, ['upper']],
        ['within a margin', 110, ['ground']],
        ['between them, nearer the lower', 140, ['ground']],
        ['between them, nearer the upper', 170, ['upper']],
        ['over both', 900, ['upper']],
        ['under both', -900, ['ground']],
    ])('MAP-577: in a room two floors list, height picks: %s', (_name, y, on) => {
        expect(drawnOn(actor('a', 2, y), both)).toEqual(on);
        expect(drawnOn(actor('a', 2, y), [upper, ground])).toEqual(on);
    });

    it('MAP-577: the nearest floor is one that lists the room, not a nearer one that does not', () => {
        const floors = [...both, floor('attic', [4], [800, 900])];
        expect(drawnOn(actor('a', 2, 850), floors)).toEqual(['upper']);
    });

    it('MAP-577: a room no floor lists goes by height among them all, then the nearest', () => {
        expect(drawnOn(actor('a', 9, 50), both)).toEqual(['ground']);
        expect(drawnOn(actor('a', 9, 900), both)).toEqual(['upper']);
    });

    it('with no room, only height decides, beyond a 20% margin on no floor', () => {
        expect(drawnOn(actor('a', undefined, 110), both)).toEqual(['ground']);
        expect(drawnOn(actor('a', undefined, 130), both)).toEqual([]);
        expect(drawnOn(actor('a', undefined, -25), both)).toEqual([]);
    });

    it('a floor that gives no height holds any height', () => {
        expect(drawnOn(actor('a', 2, 900), [ground, floor('flat', [2])])).toEqual(['flat']);
    });

    it('on a one-floor map height is ignored (a boss hovering over its arena still shows)', () => {
        expect(drawnOn(actor('boss', 1, 500), [ground])).toEqual(['ground']);
        expect(drawnOn(actor('boss', undefined, 500), [ground])).toEqual(['ground']);
    });
});

describe('roomsCoveredLive', () => {
    it("the player's room plus every actor's room", () => {
        expect([...roomsCoveredLive([actor('a', 2), actor('b', undefined)], 1)].sort()).toEqual([
            1, 2,
        ]);
    });
    it('nothing when the game does not stream actors at all', () => {
        expect(roomsCoveredLive(undefined, 1).size).toBe(0);
    });
});
