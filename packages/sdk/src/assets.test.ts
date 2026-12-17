import { describe, expect, it } from 'vitest';
import {
    AssetOutputSchema,
    FloorplanDrawingSchema,
    floorplanToSvg,
    isValidAssetOutput,
    NOTES_MAX_CHARS,
} from './assets.js';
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
