import { describe, expect, expectTypeOf, it } from 'vitest';
import {
    floorplanToSvg,
    NOTES_MAX_CHARS,
    type AssetOutput,
    type FloorplanDrawingOutput,
} from './assets.js';
import {
    AssetOutputSchema,
    FloorplanDrawingSchema,
    isValidAssetOutput,
    type FloorplanDrawing,
} from './assets-schema.js';
import { encodeHeights } from './heights.js';
import { MISSION_LABEL_MAX_CHARS, MISSION_LABELS_MAX } from './mission-labels.js';

const notes = (json: string) => AssetOutputSchema.safeParse({ kind: 'notes', id: 'n', json });

describe('notes outputs', () => {
    it('take the text of one JSON object', () => {
        expect(notes('{"b": {"2": 1, "1": 2}}').success).toBe(true);
    });

    it.each([
        ['not JSON', '{"a": '],
        ['an array', '[1]'],
        ['a string', '"x"'],
        ['null', 'null'],
        ['too long', `{"a": "${'x'.repeat(NOTES_MAX_CHARS)}"}`],
    ])('refuse %s', (_what, json) => {
        expect(notes(json).success).toBe(false);
    });
});

const labels = (missions: unknown) =>
    AssetOutputSchema.safeParse({ kind: 'labels', id: 'stars', missions });

describe('labels outputs', () => {
    it('take mission ids to one-line titles', () => {
        expect(labels({ 'peak.1': 'Lantern Peak Climb', 'castle:2': 'Star 2' }).success).toBe(true);
    });

    it.each([
        ['an empty title', { a: '' }],
        ['a title over the length cap', { a: 'x'.repeat(MISSION_LABEL_MAX_CHARS + 1) }],
        ['a title with a line break', { a: 'one\ntwo' }],
        ['a title with a Unicode line separator', { a: 'one\u2028two' }],
        ['a title with a Unicode paragraph separator', { a: 'one\u2029two' }],
        ['a title that is not text', { a: 3 }],
        ['an id a catalogue could not have', { 'a b': 'x' }],
        [
            'more labels than the cap',
            Object.fromEntries(
                Array.from({ length: MISSION_LABELS_MAX + 1 }, (_, i) => [`m${i}`, 'x']),
            ),
        ],
        ['a list', ['x']],
    ])('refuse %s', (_what, missions) => {
        expect(labels(missions).success).toBe(false);
    });
});

describe('floorplanToSvg', () => {
    const drawing = {
        width: 10,
        height: 20,
        layers: [{ fill: '#112233', paths: ['M0 0L1 1Z'] }],
    };

    it('MAP-08: draws no backdrop, so the page shows through around the floors', () => {
        const svg = floorplanToSvg(FloorplanDrawingSchema.parse(drawing));
        expect(svg).not.toContain('<rect');
        expect(svg).toContain('<g fill="#112233"');
    });

    it("MAP-08: ignores an older plugin's background colour, still accepting it", () => {
        const svg = floorplanToSvg(
            FloorplanDrawingSchema.parse({ ...drawing, background: '#0f1720' }),
        );
        expect(svg).not.toContain('#0f1720');
        expect(svg).not.toContain('<rect');
    });

    it('MAP-19: tags each filled path with its cell', () => {
        const svg = floorplanToSvg(
            FloorplanDrawingSchema.parse({
                ...drawing,
                layers: [{ fill: '#112233', paths: ['M0 0Z', 'M1 1Z'], cells: ['a', 'b'] }],
            }),
        );
        expect(svg).toContain('<path data-cell="a" d="M0 0Z"/>');
        expect(svg).toContain('<path data-cell="b" d="M1 1Z"/>');
    });

    it("MAP-19: strokes a cell's walls as one path a cell, in the paths' order", () => {
        const svg = floorplanToSvg(
            FloorplanDrawingSchema.parse({
                ...drawing,
                layers: [
                    {
                        stroke: '#445566',
                        paths: ['M0 0L1 0', 'M5 5L6 5', 'M0 1L1 1'],
                        cells: ['a', 'b', 'a'],
                    },
                ],
            }),
        );
        expect(svg).toContain(
            '<path data-cell="a" stroke="#445566" fill="none" d="M0 0L1 0M0 1L1 1"/>',
        );
        expect(svg).toContain('<path data-cell="b" stroke="#445566" fill="none" d="M5 5L6 5"/>');
    });

    it.each([
        ['a cell short', { fill: '#112233', paths: ['M0 0Z', 'M1 1Z'], cells: ['a'] }],
        [
            'a cell id that could become markup',
            { fill: '#112233', paths: ['M0 0Z'], cells: ['a"b'] },
        ],
    ])('MAP-19: refuses %s', (_what, layer) => {
        expect(FloorplanDrawingSchema.safeParse({ ...drawing, layers: [layer] }).success).toBe(
            false,
        );
    });

    it('MAP-29: writes a cell-areas layer as an unpainted group the map reads and never draws', () => {
        const svg = floorplanToSvg(
            FloorplanDrawingSchema.parse({
                ...drawing,
                layers: [
                    {
                        fill: '#112233',
                        cellAreas: true,
                        paths: ['M0 0L1 0L1 1Z', 'M1 1L2 1L2 2Z'],
                        cells: ['n1_2', 'n2_2'],
                    },
                ],
            }),
        );
        expect(svg).toContain('<g data-cell-areas="" fill="none" stroke="none">');
        expect(svg).toContain('<path data-cell="n1_2" d="M0 0L1 0L1 1Z"/>');
        expect(svg).toContain('<path data-cell="n2_2" d="M1 1L2 1L2 2Z"/>');
        expect(svg).not.toContain('#112233');
    });

    it('MAP-29: refuses a cell-areas layer naming no cells', () => {
        expect(
            FloorplanDrawingSchema.safeParse({
                ...drawing,
                layers: [{ cellAreas: true, paths: ['M0 0Z'] }],
            }).success,
        ).toBe(false);
    });
});

describe('isValidAssetOutput', () => {
    const image = (id: string, width: number, height: number) => ({
        kind: 'image' as const,
        id,
        purpose: 'icon' as const,
        width,
        height,
        pixels: new Uint8Array(width * height * 4),
    });

    it('takes an image the core takes once its bytes are a reference', () => {
        expect(isValidAssetOutput(image('golfer_mario', 4, 3))).toBe(true);
    });

    it('refuses an image the core would refuse, though its bytes add up', () => {
        expect(isValidAssetOutput(image('Golfer_Mario', 4, 3))).toBe(false);
        expect(isValidAssetOutput(image('golfer_mario', 0, 0))).toBe(false);
    });

    it("refuses an image whose bytes don't fill its size", () => {
        expect(
            isValidAssetOutput({ ...image('golfer_mario', 4, 3), pixels: new Uint8Array(4) }),
        ).toBe(false);
    });

    /* the core's writer refuses a mesh that isn't GS3D, so a test must too */
    it('takes a GS3D mesh and refuses other bytes', () => {
        const mesh = { kind: 'mesh' as const, id: 'level', atlas: 'level-atlas' };
        const gs3d = new Uint8Array(32 + 2 * 36);
        gs3d.set([...'GS3D'].map(c => c.charCodeAt(0)));
        new DataView(gs3d.buffer).setUint32(4, 1, true);
        new DataView(gs3d.buffer).setUint32(8, 2, true);
        expect(isValidAssetOutput({ ...mesh, data: gs3d })).toBe(true);
        expect(isValidAssetOutput({ ...mesh, data: gs3d.subarray(0, 40) })).toBe(false);
        expect(isValidAssetOutput({ ...mesh, data: new Uint8Array(8) })).toBe(false);
        expect(isValidAssetOutput({ ...mesh, data: new Uint8Array(0) })).toBe(false);
    });

    it('checks every other output by the schema', () => {
        expect(isValidAssetOutput({ kind: 'notes', id: 'n', json: '{}' })).toBe(true);
        expect(isValidAssetOutput({ kind: 'notes', id: 'n', json: '[]' })).toBe(false);
    });
});

describe('a drawing with heights (#291)', () => {
    const base = { width: 10, height: 20 };
    const ground = { fill: '#112233', ground: true as const, paths: ['M0 0L1 0L1 1Z'] };
    const walls = { stroke: '#ffffff', walls: true as const, paths: ['M0 0L1 1'] };
    const water = { fill: '#0a192f', paths: ['M2 2L3 2L3 3Z'] };
    const heights = (reach: unknown) => ({ data: 0, reach });
    const parse = (drawing: unknown) => FloorplanDrawingSchema.safeParse(drawing);

    it('MAP-74: takes ground and walls layers beside layers with no mark, with heights', () => {
        const drawing = { ...base, layers: [water, ground, walls], heights: heights(900) };
        expect(parse(drawing).success).toBe(true);
    });

    it('MAP-72: takes a drawing with no heights as it always was', () => {
        expect(parse({ ...base, layers: [water] }).success).toBe(true);
    });

    it.each<[string, unknown]>([
        ['a ground layer and no heights', { ...base, layers: [ground] }],
        ['a walls layer and no heights', { ...base, layers: [walls] }],
        [
            'a layer that is both ground and walls',
            { ...base, layers: [{ ...ground, walls: true }], heights: heights(900) },
        ],
        [
            'a cell-areas layer marked ground',
            {
                ...base,
                layers: [{ ...ground, cellAreas: true, cells: ['a'] }],
                heights: heights(900),
            },
        ],
        ['a ground mark that is false', { ...base, layers: [{ ...ground, ground: false }] }],
    ])('MAP-74: refuses %s', (_what, drawing) => {
        expect(parse(drawing).success).toBe(false);
    });

    it.each<[string, unknown]>([
        ['zero', 0],
        ['negative', -5],
        ['NaN', NaN],
        ['infinite', Infinity],
        ['over the bound a height may have', 1e9 + 1],
        ['text', '900'],
        ['missing', undefined],
    ])('MAP-73: refuses a reach that is %s', (_what, reach) => {
        expect(parse({ ...base, layers: [], heights: heights(reach) }).success).toBe(false);
    });

    it('MAP-73: refuses heights whose data is not a binary reference', () => {
        expect(parse({ ...base, layers: [], heights: { data: -1, reach: 9 } }).success).toBe(false);
        expect(parse({ ...base, layers: [], heights: { data: 'x', reach: 9 } }).success).toBe(
            false,
        );
    });

    it('MAP-76: says the reach on the drawing and the mark on each marked layer, as groups', () => {
        const svg = floorplanToSvg(
            FloorplanDrawingSchema.parse({
                ...base,
                layers: [water, ground, walls],
                heights: heights(900),
            }),
        );
        expect(svg).toContain('data-heights-reach="900"');
        expect(svg).toContain('<g data-ground="">');
        expect(svg).toContain('<g data-walls="">');
        /* the unmarked layer is written as before */
        expect(svg).toContain('<g fill="#0a192f" stroke="none">');
        expect(svg.split('data-ground').length).toBe(2);
    });

    it('MAP-76, MAP-72: a drawing with no heights is written with none of it', () => {
        const svg = floorplanToSvg(FloorplanDrawingSchema.parse({ ...base, layers: [water] }));
        expect(svg).not.toMatch(/data-heights|data-ground|data-walls/);
    });

    it('MAP-75: isValidAssetOutput holds the heights bytes to the writer’s rule', () => {
        const floorplan = (data: Uint8Array) => ({
            kind: 'floorplan' as const,
            id: 'act1',
            drawing: { ...base, layers: [ground], heights: { data, reach: 900 } },
        });
        const good = encodeHeights({ triangles: [[0, 0, 0, 1, 0, 0, 0, 1, 5]], walls: [] });
        expect(isValidAssetOutput(floorplan(good))).toBe(true);
        expect(isValidAssetOutput(floorplan(good.subarray(0, 40)))).toBe(false);
        expect(isValidAssetOutput(floorplan(new Uint8Array(0)))).toBe(false);
        expect(
            isValidAssetOutput({
                ...floorplan(good),
                drawing: { ...base, layers: [ground], heights: { data: good, reach: 0 } },
            }),
        ).toBe(false);
    });
});

describe("MAP-75: the type of a plugin's drawing", () => {
    it('has its heights as bytes, and is what a floorplan output takes', () => {
        const drawing: FloorplanDrawingOutput = {
            width: 10,
            height: 10,
            layers: [],
            heights: { data: encodeHeights({ triangles: [], walls: [] }), reach: 900 },
        };
        const output: AssetOutput = { kind: 'floorplan', id: 'act1', drawing };
        expect(output.drawing.heights?.data).toBeInstanceOf(Uint8Array);
        /* what crosses the sandbox stays a reference */
        type Data<T extends { heights?: unknown }> = NonNullable<T['heights']>;
        expectTypeOf<Data<FloorplanDrawingOutput>['data']>().toEqualTypeOf<Uint8Array>();
        expectTypeOf<Data<FloorplanDrawing>>().toHaveProperty('data').toEqualTypeOf<number>();
    });
});
