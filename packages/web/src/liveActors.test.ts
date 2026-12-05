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
const allRooms = new Set([1, 2, 3]);

describe('actorsOnFloor', () => {
    const ground = { rooms: [1, 2], yRange: [0, 100] as [number, number] };
    it("drops actors in another floor's room; keeps unknown rooms and rooms no floor lists", () => {
        const got = actorsOnFloor(
            [actor('a', 1), actor('b', 3), actor('c', undefined), actor('d', 9)],
            ground,
            2,
            allRooms,
        );
        expect(got.map(a => a.id)).toEqual(['a', 'c', 'd']);
    });
    it('on a multi-floor map, height outside the floor (beyond a 20% margin) hides an actor', () => {
        const got = actorsOnFloor(
            [actor('in', 1, 110), actor('above', 1, 130), actor('below', 1, -25)],
            ground,
            2,
            allRooms,
        );
        expect(got.map(a => a.id)).toEqual(['in']);
    });
    it('on a one-floor map height is ignored (a boss hovering over its arena still shows)', () => {
        expect(actorsOnFloor([actor('boss', 1, 500)], ground, 1, allRooms)).toHaveLength(1);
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
