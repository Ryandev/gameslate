import { describe, expect, it } from 'vitest';
import {
    AssetOutputSchema,
    FloorplanDrawingSchema,
    floorplanToSvg,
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
});
