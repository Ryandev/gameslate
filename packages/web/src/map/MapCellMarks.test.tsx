import { describe, expect, it } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { parseVectorFloorplan, type ParsedVectorFloorplan } from './floorplan.js';
import { cellShapes, cellsBounds, MapCellMarks } from './MapCellMarks.js';
import { cellFocusStep, cellFocusZoom } from '../hooks/useCellFocus.js';
import { BaseMap } from './MapLayers.js';
import { render } from '../testing/render.js';

/* a drawing as the sdk writes it: a room drawn whole, its two cells' areas apart (MAP-29) */
const ROOM_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g fill="#13263e" stroke="none"><path data-cell="hall-r0" d="M10 10L30 10L30 20L10 20Z"/></g>' +
    '<g data-cell-areas="" fill="none" stroke="none">' +
    '<path data-cell="n1_1" d="M10 10L20 10L20 20L10 20Z"/>' +
    '<path data-cell="n2_1" d="M20 10l10 0l0 10l-10 0z"/>' +
    '<path d="M0 0L5 0L5 5Z"/>' +
    '</g></svg>';
/* a drawing whose filled shapes are its cells (a whole castle's map) */
const GRID_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g fill="#13263e" stroke="none"><path data-cell="n1_1" d="M40 40L50 40L50 50L40 50Z"/>' +
    '<path data-cell="n2_1" d="M50 40H60V50H50Z"/></g>' +
    '<path data-cell="n1_1" stroke="#38bdf8" fill="none" d="M40 40L50 40"/></svg>';

const parse = (svg: string): ParsedVectorFloorplan => {
    const plan = parseVectorFloorplan(svg);
    if (!plan) throw new Error('test drawing did not parse');
    return plan;
};

describe('MAP-29: a drawing’s cell areas', () => {
    it('MAP-29: are read apart from what the map draws, and one naming no cell is dropped', () => {
        const plan = parse(ROOM_SVG);
        expect(plan.shapes.map(s => s.cell)).toEqual(['hall-r0']);
        expect(plan.cellAreas.map(s => s.cell)).toEqual(['n1_1', 'n2_1']);
    });

    it('MAP-29: the base map never draws them', () => {
        const plan = parse(ROOM_SVG);
        const { container } = render(
            <BaseMap
                kind="vector"
                view={{
                    layer: { id: 'hall', name: 'Hall' } as unknown as MapLayer,
                    vbW: 100,
                    vbH: 100,
                    angles: { yawDeg: 0, pitchDeg: 90 },
                }}
                gameId="game"
                assetRev=""
                imageExt="webp"
                tilted={false}
                renderedUrl={null}
                rawSvgUrl="maps/hall.svg"
                plan={plan}
                cellView={() => 'shown'}
                onCenterYLoaded={() => {}}
            />,
        );
        const cells = [...container.querySelectorAll('[data-cell]')].map(e =>
            e.getAttribute('data-cell'),
        );
        expect(cells).toEqual(['hall-r0']);
    });

    it('MAP-29: a cell is marked by its area where the drawing has one, else by its filled shapes', () => {
        const room = cellShapes(parse(ROOM_SVG), new Set(['n1_1']));
        expect([...room.keys()]).toEqual(['n1_1']);
        expect(room.get('n1_1')?.map(s => s.attrs.d)).toEqual(['M10 10L20 10L20 20L10 20Z']);
        /* the wall line names the cell too, but has no area */
        const grid = cellShapes(parse(GRID_SVG), new Set(['n1_1']));
        expect(grid.get('n1_1')?.map(s => s.kind)).toEqual(['path']);
        expect(grid.get('n1_1')?.[0]?.attrs.d).toBe('M40 40L50 40L50 50L40 50Z');
    });
});

describe('MAP-29: the marks', () => {
    const marks = (left: string[], picked: string[], unread: string[] = []) =>
        render(
            <MapCellMarks
                plan={parse(ROOM_SVG)}
                view={{ vbW: 100, vbH: 100 }}
                left={new Set(left)}
                unread={new Set(unread)}
                picked={new Set(picked)}
            />,
        ).container;
    const cellsOf = (c: HTMLElement, cls: string) =>
        [...c.querySelectorAll(`.${cls}`)].map(e => e.getAttribute('data-cell'));

    it('MAP-29: veils each cell left, and only those', () => {
        const c = marks(['n2_1', 'elsewhere'], []);
        expect(
            [...c.querySelectorAll('.map-cell-left')].map(e => e.getAttribute('data-cell')),
        ).toEqual(['n2_1']);
        expect(c.querySelector('.map-cell-picked')).toBeNull();
    });

    it('MAP-30: edges the picked cells in gold over a dark line, apart from the veil', () => {
        const c = marks(['n1_1'], ['n2_1']);
        expect(cellsOf(c, 'map-cell-picked')).toEqual(['n2_1']);
        expect(cellsOf(c, 'map-cell-picked-under')).toEqual(['n2_1']);
        /* the dark line first, so the gold is drawn over it */
        expect(
            [...c.querySelectorAll('[data-cell="n2_1"]')].map(e => e.getAttribute('class')),
        ).toEqual(['map-cell-picked-under', 'map-cell-picked']);
        expect(cellsOf(c, 'map-cell-left')).toEqual(['n1_1']);
    });

    it('MAP-29: edges a cell not read apart, never veiled like one left nor bare like one found', () => {
        const c = marks(['n1_1'], [], ['n2_1']);
        expect(cellsOf(c, 'map-cell-unread')).toEqual(['n2_1']);
        expect(cellsOf(c, 'map-cell-left')).toEqual(['n1_1']);
        expect(marks([], [], ['n2_1']).querySelector('svg')).not.toBeNull();
    });

    it('MAP-29: draws nothing with nothing to mark', () => {
        expect(marks([], []).querySelector('svg')).toBeNull();
    });
});

describe('MAP-30: opening the map on cells', () => {
    it('MAP-30: the box round the cells, from absolute and relative paths', () => {
        expect(cellsBounds(parse(ROOM_SVG), ['n1_1', 'n2_1'])).toEqual({
            minU: 10,
            minV: 10,
            maxU: 30,
            maxV: 20,
        });
        expect(cellsBounds(parse(GRID_SVG), ['n2_1'])).toEqual({
            minU: 50,
            minV: 40,
            maxU: 60,
            maxV: 50,
        });
        expect(cellsBounds(parse(ROOM_SVG), ['nowhere'])).toBeNull();
    });

    const curved = (d: string) =>
        parse(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
                `<g fill="#13263e"><path data-cell="c" d="${d}"/></g></svg>`,
        );

    it('MAP-30: a cell drawn with curves is boxed by its points, never taken for off the map', () => {
        expect(
            cellsBounds(curved('M10 10C20 0 30 0 40 10Q50 20 40 30A5 5 0 0 1 10 30Z'), ['c']),
        ).toEqual({
            minU: 10,
            minV: 0,
            maxU: 50,
            maxV: 30,
        });
        expect(cellsBounds(curved('M10 10s10 10 20 0t10 5'), ['c'])).toEqual({
            minU: 10,
            minV: 10,
            maxU: 40,
            maxV: 20,
        });
    });

    it('MAP-30: a path it can’t read fails loud', () => {
        expect(() => cellsBounds(curved('M10 10L20'), ['c'])).toThrow(/ends early/);
    });

    const layers = [{ id: 'local' }, { id: 'whole' }] as unknown as MapLayer[];
    const step = (o: Partial<Parameters<typeof cellFocusStep>[0]>) =>
        cellFocusStep({
            cells: ['n1_1'],
            activeLayerId: 'local',
            layers,
            plan: parse(ROOM_SVG),
            settled: true,
            looked: new Set(),
            ...o,
        });

    it.each<[string, Partial<Parameters<typeof cellFocusStep>[0]>, string]>([
        ['the shown floor still loading', { settled: false }, 'wait'],
        ['the shown floor drawing the cell', {}, 'centre'],
        ['the shown floor without it', { cells: ['n9_9'] }, 'show-floor whole'],
        ['the shown floor unloadable', { plan: null }, 'show-floor whole'],
        ['every floor looked at', { cells: ['n9_9'], looked: new Set(['whole']) }, 'nowhere'],
    ])('MAP-30: %s', (_what, over, expected) => {
        const s = step(over);
        expect(s.kind === 'show-floor' ? `show-floor ${s.layerId}` : s.kind).toBe(expected);
    });

    it('MAP-30: one cell opens as close as a spotlit pin, a place’s cells fit, never below 1x', () => {
        expect(cellFocusZoom({ minU: 10, minV: 10, maxU: 20, maxV: 20 }, 1000, 1000)).toBe(2.1);
        expect(cellFocusZoom({ minU: 0, minV: 0, maxU: 400, maxV: 400 }, 1000, 1000)).toBeCloseTo(
            1.5,
        );
        expect(cellFocusZoom({ minU: 0, minV: 0, maxU: 1000, maxV: 1000 }, 1000, 1000)).toBe(1);
    });
});
