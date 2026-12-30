import type { MapLayer } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { updateWayfind, wayfindReadout, type AnimationEnv } from './useMapAnimation.js';

const layer = (id: string, name: string) => ({ id, name }) as MapLayer;
const ground = layer('l0', 'Ground Floor');
const upper = layer('l1', 'Upper Floor');
const floors = { active: ground, all: [ground, upper] };
const here = { x: 0, y: 0, z: 0, headingDeg: 0 };

describe('wayfindReadout', () => {
    it.each([
        ['metres to go', { world: [200, 0, 0] as [number, number, number] }, '10m'],
        ['"Here" within 2.2 m', { world: [40, 0, 0] as [number, number, number] }, 'Here'],
        [
            'just past arrival rounds, never to 0m',
            { world: [45, 0, 0] as [number, number, number] },
            '2m',
        ],
        ['higher up', { world: [200, 100, 0] as [number, number, number] }, '10m · ↑ Higher'],
        ['lower down', { world: [200, -60, 0] as [number, number, number] }, '10m · ↓ Lower'],
        [
            'on another floor',
            { world: [200, 0, 0] as [number, number, number], layerId: 'l1' },
            '10m · Upper Floor',
        ],
        [
            'same floor named',
            { world: [200, 0, 0] as [number, number, number], layerId: 'l0' },
            '10m',
        ],
    ])('%s', (_name, dest, text) => {
        expect(wayfindReadout(here, dest, 20, { floors })).toBe(text);
    });
});

describe('wayfindReadout along a walkable route', () => {
    it('gives the walking distance and what the route still needs', () => {
        const layer = { id: 'f', name: 'Floor' } as unknown as Parameters<
            typeof wayfindReadout
        >[3]['floors']['active'];
        const text = wayfindReadout(
            { x: 0, y: 0, z: 0, headingDeg: 0 },
            { world: [100, 0, 0] },
            10,
            {
                floors: { active: layer, all: [layer] },
                walk: { walkLength: 340, needs: ['the blue key'] },
            },
        );
        expect(text).toBe('34m · needs the blue key');
    });
});

describe('MAP-552: the route arrow points along the picture, on a floor of any shape', () => {
    /* a camera at the origin looking down +z: u = 100 x / z + 200, v = -100 y / z + 150 */
    const camera: NonNullable<MapLayer['camera']> = [100, 0, 200, 0, 0, -100, 150, 0, 0, 0, 1, 0];
    const arrowAt = (viewBox: [number, number], dest: [number, number, number]) => {
        const style = { transform: '' };
        const floor = { id: 'l0', name: 'Floor', affine: [1, 0, 0, 0, 1, 0], camera, viewBox };
        const env = {
            layer: floor,
            layers: [floor],
            vbW: viewBox[0],
            vbH: viewBox[1],
            trail: { waypoints: [{ world: dest }] },
            angles3dRef: { current: { yawDeg: 0, pitchDeg: 90 } },
            pivotYRef: { current: 0 },
            wayfindArrowRef: { current: { style } },
            wayfindDistRef: { current: null },
            unitsPerMeter: undefined,
        } as unknown as AnimationEnv;
        updateWayfind(env, { x: 0, y: 0, z: 100, headingDeg: 0 }, null);
        return style.transform;
    };

    it('MAP-552: a floor twice as wide as it is high: 45 degrees on the picture is 45 degrees', () => {
        /* 50 right and 50 up on the picture */
        expect(arrowAt([400, 200], [50, 50, 100])).toBe('rotate(45.0deg)');
    });

    it('MAP-552: a square floor is as it was', () => {
        expect(arrowAt([400, 400], [50, 50, 100])).toBe('rotate(45.0deg)');
        expect(arrowAt([400, 400], [0, -50, 100])).toBe('rotate(180.0deg)');
        expect(arrowAt([400, 400], [-50, 0, 100])).toBe('rotate(-90.0deg)');
    });
});
