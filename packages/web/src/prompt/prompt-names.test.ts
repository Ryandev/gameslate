import type { GameManifest } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { findAreaName, promptAreaName, UNLISTED_AREA } from './prompt-names.js';
import { oneLayerMap } from '../testing/fixtures.js';

/* MAP-39: a place named out of context gives the whole list of levels. */

const [base] = oneLayerMap([]).layers;
if (!base) throw new Error('no layer');
const map = {
    viewBox: [100, 100] as [number, number],
    hysteresisMs: 0,
    layers: [
        {
            ...base,
            id: 'low',
            yRange: [-9, 0] as [number, number],
            levels: ['Lea Monde', 'Wine Cellar', 'Vault'],
        },
        {
            ...base,
            id: 'high',
            priority: 1,
            yRange: [1, 9] as [number, number],
            levels: ['Lea Monde', 'Wine Cellar', 'Gallows'],
        },
    ],
};
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    items: {},
    locations: {
        cellar: { name: 'Wine Cellar', act: 'Day 2', levels: ['Lea Monde', 'Wine Cellar'], map },
        plain: { name: 'Hangar', act: 'Episode 1' },
        bare: { name: 'Plant' },
    },
};
const at = (y: number) => ({ x: 0, y, z: 0, headingDeg: 0 });

describe('findAreaName', () => {
    it('MAP-39: names the floor the player is on, joined, with the act', () => {
        expect(findAreaName(manifest, 'cellar', at(5))).toBe(
            'Lea Monde › Wine Cellar › Gallows (Day 2)',
        );
        expect(findAreaName(manifest, 'cellar', at(-5))).toBe(
            'Lea Monde › Wine Cellar › Vault (Day 2)',
        );
    });

    it("MAP-39: without a position it names the place's levels", () => {
        expect(findAreaName(manifest, 'cellar')).toBe('Lea Monde › Wine Cellar (Day 2)');
    });

    it('MAP-40: a place that gives no levels is named as before', () => {
        expect(findAreaName(manifest, 'plain', at(0))).toBe('Hangar (Episode 1)');
        expect(findAreaName(manifest, 'bare')).toBe('Plant');
        expect(promptAreaName(manifest, 'nowhere')).toBe(UNLISTED_AREA);
    });
});
