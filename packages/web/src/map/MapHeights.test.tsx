// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeHeights } from '@gameslate/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { fakeGl } from '../testing/fakeGl.js';
import { render } from '../testing/render.js';
import { pos, state } from '../testing/fixtures.js';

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
const drawn = (c: HTMLElement) =>
    [...c.querySelectorAll('svg.map-vector-svg [d]')].map(e => e.getAttribute('d'));

describe('MAP-62, MAP-67: the map’s ground is relative to the player', () => {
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
        await settle();
        expect(requested.filter(u => u.includes('.heights.bin'))).toHaveLength(1);
        expect(f.named('bufferData')).toHaveLength(sent);
        const heights = f.calls
            .filter(c => c[0] === 'uniform1f' && c[1] === 'u_you')
            .map(c => c[2]);
        expect(heights).toContain(10);
        expect(heights.at(-1)).toBe(400);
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
});
