import { describe, expect, it } from 'vitest';
import { builtAssetProblems, floorplanFile, floorplansFromOtherAssets } from './asset-refs.js';
import type { AssetOutput } from './assets.js';

const floorplan = (id: string): AssetOutput => ({
    kind: 'floorplan',
    id,
    drawing: {
        width: 10,
        height: 10,
        background: '#000000',
        layers: [{ fill: '#112233', fillRule: 'evenodd', paths: ['M0 0L1 1Z'] }],
    },
});

const location = (id: string, ...svgs: string[]): AssetOutput => ({
    kind: 'location',
    id,
    location: {
        name: id,
        map: {
            viewBox: [10, 10],
            hysteresisMs: 500,
            layers: svgs.map((svg, i) => ({
                id: `${id}-${i}`,
                name: `${id} ${i}`,
                priority: 1,
                rooms: [],
                svg,
                affine: [1, 0, 0, 0, 1, 0],
                headingOffsetDeg: 0,
                headingSign: 1,
                /* the schema wants three to place the drawing */
                landmarks: ['a', 'b', 'c'].map(id => ({ id, label: id, world: [0, 0, 0] })),
            })),
        },
    },
});

/* a place with no map draws nothing */
const noMap: AssetOutput = { kind: 'location', id: 'c', location: { name: 'c' } };

describe('floorplansFromOtherAssets', () => {
    it('names the floorplans a layer draws that the asset does not build, once each', () => {
        const outputs = [
            floorplan('zone'),
            location('a', floorplanFile('zone'), 'maps/castle.svg'),
            location('b', 'maps/castle.svg'),
            noMap,
        ];
        expect(floorplansFromOtherAssets(outputs)).toEqual(['maps/castle.svg']);
    });

    it('names none when the asset builds every floorplan its layers draw', () => {
        expect(
            floorplansFromOtherAssets([location('a', 'maps/zone.svg'), floorplan('zone')]),
        ).toEqual([]);
    });
});

describe('builtAssetProblems', () => {
    it('MAP-21: passes a layer drawing a floorplan another asset builds', () => {
        expect(
            builtAssetProblems([
                { id: 'overview', outputs: [floorplan('castle')] },
                { id: 'zone.a', outputs: [location('a', 'maps/castle.svg')] },
            ]),
        ).toEqual([]);
    });

    it('MAP-21: names a layer drawing a floorplan no asset builds', () => {
        expect(
            builtAssetProblems([
                { id: 'overview', outputs: [floorplan('castle')] },
                { id: 'zone.a', outputs: [location('a', 'maps/castle.svg', 'maps/keep.svg')] },
            ]),
        ).toEqual(['zone.a: a map layer draws maps/keep.svg, which no asset builds']);
    });

    it("names an output the core doesn't take", () => {
        const image: AssetOutput = {
            kind: 'image',
            id: 'icon',
            width: 2,
            height: 2,
            pixels: new Uint8Array(4),
        };
        expect(builtAssetProblems([{ id: 'icons', outputs: [image] }])).toEqual([
            "icons: its image icon isn't one the core takes",
        ]);
    });

    it('passes assets that each build what they draw', () => {
        expect(
            builtAssetProblems([
                { id: 'zone.a', outputs: [floorplan('a'), location('a', 'maps/a.svg')] },
            ]),
        ).toEqual([]);
    });
});
