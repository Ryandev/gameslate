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

    /* the old rule (walls left out until Hybrid shades by height) is reversed by the lead's review: walls are lines */
    it('MAP-241: a walls stroke is a line, drawn like any other', () => {
        const walls = '<g data-walls=""><path stroke="#38bdf8" fill="none" d="M1 1L9 1"/></g>';
        expect(ds(plan(walls + WALL))).toEqual(['M1 1L9 1', 'M10 10L40 10']);
    });

    it('MAP-241: a plan whose only strokes are ground or fill ink offers no Hybrid; walls alone do', () => {
        const walls = '<g data-walls=""><path stroke="#38bdf8" fill="none" d="M1 1L9 1"/></g>';
        for (const inner of [GROUND, GRID, GROUND + GRID + FRAME])
            expect(planKind(plan(inner), true)).toBe('fills');
        expect(planKind(plan(walls), true)).toBe('lines');
        expect(planKind(plan(walls + WALL), true)).toBe('lines');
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
        const kind = (p: ParsedVectorFloorplan | null) => planKind(p, true);
        expect(kind(null)).toBe('absent');
        /* its fetch not finished: neither there nor missing */
        expect(planKind(null, false)).toBe('loading');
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

    it('MAP-240: a frame is one closed four-sided box matching the bounds of everything drawn', () => {
        const kind = (inner: string) => planKind(plan(inner), true);
        const fill = '<path fill="#131c2e" d="M10 10L90 10L90 90L10 90Z"/>';
        const stroke = (d: string) => `<path stroke="#64748b" fill="none" d="${d}"/>`;
        /* Chrono Trigger: the frame spans 94.8% of the view, and it is the bounds of all: a frame */
        expect(kind(fill + stroke('M2.6 2.6H97.4V97.4H2.6Z'))).toBe('fills');
        /* Legend of Mana: fills and a frame alone */
        expect(kind(fill + stroke('M0 0H100V100H0Z'))).toBe('fills');
        /* Vagrant Story, Xenogears: a room whose walls are ONE path spanning the view, with more
         * corners: not a frame, so the plan keeps Hybrid */
        expect(kind(fill + stroke('M5 5H95V50H60V95H5Z'))).toBe('lines');
        /* all four corners of the bounds, and more corners besides: not a frame */
        expect(kind(fill + stroke('M5 5H95V95H5V50H40V60H5Z'))).toBe('lines');
        /* a second subpath is never a frame, though its four points are the box's corners */
        expect(kind(fill + stroke('M5 5H95Z M95 95H5Z'))).toBe('lines');
        expect(kind(fill + stroke('M5 5H95V95H5Z M30 30H40V40H30Z'))).toBe('lines');
        /* a box that is not the bounds of what is drawn (a wall lies outside it) is a wall */
        expect(kind(fill + stroke('M20 20H80V80H20Z') + stroke('M0 50L100 50'))).toBe('lines');
        /* an open box is no frame; a diamond is not a box */
        expect(kind(fill + stroke('M5 5H95V95H5'))).toBe('lines');
        expect(kind(fill + stroke('M50 5L95 50L50 95L5 50Z'))).toBe('lines');
    });

    it('MAP-246: a fill reaching past the frame does not make it a wall', () => {
        const kind = (inner: string) => planKind(plan(inner), true);
        const frame = '<path stroke="#64748b" fill="none" d="M10 10H90V90H10Z"/>';
        /* Legend of Mana: a dark fill spreads past the frame, so the frame is no longer the bounds of all */
        const past = '<path fill="#131c2e" d="M-20 -20H120V120H-20Z"/>';
        expect(kind(past + frame)).toBe('fills');
        expect(kind(frame + past + GRID.replace('M0 20L100 20M0 40L100 40', 'M10 20L90 20'))).toBe(
            'fills',
        );
        /* a stroke outside the box still makes it a wall */
        expect(kind(past + frame + '<path stroke="#38bdf8" fill="none" d="M0 50L100 50"/>')).toBe(
            'lines',
        );
    });

    it('MAP-240: a plan of fills and a frame offers Render and Outline; a saved Hybrid shows Render', () => {
        const modes = modesFor(true, planKind(plan(FRAME), true));
        expect(modes).toEqual(['render', 'outline']);
        expect(modeShown(modes, 'hybrid')).toBe('render');
        expect(modeShown(modes, 'outline')).toBe('outline');
    });
});

describe('MAP-588: a plan that is one plain box is no outline', () => {
    const SHEET = '<g fill="#5b6466" stroke="none"><path d="M0 0H100V100H0Z"/></g>';
    it('leaves Render alone, so a saved Outline never shows a blank sheet', () => {
        const kind = planKind(plan(SHEET), true);
        expect(kind).toBe('blank');
        const modes = modesFor(true, kind);
        expect(modes).toEqual(['render']);
        expect(modeShown(modes, 'outline')).toBe('render');
    });
    it('a box with anything else drawn, or with heights to shade, is still an outline', () => {
        const room = '<path fill="#13263e" stroke="none" d="M10 10H40V40H10Z"/>';
        expect(planKind(plan(SHEET + room), true)).toBe('fills');
        expect(planKind(plan(SHEET + WALL), true)).toBe('lines');
        expect(planKind({ ...plan(SHEET), heightsReach: 10 }, true)).toBe('fills');
    });
});
