import { describe, expect, it } from 'vitest';
import { MAX_ZOOM } from '../hooks/mapZoomGestures.js';
import { parseVectorFloorplan } from './floorplan.js';
import {
    CLOSE_ZOOM,
    FOLLOW_ZOOM,
    MAX_DRAWN_PX,
    ROOM_READS_AT_PX,
    ROOM_STEP_PX,
    STEPS_APART,
    closestZoom,
    nextPreset,
    openingZoom,
    ordinaryRoom,
    stepAt,
    zoomPresets,
    type PageRoom,
} from './zoomPresets.js';

/** The page's room, with a drawing of this size in units fitted to it. */
function page([w, h]: [number, number], [width, height]: [number, number]): PageRoom {
    const pxPerUnit = Math.min(width / w, height / h);
    return {
        shortPx: Math.min(width, height),
        pxPerUnit,
        drawnPx: pxPerUnit * Math.max(w, h),
    };
}
const IPAD: [number, number] = [1156, 700];
const PHONE: [number, number] = [366, 730];
/* 50 rooms of 16 units across, and three rooms of 80 */
const WIDE: [number, number] = [800, 200];
const SMALL: [number, number] = [240, 140];
const PAGES = [
    ['iPad', IPAD],
    ['phone', PHONE],
] as const;

describe('MAP-633: where a floor opens', () => {
    it.each(PAGES)(
        '%s: a wide floor of small rooms opens with a room large enough to read',
        (_, on) => {
            const at = page(WIDE, on);
            expect(16 * at.pxPerUnit).toBeLessThan(ROOM_READS_AT_PX);
            const roomPx = 16 * at.pxPerUnit * (openingZoom(16, at) ?? 0);
            expect(roomPx).toBeGreaterThan(ROOM_READS_AT_PX);
            expect(roomPx).toBeLessThanOrEqual(ROOM_STEP_PX + 0.01);
        },
    );

    it.each(PAGES)('%s: one whose rooms read with all of it shown opens whole', (_, on) => {
        expect(openingZoom(80, page(SMALL, on))).toBeNull();
    });

    it('one that would only lose its edges opens whole, and one that names no rooms', () => {
        const tight = page([100, 100], [200, 200]);
        expect(18 * tight.pxPerUnit).toBeLessThan(ROOM_READS_AT_PX);
        expect(openingZoom(18, tight)).toBeNull();
        expect(openingZoom(null, page(WIDE, PHONE))).toBeNull();
    });
});

describe('MAP-43: the zoom button’s steps', () => {
    it.each(PAGES)('%s: a wide floor has four, and opens at one of them', (_, on) => {
        const at = page(WIDE, on);
        const steps = zoomPresets(16, at);
        expect(steps).toHaveLength(4);
        expect(steps[0]).toBe(1);
        expect(steps).toContain(openingZoom(16, at));
    });

    it('a floor opens at one of its steps, and no two look alike, whatever its rooms', () => {
        for (const [, on] of PAGES)
            for (let room = 1; room < 200; room += 0.5) {
                const at = page(WIDE, on);
                const steps = zoomPresets(room, at);
                steps
                    .slice(1)
                    .forEach((z, i) =>
                        expect(z / (steps[i] ?? NaN)).toBeGreaterThanOrEqual(STEPS_APART),
                    );
                expect(steps).toContain(openingZoom(room, at) ?? 1);
            }
    });

    it('a step shows a room the same size on a small floor and a wide one', () => {
        const roomPx = (size: [number, number], room: number) => {
            const at = page(size, PHONE);
            return zoomPresets(room, at)
                .slice(-1)
                .map(z => Math.round(z * room * at.pxPerUnit));
        };
        expect(roomPx(WIDE, 16)).toEqual(roomPx(SMALL, 40));
    });

    it('no step called Room, nor the opening, draws a room too small to read, however short the page', () => {
        for (const height of [60, 120, 182, 366])
            for (let room = 0.5; room < 100; room += 0.5) {
                const at = page(WIDE, [820, height]);
                const opens = openingZoom(room, at);
                const px = (zoom: number) => zoom * room * at.pxPerUnit;
                /* the nearest step may stop short only where the drawing goes no closer (MAP-634) */
                const nearest = zoomPresets(room, at).at(-1) ?? 1;
                expect(px(opens ?? Infinity)).toBeGreaterThanOrEqual(ROOM_READS_AT_PX - 0.01);
                expect(
                    px(nearest) >= ROOM_READS_AT_PX - 0.01 ||
                        nearest * at.drawnPx > MAX_DRAWN_PX - 1 ||
                        nearest === 1,
                ).toBe(true);
            }
    });

    it('a floor of one room that fills the page has one step', () => {
        expect(zoomPresets(200, page(WIDE, IPAD))).toEqual([1]);
    });

    it('a drawing that names no rooms has the whole, Follow’s zoom and one closer', () => {
        expect(zoomPresets(null, page(WIDE, IPAD))).toEqual([1, FOLLOW_ZOOM, CLOSE_ZOOM]);
    });

    it('a tap goes to the next step closer, and from the closest or past it to the widest', () => {
        const steps = [1, 2, 4, 8];
        expect([1, 2, 4, 8, 9].map(z => nextPreset(steps, z))).toEqual([2, 4, 8, 1, 1]);
        /* from a pinch between two, the closer one; one so near that a tap would show nothing is passed */
        expect([1.5, 3, 3.9].map(z => nextPreset(steps, z))).toEqual([2, 4, 8]);
        expect([1, 1.5, 2, 3, 3.9, 8, 9].map(z => stepAt(steps, z))).toEqual([0, 0, 1, 1, 2, 3, 3]);
    });
});

describe('MAP-634: how close a floor goes by hand', () => {
    it('six times, or its closest step, never drawn past the largest size for it', () => {
        expect(closestZoom(zoomPresets(null, page(WIDE, PHONE)))).toBe(MAX_ZOOM);
        expect(closestZoom(zoomPresets(80, page(SMALL, IPAD)))).toBe(MAX_ZOOM);
        const phone = page(WIDE, PHONE);
        expect(closestZoom(zoomPresets(16, phone))).toBeGreaterThan(MAX_ZOOM);
        for (const room of [16, 4, 1])
            expect(closestZoom(zoomPresets(room, phone)) * phone.drawnPx).toBeLessThanOrEqual(
                MAX_DRAWN_PX + 1,
            );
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
