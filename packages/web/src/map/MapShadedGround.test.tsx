// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@gameslate/sdk';
import { decodeHeights, encodeHeights } from '@gameslate/sdk';
import { parseVectorFloorplan } from './floorplan.js';
import { groundShading } from './height-shade.js';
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

const base = (you: number | null) => (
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
        shading={you === null ? null : groundShading(plan, heights, you)}
        onCenterYLoaded={() => {}}
    />
);
const drawn = (c: HTMLElement) =>
    [...c.querySelectorAll('svg.map-vector-svg [d]')].map(e => e.getAttribute('d'));
const WATER = 'M0 0L9 0L9 9Z';
const GROUND = 'M10 10L30 10L30 20Z';
const WALL = 'M10 10L30 10';
const EDGE = 'M50 50L60 60';

afterEach(() => vi.restoreAllMocks());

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
        r.rerender(base(50));
        r.rerender(base(300));
        expect(f.named('bufferData')).toHaveLength(sent);
        expect(f.named('drawArrays').length).toBeGreaterThan(draws);
        const heightsSent = f.calls
            .filter(c => c[0] === 'uniform1f' && c[1] === 'u_you')
            .map(c => c[2]);
        expect(heightsSent).toContain(0);
        expect(heightsSent).toContain(50);
        expect(heightsSent.at(-1)).toBe(300);
        /* the map itself is the same element, not rebuilt */
        expect(r.container.querySelectorAll('canvas')).toHaveLength(1);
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

    describe('when the map is resized (zoom)', () => {
        let resized: () => void = () => {};
        let frames: Array<() => void> = [];
        let watched: Element[] = [];
        beforeEach(() => {
            class Watcher {
                constructor(cb: () => void) {
                    resized = cb;
                }
                observe(el: Element) {
                    watched.push(el);
                }
                disconnect() {}
            }
            vi.stubGlobal('ResizeObserver', Watcher);
            vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
            vi.stubGlobal('cancelAnimationFrame', () => {});
            frames = [];
            watched = [];
        });
        afterEach(() => vi.unstubAllGlobals());

        it('MAP-67: redraws, at most once a frame, sending no geometry', () => {
            const f = fakeGl();
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
            const { container } = render(base(12));
            expect(watched).toEqual([container.querySelector('canvas')]);
            const draws = f.named('drawArrays').length;
            const sent = f.named('bufferData').length;
            act(() => {
                resized();
                resized();
                resized();
            });
            expect(frames).toHaveLength(1);
            act(() => frames.forEach(cb => cb()));
            expect(f.named('drawArrays').length).toBe(draws + 2);
            expect(f.named('bufferData')).toHaveLength(sent);
        });
    });
});
