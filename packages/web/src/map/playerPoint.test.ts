import { guardNotNull, type MapLayer, type Position3D } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, pos } from '../testing/fixtures.js';
import { playerPointOn } from './playerPoint.js';

const [plain] = oneLayerMap([]).layers;
guardNotNull(plain, 'no floor');
const floor: MapLayer = { ...plain, affine: [1, 0, 0, 0, 1, 0] };
const on = (layer: MapLayer, at: Position3D | null = pos(30, 0, 40)) =>
    playerPointOn({ layer, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 } }, at);

describe('MAP-633: the player’s spot on the floor shown', () => {
    it('is where the floor draws them', () => {
        expect(on(floor)).toEqual({ u: 30, v: 40 });
    });

    it('is none past the floor’s edges, or with no position', () => {
        for (const at of [pos(-1, 0, 40), pos(101, 0, 40), pos(30, 0, -1), pos(30, 0, 101), null])
            expect(on(floor, at)).toBeNull();
    });

    it('on a turned floor is where it is drawn, past the flat canvas too; off the floor is none', () => {
        const wide = { layer: floor, vbW: 400, vbH: 100, angles: { yawDeg: 90, pitchDeg: 90 } };
        const at = playerPointOn(wide, pos(390, 0, 50));
        expect(at).not.toBeNull();
        expect(Math.abs((at?.v ?? 50) - 50)).toBeCloseTo(190);
        /* turned, this one would be drawn inside the flat canvas */
        expect(playerPointOn(wide, pos(200, 0, 150))).toBeNull();
    });

    it('on a floor painted from an angle is where the picture shows them; off it or behind the camera is none', () => {
        /* at the origin, looking along z: u = 50 x / z + 50, v = 50 - 50 y / z */
        const painted: MapLayer = {
            ...floor,
            camera: [50, 0, 50, 0, 0, -50, 50, 0, 0, 0, 1, 0],
        };
        expect(on(painted, pos(20, 0, 40))).toEqual({ u: 75, v: 50 });
        expect(on(painted, pos(60, 0, 40))).toBeNull();
        expect(on(painted, pos(20, 0, -40))).toBeNull();
    });

    it('is none on a shared floor, whose picture their position does not fit', () => {
        expect(on(Object.assign({ ...floor }, { shared: true }))).toBeNull();
    });
});
