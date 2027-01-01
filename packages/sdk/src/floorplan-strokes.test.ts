import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strokesAtEveryHeight } from './floorplan-strokes.js';
import type { FloorplanDrawingOutput } from './assets.js';
import type { FloorplanLayer } from './assets-schema.js';

const heights = { data: new Uint8Array(0), reach: 900 };
const stroked = (stroke: string, extra: Partial<FloorplanLayer> = {}): FloorplanLayer => ({
    stroke,
    paths: ['M0 0L5 5'],
    ...extra,
});
const drawing = (layers: FloorplanLayer[], withHeights = true): FloorplanDrawingOutput => ({
    width: 10,
    height: 10,
    layers,
    ...(withHeights ? { heights } : {}),
});

describe('MAP-453: strokes Hybrid draws at every height', () => {
    it('MAP-453: lists an unmarked stroke in a line ink', () => {
        const d = drawing([stroked('#13263e'), stroked('#38bdf8'), stroked('#1e3a5f')]);
        expect(strokesAtEveryHeight(d)).toEqual([1, 2]);
    });

    it('MAP-453: never lists a fill ink, a marked layer, a fill, an empty or a cell-areas layer', () => {
        const d = drawing([
            stroked('#090d16'),
            stroked('#38bdf8', { ground: true }),
            stroked('#38bdf8', { walls: true }),
            { fill: '#131c2e', stroke: '#38bdf8', paths: ['M0 0L5 5'] },
            stroked('#38bdf8', { paths: [] }),
            stroked('#38bdf8', { cellAreas: true, cells: ['a'] }),
            { fill: '#131c2e', paths: ['M0 0L5 5'] },
        ]);
        expect(strokesAtEveryHeight(d)).toEqual([]);
    });

    it('MAP-453: lists nothing for a drawing with no heights', () => {
        expect(strokesAtEveryHeight(drawing([stroked('#38bdf8')], false))).toEqual([]);
    });

    it('MAP-454: the template says to draw the outline in a fill ink or Hybrid draws it at every height', () => {
        const doc = readFileSync(
            fileURLToPath(
                new URL(
                    '../template/claude/skills/build-mabel-plugin/height-shading.md',
                    import.meta.url,
                ),
            ),
            'utf8',
        ).replace(/\s+/g, ' ');
        expect(doc).toContain('or Hybrid draws it at every height');
        expect(doc).toContain('strokesAtEveryHeight');
    });
});
