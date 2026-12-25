// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseVectorFloorplan, type ParsedVectorFloorplan } from './floorplan.js';
import { hybridLines } from './MapHybridLines.js';
import { modeShown, modesFor } from './map-mode.js';
import { planKind } from './plan-lines.js';

const plan = (inner: string): ParsedVectorFloorplan => {
    const p = parseVectorFloorplan(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`,
    );
    if (!p) throw new Error('test drawing did not parse');
    return p;
};
const shown = () => 'shown' as const;
const ds = (p: ParsedVectorFloorplan) => hybridLines(p, shown).map(s => s.attrs.d);

const WALL = '<path stroke="#38bdf8" fill="none" d="M10 10L40 10"/>';
const FRAME = '<path stroke="#64748b" fill="none" d="M0 0H100V100H0Z"/>';
/* a background grid in the fill ink, as Doom's, Ocarina's, Perfect Dark's and TimeSplitters 2's plans have */
const GRID = '<path stroke="#131c2e" fill="none" d="M0 20L100 20M0 40L100 40"/>';
/* a ground layer: each floor tile's edge is stroked, and the Outline's shading replaces them */
const GROUND = '<g data-ground=""><path stroke="#38bdf8" fill="#131c2e" d="M5 5L9 5L9 9Z"/></g>';

describe('MAP-240: what of a plan is a line for Hybrid', () => {
    it('MAP-240: a ground layer’s strokes are not lines', () => {
        expect(ds(plan(GROUND + WALL))).toEqual(['M10 10L40 10']);
    });

    it('MAP-241: walls, like ground, are the Outline’s height-shaded layers: not drawn, strokes with no role are', () => {
        const walls = '<g data-walls=""><path stroke="#38bdf8" fill="none" d="M1 1L9 1"/></g>';
        expect(ds(plan(walls + WALL))).toEqual(['M10 10L40 10']);
    });

    it('MAP-241: a plan whose only strokes are ground, walls or fill ink offers no Hybrid', () => {
        const walls = '<g data-walls=""><path stroke="#38bdf8" fill="none" d="M1 1L9 1"/></g>';
        for (const inner of [GROUND, walls, GRID, GROUND + walls + GRID + FRAME])
            expect(planKind(plan(inner), 100, 100)).toBe('fills');
        expect(planKind(plan(walls + WALL), 100, 100)).toBe('lines');
    });

    it('MAP-240: a stroke in an ink meant for fills (a background grid) is not a line', () => {
        expect(ds(plan(GRID + WALL))).toEqual(['M10 10L40 10']);
        for (const ink of ['#090d16', '#131c2e', '#0a192f', '#0e1624', '#1c2a42', '#13263e']) {
            const p = plan(`<path stroke="${ink}" fill="none" d="M0 1L9 1"/>`);
            expect(ds(p), ink).toEqual([]);
        }
        /* the line inks are lines */
        for (const ink of ['#1e3a5f', '#38bdf8', '#7dd3fc', '#64748b']) {
            const p = plan(`<path stroke="${ink}" fill="none" d="M0 1L9 1"/>`);
            expect(ds(p), ink).toEqual(['M0 1L9 1']);
        }
    });

    it('MAP-240: the plan’s kind: absent, fills (none beyond its frame), or lines', () => {
        const kind = (p: ParsedVectorFloorplan | null) => planKind(p, 100, 100);
        expect(kind(null)).toBe('absent');
        expect(kind(plan('<path fill="#131c2e" d="M0 0L9 0L9 9Z"/>'))).toBe('fills');
        expect(kind(plan(FRAME))).toBe('fills');
        expect(kind(plan('<rect x="0" y="0" width="100" height="100" stroke="#38bdf8"/>'))).toBe(
            'fills',
        );
        expect(kind(plan(GROUND + GRID + FRAME))).toBe('fills');
        /* a frame drawn with relative commands, or as a polygon, is still the frame */
        expect(kind(plan('<path stroke="#64748b" d="m0 0h100v100h-100z"/>'))).toBe('fills');
        expect(kind(plan('<polygon stroke="#64748b" points="0,0 100,0 100,100 0,100"/>'))).toBe(
            'fills',
        );
        expect(kind(plan(FRAME + WALL))).toBe('lines');
        expect(kind(plan(WALL))).toBe('lines');
    });

    it('MAP-240: a plan of fills and a frame offers Render and Outline; a saved Hybrid shows Render', () => {
        const modes = modesFor(true, planKind(plan(FRAME), 100, 100));
        expect(modes).toEqual(['render', 'outline']);
        expect(modeShown(modes, 'hybrid')).toBe('render');
        expect(modeShown(modes, 'outline')).toBe('outline');
    });
});
