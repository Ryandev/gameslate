import { describe, expect, it } from 'vitest';
import { AssetIdSchema } from '../assets-schema.js';
import { GameManifestSchema, MapLayerSchema, type MapLayer } from '../registry-schema.js';
import { CloseUpSchema } from './close-up-schema.js';

const lm = (id: string) => ({ id, label: id, world: [0, 0, 0] as [number, number, number] });
const layer: MapLayer = {
    id: 'f1',
    name: 'f1',
    priority: 0,
    rooms: [],
    svg: 'f1.svg',
    affine: [1, 0, 0, 0, 1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: [lm('a'), lm('b'), lm('c')],
};
const image = (id: string, width: number, height: number) => ({ id, width, height });
const room = {
    box: [120, 80, 340, 150],
    images: [image('room-r1abc-half', 376, 152), image('room-r1abc', 752, 304)],
};
const withCloseUp = (over: object = {}, cell: object = {}) => ({
    ...layer,
    closeUp: { from: 2, cells: { r1abc: { ...room, ...cell } }, ...over },
});
const manifestOf = (l: object, viewBox: [number, number] = [1000, 500]) => ({
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    locations: { a: { name: 'A', map: { viewBox, hysteresisMs: 500, layers: [l] } } },
    items: {},
});

describe('MAP-603: a layer may carry close pictures', () => {
    it('MAP-603: keeps closeUp, and a layer without it reads as before', () => {
        const parsed = MapLayerSchema.parse(withCloseUp());
        expect(parsed.closeUp?.cells['r1abc']?.images).toHaveLength(2);
        expect(MapLayerSchema.parse(layer)).not.toHaveProperty('closeUp');
    });

    it('MAP-603: a shared floor may carry it', () => {
        const parsed = GameManifestSchema.safeParse({
            ...manifestOf(layer),
            sharedLayers: [{ ...withCloseUp(), id: 'whole', viewBox: [1000, 500] }],
        });
        expect(parsed.success).toBe(true);
    });
});

describe('MAP-604: what the registry refuses', () => {
    it.each([
        ['a from of 1', withCloseUp({ from: 1 })],
        ['a from under 1', withCloseUp({ from: 0.5 })],
        ['a from over 6', withCloseUp({ from: 6.5 })],
        ['a cell id that is not one', withCloseUp({ cells: { 'bad id!': room } })],
        ['no image', withCloseUp({}, { images: [] })],
        [
            'four images',
            withCloseUp({}, { images: [1, 2, 3, 4].map(n => image(`r${n}`, 100 * n, 100 * n)) }),
        ],
        [
            'images in falling size',
            withCloseUp({}, { images: [image('big', 752, 304), image('small', 376, 152)] }),
        ],
        [
            'two images of one size',
            withCloseUp({}, { images: [image('a', 100, 100), image('b', 100, 100)] }),
        ],
        ['a box with no width', withCloseUp({}, { box: [0, 0, 0, 10] })],
        ['a box with no height', withCloseUp({}, { box: [0, 0, 10, 0] })],
        ['an image with no size', withCloseUp({}, { images: [image('a', 0, 10)] })],
    ])('MAP-604: refuses %s', (_name, bad) => {
        expect(MapLayerSchema.safeParse(bad).success).toBe(false);
    });

    it('MAP-604: takes a from of 6 and one just over 1', () => {
        expect(MapLayerSchema.safeParse(withCloseUp({ from: 6 })).success).toBe(true);
        expect(MapLayerSchema.safeParse(withCloseUp({ from: 1.01 })).success).toBe(true);
    });

    it("MAP-604: refuses a box outside its floor's viewBox, the place's or the floor's own", () => {
        const inside = withCloseUp({}, { box: [660, 350, 340, 150] });
        expect(GameManifestSchema.safeParse(manifestOf(inside)).success).toBe(true);
        for (const box of [
            [661, 350, 340, 150],
            [660, 351, 340, 150],
            [-1, 0, 10, 10],
            [0, -1, 10, 10],
        ]) {
            const bad = withCloseUp({}, { box });
            expect(GameManifestSchema.safeParse(manifestOf(bad)).success).toBe(false);
        }
        const own = { ...inside, viewBox: [500, 500] };
        expect(GameManifestSchema.safeParse(manifestOf(own)).success).toBe(false);
        const shared = { ...own, id: 'whole', places: ['a'] };
        expect(
            GameManifestSchema.safeParse({ ...manifestOf(layer), sharedLayers: [shared] }).success,
        ).toBe(false);
    });
});

describe('MAP-604: edges of the box and the image id', () => {
    it('MAP-604: a box that ends a rounding error past the viewBox is inside', () => {
        const edge = withCloseUp({}, { box: [660, 350, 340 + 1e-9, 150] });
        expect(GameManifestSchema.safeParse(manifestOf(edge)).success).toBe(true);
        const over = withCloseUp({}, { box: [660, 350, 340.001, 150] });
        expect(GameManifestSchema.safeParse(manifestOf(over)).success).toBe(false);
    });

    it('MAP-604: an image id is read exactly as an asset id is', () => {
        const ids = [
            'a',
            'room-r1abc.half',
            'A',
            '-a',
            'a..b',
            'a b',
            '',
            'a'.repeat(120),
            'a'.repeat(121),
            'a/b',
        ];
        for (const id of ids) {
            const cell = { box: [0, 0, 1, 1], images: [{ id, width: 1, height: 1 }] };
            const asCloseUp = CloseUpSchema.safeParse({ from: 2, cells: { r1abc: cell } });
            expect(asCloseUp.success, id).toBe(AssetIdSchema.safeParse(id).success);
        }
    });
});
