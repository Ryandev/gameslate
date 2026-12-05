import type { MapLayer } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { wayfindReadout } from './useMapAnimation.js';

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
