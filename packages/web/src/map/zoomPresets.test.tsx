import { describe, expect, it } from 'vitest';
import { parseVectorFloorplan } from './floorplan.js';
import { ROOM_READS_AT_PX, levelAt, nextLevel, openingZoom, ordinaryRoom } from './zoomPresets.js';

const LEVELS = [1, 2, 3, 5, 8];

describe('MAP-43: the zoom button’s levels', () => {
    it('a tap goes to the next level closer, and from the last or past it to the whole', () => {
        expect(LEVELS.map(zoom => nextLevel(zoom))).toEqual([2, 3, 5, 8, 1]);
        expect(nextLevel(7.5)).toBe(1);
        /* from a pinch between two, the closer one; one so near that a tap would show nothing is passed */
        expect([1.5, 2.5, 2.9].map(zoom => nextLevel(zoom))).toEqual([2, 3, 5]);
        expect([1, 1.5, 2, 2.9, 4, 8].map(levelAt)).toEqual([0, 0, 1, 2, 2, 4]);
    });
});

describe('MAP-633: where a floor opens', () => {
    it.each([
        ['reads whole', ROOM_READS_AT_PX, 1],
        ['reads at twice', 22, 2],
        ['reads at twice to the pixel', ROOM_READS_AT_PX / 2, 2],
        ['is a little smaller than that', ROOM_READS_AT_PX / 2 - 0.1, 3],
        ['reads only close up', 7, 8],
        ['reads at no level: the last', 1, 8],
    ])('a floor whose ordinary room %s (%s px) opens at %s', (_, roomPx, zoom) => {
        expect(openingZoom(roomPx)).toBe(zoom);
    });

    it('one that names no rooms opens whole', () => {
        expect(openingZoom(null)).toBe(1);
    });
});

describe('MAP-633: the floor’s ordinary room', () => {
    const plan = (cells: Record<string, [number, number]>) =>
        parseVectorFloorplan(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 200"><g fill="#5b6466">${Object.entries(
                cells,
            )
                .map(([id, [w, h]]) => `<path data-cell="${id}" d="M0 0H${w}V${h}H0Z"/>`)
                .join('')}</g></svg>`,
        );
    const seen = (...ids: string[]) => ({
        exploredWhen: Object.fromEntries(ids.map(id => [id, { flag: 'seen' }])),
    });

    it('is the middle one of their shorter sides, so one hall does not decide', () => {
        const rooms = plan({ save: [16, 16], shaft: [16, 80], hall: [300, 100] });
        expect(ordinaryRoom(rooms, seen('save', 'shaft', 'hall'))).toBe(16);
    });

    it('counts only cells the game explores: a wall or a mark is no room', () => {
        const drawn = plan({ room: [40, 60], wall: [2, 2], mark: [4, 4] });
        expect(ordinaryRoom(drawn, seen('room', 'not-drawn'))).toBe(40);
        expect(ordinaryRoom(drawn, {})).toBeNull();
        expect(ordinaryRoom(drawn, seen('not-drawn'))).toBeNull();
        expect(ordinaryRoom(null, seen('room'))).toBeNull();
    });
});
