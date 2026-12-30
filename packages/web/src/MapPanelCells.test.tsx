import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationMapConfig } from '@mabelguide/sdk';
import { MapPanel } from './map/MapPanel.js';
import type { CellFocus } from './map/map-types.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap } from './testing/fixtures.js';

/* MAP-29, MAP-30 in the mounted panel: the marks over the base map, and a list's tap finding
 * the floor that draws its cells */

const LOCAL_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g fill="#13263e"><path data-cell="hall-r0" d="M10 10L30 10L30 20L10 20Z"/></g>' +
    '<g data-cell-areas="" fill="none" stroke="none">' +
    '<path data-cell="n1_1" d="M10 10L20 10L20 20L10 20Z"/>' +
    '<path data-cell="n2_1" d="M20 10L30 10L30 20L20 20Z"/></g></svg>';
const WHOLE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g fill="#13263e"><path data-cell="n1_1" d="M40 40L50 40L50 50L40 50Z"/>' +
    '<path data-cell="n9_9" d="M80 80L90 80L90 90L80 90Z"/></g></svg>';

function localAndWhole(): LocationMapConfig {
    const map = oneLayerMap([], 'local');
    const [local] = map.layers;
    if (!local) throw new Error('no layer');
    return {
        ...map,
        layers: [
            { ...local, svg: 'local.svg' },
            { ...local, id: 'whole', name: 'whole', svg: 'whole.svg' },
        ],
    };
}

const focus = (cells: string[]): CellFocus => ({ cells, seq: 1, applied: false });
const activeFloor = (c: HTMLElement) =>
    c.querySelector('button.fl-btn.active')?.textContent ?? null;
const settle = async () => {
    for (let i = 0; i < 6; i++) await act(async () => {});
};

describe('MAP-29, MAP-30: the map panel and a list of map cells', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    new Response(url.endsWith('local.svg') ? LOCAL_SVG : WHOLE_SVG, {
                        status: 200,
                    }),
                ),
            ),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('MAP-29: veils the cells left over the base map, by their areas', async () => {
        const r = render(
            <MapPanel {...props({ mapConfig: localAndWhole(), cellsLeft: new Set(['n2_1']) })} />,
        );
        await settle();
        const veiled = [...r.container.querySelectorAll('.map-cell-left')];
        expect(veiled.map(e => e.getAttribute('data-cell'))).toEqual(['n2_1']);
    });

    it('MAP-30: centres on a cell the shown floor draws, and outlines it', async () => {
        const applied: number[] = [];
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: localAndWhole(),
                    cellFocus: focus(['n2_1']),
                    onCellFocusApplied: seq => applied.push(seq),
                })}
            />,
        );
        await settle();
        expect(applied).toEqual([1]);
        expect(activeFloor(r.container)).toBe('local');
        expect(r.container.querySelector('.map-cell-picked')?.getAttribute('data-cell')).toBe(
            'n2_1',
        );
        expect(r.container.querySelector('.map-stage')?.className).toMatch(/\bis-zoomed\b/);
    });

    it('MAP-30: shows the next floor when the shown one doesn’t draw the cell', async () => {
        const applied: number[] = [];
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: localAndWhole(),
                    cellFocus: focus(['n9_9']),
                    onCellFocusApplied: seq => applied.push(seq),
                })}
            />,
        );
        await settle();
        expect(applied).toEqual([1]);
        expect(activeFloor(r.container)).toBe('whole');
    });

    it('MAP-30: a cell no floor draws goes back to the floor it was on, centring nothing', async () => {
        const applied: number[] = [];
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: localAndWhole(),
                    cellFocus: focus(['nowhere']),
                    onCellFocusApplied: seq => applied.push(seq),
                })}
            />,
        );
        await settle();
        expect(applied).toEqual([1]);
        expect(activeFloor(r.container)).toBe('local');
        expect(r.container.querySelector('.map-stage')?.className).not.toMatch(/\bis-zoomed\b/);
    });

    it('MAP-30: once centred, it doesn’t centre again', async () => {
        const applied: number[] = [];
        render(
            <MapPanel
                {...props({
                    mapConfig: localAndWhole(),
                    cellFocus: { ...focus(['n9_9']), applied: true },
                    onCellFocusApplied: seq => applied.push(seq),
                })}
            />,
        );
        await settle();
        expect(applied).toEqual([]);
    });
});
