// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contrast, encodeHeights } from '@mabelguide/sdk';
import { HEIGHT_DARK, HEIGHT_LIGHT, HEIGHT_MID, HEIGHT_WALL } from './height-shade.js';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { fakeGl } from '../testing/fakeGl.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pos, state } from '../testing/fixtures.js';

/* The map panel with a plan that has heights: the wiring from the player's height to the ground. */

const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-heights-reach="900">' +
    '<g data-ground=""><g fill="#131c2e" stroke="none"><path d="M10 10L30 10L30 20Z"/></g></g>' +
    '<g fill="none" stroke="#38bdf8"><path d="M50 50L60 60"/></g></svg>';
const HEIGHTS = encodeHeights({ triangles: [[10, 10, 0, 30, 10, 0, 30, 20, 50]], walls: [] });
const requested: string[] = [];

beforeEach(() => {
    requested.length = 0;
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
            requested.push(url);
            if (url.includes('.heights.bin'))
                return Promise.resolve(new Response(HEIGHTS.slice().buffer));
            return Promise.resolve(new Response(SVG));
        }),
    );
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const settle = () => act(() => new Promise<void>(done => setTimeout(done, 20)));
/* the heights the ground was shaded by, draw by draw */
const youSent = (f: ReturnType<typeof fakeGl>) =>
    f.calls.filter(c => c[0] === 'uniform1f' && c[1] === 'u_you').map(c => c[2]);
const drawn = (c: HTMLElement) =>
    [...c.querySelectorAll('svg.map-vector-svg [d]')].map(e => e.getAttribute('d'));

describe('MAP-65, MAP-70: the map’s ground is relative to the player', () => {
    it('shades the ground by the player’s height, and moving up redraws without the heights again', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const at = (y: number) =>
            props({ gameState: state({ position: pos(20, y, 15) }), yCoord: y });
        const r = render(<MapPanel {...at(10)} />);
        await settle();
        expect(r.container.querySelector('canvas.map-heights-canvas')).not.toBeNull();
        expect(drawn(r.container)).toEqual(['M50 50L60 60']);
        expect(requested.filter(u => u.includes('.heights.bin'))).toHaveLength(1);
        const sent = f.named('bufferData').length;
        r.rerender(<MapPanel {...at(400)} />);
        await vi.waitFor(() => expect(youSent(f).at(-1)).toBe(400), { timeout: 20_000 });
        expect(requested.filter(u => u.includes('.heights.bin'))).toHaveLength(1);
        expect(f.named('bufferData')).toHaveLength(sent);
        expect(youSent(f)[0]).toBe(10);
    });

    it('MAP-79: the player’s marker is edged brighter than anything the shaded ground draws', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(
            <MapPanel {...props({ gameState: state({ position: pos(20, 5, 15) }), yCoord: 5 })} />,
        );
        await settle();
        const edge = r.container.querySelector('.player-pin polygon')?.getAttribute('stroke') ?? '';
        /* the greys run from the lightest to the darkest through the middle one */
        for (const grey of [HEIGHT_LIGHT, HEIGHT_MID, HEIGHT_DARK]) {
            expect(contrast(edge, grey)).toBeGreaterThanOrEqual(3);
            expect(contrast(edge, grey)).toBeGreaterThan(contrast(HEIGHT_WALL, grey));
        }
    });

    it('with no player height, draws the SVG as it is', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(<MapPanel {...props({ gameState: state({ position: null }) })} />);
        await settle();
        expect(r.container.querySelector('canvas.map-heights-canvas')).toBeNull();
        expect(drawn(r.container)).toEqual(['M10 10L30 10L30 20Z', 'M50 50L60 60']);
    });

    it('with a height that is not a number (MAP-11), draws the SVG as it is', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(
            <MapPanel
                {...props({ gameState: state({ position: pos(1, NaN, 1) }), yCoord: NaN })}
            />,
        );
        await settle();
        expect(r.container.querySelector('canvas.map-heights-canvas')).toBeNull();
    });

    it('MAP-70: with another floor picked, it is relative to that floor’s own ground, not its range’s middle', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const one = oneLayerMap([]);
        const [layer] = one.layers;
        if (!layer) throw new Error('no layer');
        /* the top floor's range is open to +100000, as a game's top floor is */
        const mapConfig = {
            ...one,
            layers: [
                { ...layer, id: 'f1', name: 'f1', yRange: [0, 100] as [number, number] },
                { ...layer, id: 'f2', name: 'f2', yRange: [200, 100000] as [number, number] },
            ],
        };
        const withTwo = encodeHeights({
            triangles: [
                [10, 10, 5, 30, 10, 5, 30, 20, 5],
                [10, 10, 300, 30, 10, 300, 30, 20, 300],
            ],
            walls: [],
        });
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    url.includes('.heights.bin')
                        ? new Response(withTwo.slice().buffer)
                        : new Response(SVG),
                ),
            ),
        );
        const r = render(
            <MapPanel
                {...props({ mapConfig, gameState: state({ position: pos(20, 5, 15) }), yCoord: 5 })}
            />,
        );
        await settle();
        expect(youSent(f).at(-1)).toBe(5);
        r.click(r.button('f2'));
        /* the two floors share one drawing, so the shading glides to the picked one's ground */
        await vi.waitFor(() => expect(youSent(f).at(-1)).toBe(300), { timeout: 20_000 });
    });
});
