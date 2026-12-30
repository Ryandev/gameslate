// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { decodeHeights, encodeHeights } from '@mabelguide/sdk';
import { parseVectorFloorplan } from './floorplan.js';
import { groundShading } from './height-shade.js';
import { device } from './heights-speed.js';
import { BaseMap } from './MapLayers.js';
import { fakeGl } from '../testing/fakeGl.js';
import { render } from '../testing/render.js';

/* a drawing as the sdk writes it: water, the ground and its walls (MAP-76) */
const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-heights-reach="900">' +
    '<g fill="#0a192f" stroke="none"><path d="M0 0L9 0L9 9Z"/></g>' +
    '<g data-ground=""><g fill="#131c2e" stroke="none"><path d="M10 10L30 10L30 20Z"/></g></g>' +
    '<g data-walls=""><path stroke="#7dd3fc" fill="none" d="M10 10L30 10"/></g>' +
    '<g fill="none" stroke="#38bdf8"><path d="M50 50L60 60"/></g></svg>';
const plan = parseVectorFloorplan(SVG);
const heights = decodeHeights(
    encodeHeights({
        triangles: [[10, 10, 0, 30, 10, 0, 30, 20, 50]],
        walls: [[10, 10, 30, 10, 0, 9]],
    }),
);

const base = (you: number | null, ground = heights) => (
    <BaseMap
        kind="vector"
        view={{
            layer: { id: 'act1', name: 'Act 1' } as unknown as MapLayer,
            vbW: 100,
            vbH: 100,
            angles: { yawDeg: 0, pitchDeg: 90 },
        }}
        gameId="game"
        assetRev=""
        imageExt="webp"
        tilted={false}
        renderedUrl={null}
        rawSvgUrl="maps/act1.svg"
        plan={plan}
        cellView={() => 'shown'}
        shading={you === null ? null : groundShading(plan, ground, you)}
        onCenterYLoaded={() => {}}
    />
);
const drawn = (c: HTMLElement) =>
    [...c.querySelectorAll('svg.map-vector-svg [d]')].map(e => e.getAttribute('d'));
const WATER = 'M0 0L9 0L9 9Z';
const GROUND = 'M10 10L30 10L30 20Z';
const WALL = 'M10 10L30 10';
const EDGE = 'M50 50L60 60';

/* the frames asked for, run by hand: the map's own loop draws at most once in each */
let asked: Map<number, () => void>;
let nextFrame = 0;
const frame = (n = 1) =>
    act(() => {
        for (let i = 0; i < n; i++) {
            const now = [...asked.values()];
            asked.clear();
            now.forEach(cb => cb());
        }
    });
beforeEach(() => {
    asked = new Map();
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
        asked.set(++nextFrame, cb);
        return nextFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => asked.delete(id));
});
afterEach(() => {
    device.tooSlow = false;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
/* enough frames for the shading to come to rest */
const RESTED = 60;
const heightsSent = (f: ReturnType<typeof fakeGl>) =>
    f.calls.filter(c => c[0] === 'uniform1f' && c[1] === 'u_you').map(c => Number(c[2]));

describe('the ground shaded by height (#291)', () => {
    it('MAP-71: replaces only the ground and walls layers: what is listed before them stays under, the rest over', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { container } = render(base(12));
        expect(drawn(container)).toEqual([WATER, EDGE]);
        /* bottom to top: the SVG with the water, the canvas, the SVG with the edge */
        const stack = [...container.children].map(el =>
            el.tagName === 'CANVAS'
                ? 'canvas'
                : [...el.querySelectorAll('[d]')].map(e => e.getAttribute('d')),
        );
        expect(stack).toEqual([[WATER], 'canvas', [EDGE]]);
    });

    it('MAP-71: the SVG over the canvas is positioned over it, the one under is not', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { container } = render(base(12));
        const [under, , over] = [...container.children] as HTMLElement[];
        expect(under?.style.position).toBe('');
        expect(over?.style.position).toBe('absolute');
    });

    it('MAP-67: climbing redraws with the new height and sends no geometry', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(base(0));
        const sent = f.named('bufferData').length;
        expect(sent).toBe(2);
        const draws = f.named('drawArrays').length;
        for (const you of [50, 300]) {
            r.rerender(base(you));
            frame(RESTED);
            expect(heightsSent(f).at(-1)).toBe(you);
        }
        expect(heightsSent(f)[0]).toBe(0);
        expect(f.named('bufferData')).toHaveLength(sent);
        expect(f.named('drawArrays').length).toBeGreaterThan(draws);
        /* at rest, a frame draws nothing */
        const rested = f.named('drawArrays').length;
        frame(5);
        expect(f.named('drawArrays')).toHaveLength(rested);
        /* the map itself is the same element, not rebuilt */
        expect(r.container.querySelectorAll('canvas')).toHaveLength(1);
    });

    it('MAP-90: a new height is glided to over frames, not jumped to; another drawing starts at it', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(base(0));
        r.rerender(base(300));
        frame(RESTED);
        const way = [...new Set(heightsSent(f))];
        expect(way.length).toBeGreaterThan(8);
        expect(way).toEqual([...way].sort((a, b) => a - b));
        const other = { ...heights, triangles: heights.triangles.slice() };
        r.rerender(base(-500, other));
        frame();
        expect(heightsSent(f).slice(-2)).toEqual([-500, -500]);
        expect(f.named('bufferData')).toHaveLength(4);
    });

    it('MAP-72: with no WebGL2, draws the SVG whole, ground and walls too', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const { container } = render(base(12));
        expect(drawn(container)).toEqual([WATER, GROUND, WALL, EDGE]);
        expect(container.querySelector('canvas')).toBeNull();
    });

    it('MAP-72, MAP-70: with no shading (no heights, no player), draws the SVG as it is', () => {
        const { container } = render(base(null));
        expect(drawn(container)).toEqual([WATER, GROUND, WALL, EDGE]);
        expect(container.querySelector('canvas')).toBeNull();
    });

    it('MAP-72: a lost graphics context gives the ground back to the SVG', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { container } = render(base(12));
        const canvas = container.querySelector('canvas');
        expect(canvas).not.toBeNull();
        act(() => {
            canvas?.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        });
        expect(container.querySelector('canvas')).toBeNull();
        expect(drawn(container)).toEqual([WATER, GROUND, WALL, EDGE]);
    });

    it('MAP-92: on a device that takes too long to draw, goes back to the whole SVG', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        /* a draw takes 100 ms: the clock is read before and after it */
        let now = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => (now += 100));
        const r = render(base(0));
        expect(r.container.querySelector('canvas')).not.toBeNull();
        r.rerender(base(300));
        frame(RESTED);
        expect(f.named('drawArrays')).toHaveLength(12);
        expect(r.container.querySelector('canvas')).toBeNull();
        expect(drawn(r.container)).toEqual([WATER, GROUND, WALL, EDGE]);
        /* and the next floor's map doesn't try again */
        expect(render(base(0)).container.querySelector('canvas')).toBeNull();
        expect(f.named('drawArrays')).toHaveLength(12);
    });

    it('MAP-102: a change of pixel density redraws at the new density, once, sending no geometry', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        vi.stubGlobal('devicePixelRatio', 1);
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
            new DOMRect(0, 0, 100, 100),
        );
        const { container } = render(base(12));
        const canvas = container.querySelector('canvas');
        const wide = canvas?.width ?? 0;
        expect(wide).toBe(100);
        frame(RESTED);
        const draws = f.named('drawArrays').length;
        const sent = f.named('bufferData').length;
        vi.stubGlobal('devicePixelRatio', 2);
        frame();
        expect(f.named('drawArrays')).toHaveLength(draws + 1);
        expect(canvas?.width).toBe(wide * 2);
        expect(f.named('bufferData')).toHaveLength(sent);
        /* at rest again */
        frame(3);
        expect(f.named('drawArrays')).toHaveLength(draws + 1);
    });

    describe('seen through the stage', () => {
        /* the map's box and the stage's, as laid out */
        let map = new DOMRect(0, 0, 0, 0);
        beforeEach(() => {
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
                this: Element,
            ) {
                return this.className === 'map-stage' ? new DOMRect(0, 0, 100, 100) : map;
            });
        });
        const start = () => {
            const f = fakeGl();
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
            /* the viewport is the canvas's parent */
            const r = render(
                <div className="map-stage">
                    <div>{base(12)}</div>
                </div>,
            );
            return { f, r, canvas: r.container.querySelector('canvas') };
        };

        it('MAP-91, MAP-67: a zoom redraws the part shown, once a frame, sending no geometry', () => {
            map = new DOMRect(0, 0, 100, 100);
            const { f, canvas } = start();
            expect([canvas?.width, canvas?.height]).toEqual([100, 100]);
            const draws = f.named('drawArrays').length;
            const sent = f.named('bufferData').length;
            map = new DOMRect(-100, -200, 400, 400);
            frame();
            expect(f.named('drawArrays')).toHaveLength(draws + 1);
            expect(f.named('bufferData')).toHaveLength(sent);
            /* a quarter of the map and a quarter of the stage round it, where it belongs on it */
            expect([canvas?.width, canvas?.height]).toEqual([150, 150]);
            expect(canvas?.style.left).toBe('18.75%');
            expect(canvas?.style.top).toBe('43.75%');
            expect(canvas?.style.width).toBe('37.5%');
        });

        it('MAP-91: a pan within the room round it draws nothing', () => {
            map = new DOMRect(-100, -200, 400, 400);
            const { f } = start();
            const draws = f.named('drawArrays').length;
            map = new DOMRect(-110, -190, 400, 400);
            frame(3);
            expect(f.named('drawArrays')).toHaveLength(draws);
            map = new DOMRect(-140, -190, 400, 400);
            frame(3);
            expect(f.named('drawArrays')).toHaveLength(draws + 1);
        });
    });
});
