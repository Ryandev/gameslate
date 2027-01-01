import { describe, expect, it } from 'vitest';
import { floorplanFile, floorplansFromOtherAssets, type AssetBuild } from './asset-refs.js';
import { builtAssetProblems } from './asset-refs-schema.js';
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

describe('MAP-605: close pictures a layer names', () => {
    const picture = (
        id: string,
        width: number,
        height: number,
        purpose: 'map' | 'icon' = 'map',
    ): AssetOutput => ({
        kind: 'image',
        id,
        width,
        height,
        pixels: new Uint8Array(width * height * 4),
        purpose,
    });
    const withClose = (id: string, w: number, h: number): AssetOutput => {
        const base = location('a', 'maps/a.svg');
        if (base.kind !== 'location' || !base.location.map) throw new Error('a location');
        const [layer] = base.location.map.layers;
        if (!layer) throw new Error('a layer');
        layer.closeUp = {
            from: 2,
            cells: { r1: { box: [0, 0, 5, 5], images: [{ id, width: w, height: h }] } },
        };
        return base;
    };
    const rooms = (output: AssetOutput): AssetBuild[] => [
        { id: 'zone.a', outputs: [floorplan('a'), output] },
    ];

    it('passes a picture another asset builds at the size the layer says', () => {
        const all = [
            ...rooms(withClose('room-a', 4, 2)),
            { id: 'rooms', outputs: [picture('room-a', 4, 2)] },
        ];
        expect(builtAssetProblems(all)).toEqual([]);
    });

    it('names a picture no asset builds', () => {
        expect(builtAssetProblems(rooms(withClose('room-a', 4, 2)))).toEqual([
            'zone.a: a close picture is room-a, which no asset builds',
        ]);
    });

    it('names a picture built at another size, and one built for another purpose', () => {
        const other = [
            ...rooms(withClose('room-a', 4, 2)),
            { id: 'rooms', outputs: [picture('room-a', 2, 2)] },
        ];
        expect(builtAssetProblems(other)).toEqual([
            'zone.a: a close picture says room-a is 4x2, built 2x2',
        ]);
        const icon = picture('room-a', 4, 2, 'icon');
        const wrong = [...rooms(withClose('room-a', 4, 2)), { id: 'rooms', outputs: [icon] }];
        expect(builtAssetProblems(wrong)).toHaveLength(1);
    });
});
