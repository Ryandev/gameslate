// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CellView, MapLayer } from '@mabelguide/sdk';
import { decodeHeights, encodeHeights } from '@mabelguide/sdk';
import { parseVectorFloorplan } from './floorplan.js';
import { groundShading, shownCells } from './height-shade.js';
import { device } from './heights-speed.js';
import { BaseMap } from './MapLayers.js';
import { fakeGl } from '../testing/fakeGl.js';
import { render } from '../testing/render.js';

/* a drawing as the sdk writes it: the ground, its walls (a wall drawn twice: faint with no role,
 * bright under walls), and a line of the plan's own */
const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-heights-reach="900">' +
    '<g data-ground=""><g fill="#131c2e" stroke="#38bdf8"><path d="M10 10L30 10L30 20Z"/></g></g>' +
    '<g data-walls=""><path stroke="#7dd3fc" fill="none" d="M10 10L30 10"/></g>' +
    '<g fill="none" stroke="#38bdf8"><path d="M50 50L60 60"/></g></svg>';
const plan = parseVectorFloorplan(SVG);
const heights = decodeHeights(
    encodeHeights({
        triangles: [[10, 10, 0, 30, 10, 0, 30, 20, 50]],
        walls: [[10, 10, 30, 10, 0, 9]],
    }),
);
const WALL = 'M10 10L30 10';
const OTHER = 'M50 50L60 60';

const hybrid = (you: number | null, hybridLines = true) => (
    <BaseMap
        kind="rendered"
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
        renderedUrl="maps/act1.webp"
        rawSvgUrl="maps/act1.svg"
        plan={plan}
        cellView={() => 'shown'}
        shading={you === null ? null : groundShading(plan, heights, you)}
        hybridLines={hybridLines}
        onCenterYLoaded={() => {}}
    />
);
const strokes = (c: HTMLElement) => [
    ...new Set([...c.querySelectorAll('.map-hybrid-lines [d]')].map(e => e.getAttribute('d'))),
];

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

describe('MAP-244: Hybrid shows the walls the Outline would at the player’s height (#560)', () => {
    it('MAP-244: draws the walls from the heights, not the plan’s walls strokes; other strokes stay', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { container } = render(hybrid(5));
        expect(strokes(container)).toEqual([OTHER]);
        expect(container.querySelector('canvas')).not.toBeNull();
        /* walls only: no ground triangles, one instanced strip each for the edge and the line */
        expect(f.named('drawArrays').filter(c => c[1] === 'TRIANGLES')).toHaveLength(0);
        expect(f.named('drawArraysInstanced')).toHaveLength(2);
    });

    it('MAP-244: the walls are a light line over a dark edge, as Hybrid’s other lines', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        render(hybrid(5));
        const tints = f.named('uniform4f').filter(c => c[1] === 'u_tint');
        expect(tints).toHaveLength(2);
        expect(tints[0]?.[5]).toBe(0.85);
        expect(tints[1]?.[5]).toBe(1);
        const half = f.named('uniform1f').filter(c => c[1] === 'u_half');
        expect(Number(half[0]?.[2])).toBeGreaterThan(Number(half[1]?.[2]));
    });

    it('MAP-244: the walls move with the player’s height, glided as the Outline’s are', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(hybrid(0));
        r.rerender(hybrid(300));
        frame(60);
        const sent = f.calls.filter(c => c[0] === 'uniform1f' && c[1] === 'u_you').map(c => c[2]);
        expect(sent.at(-1)).toBe(300);
        expect(new Set(sent).size).toBeGreaterThan(8);
        /* the map is not rebuilt: one canvas, the geometry sent once */
        expect(r.container.querySelectorAll('canvas')).toHaveLength(1);
        expect(f.named('bufferData')).toHaveLength(2);
    });
});

describe('MAP-245: where the Outline draws the SVG, Hybrid draws the walls strokes', () => {
    it('MAP-245: no WebGL2: the plan’s walls strokes, no canvas', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const { container } = render(hybrid(5));
        expect(strokes(container)).toEqual([WALL, OTHER]);
        expect(container.querySelector('canvas')).toBeNull();
    });

    it('MAP-245: no shading (no heights, no player height): the walls strokes', () => {
        const { container } = render(hybrid(null));
        expect(strokes(container)).toEqual([WALL, OTHER]);
        expect(container.querySelector('canvas')).toBeNull();
    });

    it('MAP-245: a lost graphics context gives the walls back to the strokes', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { container } = render(hybrid(5));
        act(() => {
            container
                .querySelector('canvas')
                ?.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        });
        expect(container.querySelector('canvas')).toBeNull();
        expect(strokes(container)).toEqual([WALL, OTHER]);
    });
});

/* two rooms, a wall each, in the plan's walls strokes and in the heights */
const ROOMS_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-heights-reach="900">' +
    '<g data-ground=""><path data-cell="a" fill="#131c2e" stroke="none" d="M10 10L30 10L30 20Z"/></g>' +
    '<g data-walls=""><path data-cell="a" stroke="#7dd3fc" fill="none" d="M10 10L30 10"/>' +
    '<path data-cell="b" stroke="#7dd3fc" fill="none" d="M10 50L30 50"/></g></svg>';
const rooms = parseVectorFloorplan(ROOMS_SVG);
const roomHeights = decodeHeights(
    encodeHeights({
        triangles: [[10, 10, 0, 30, 10, 0, 30, 20, 50]],
        walls: [
            [10, 10, 30, 10, 0, 9],
            [10, 50, 30, 50, 0, 9],
        ],
        triangleCells: ['a'],
        wallCells: ['a', 'b'],
    }),
);

describe('MAP-244, MAP-214: a room the spoiler level hides has no wall in Hybrid', () => {
    const inRooms = (cellView: CellView) => (
        <BaseMap
            kind="rendered"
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
            renderedUrl="maps/act1.webp"
            rawSvgUrl="maps/act1.svg"
            plan={rooms}
            cellView={cellView}
            shading={groundShading(rooms, roomHeights, 5, shownCells(roomHeights, cellView))}
            hybridLines
            onCenterYLoaded={() => {}}
        />
    );
    const wallMask = (f: ReturnType<typeof fakeGl>) =>
        f
            .named('bufferData')
            .map(c => c[2])
            .filter((d): d is Uint8Array => d instanceof Uint8Array)
            .map(d => Array.from(d))
            .at(-1);

    it.each(['masked', 'withheld'] as const)(
        'a %s room’s wall is not drawn, a shown one is',
        kept => {
            const f = fakeGl();
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
            render(inRooms(cell => (cell === 'b' ? kept : 'shown')));
            /* the card is told: a's wall drawn, b's not (the wall mask is uploaded after the corners') */
            expect(wallMask(f)).toEqual([1, 0]);
            render(inRooms(() => 'shown'));
            expect(wallMask(f)).toEqual([1, 1]);
        },
    );
});

describe('MAP-244, MAP-245: the walls follow what the Outline draws', () => {
    it('heights arriving after the map: the walls strokes first, then the card’s walls', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(hybrid(null));
        expect(strokes(r.container)).toEqual([WALL, OTHER]);
        r.rerender(hybrid(5));
        expect(strokes(r.container)).toEqual([OTHER]);
        expect(r.container.querySelector('canvas')).not.toBeNull();
    });

    it('Outline and back to Hybrid on a device that cannot: the walls strokes each time', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const r = render(hybrid(5));
        expect(strokes(r.container)).toEqual([WALL, OTHER]);
        r.rerender(hybrid(5, false));
        expect(r.container.querySelector('.map-hybrid-lines')).toBeNull();
        r.rerender(hybrid(5));
        expect(strokes(r.container)).toEqual([WALL, OTHER]);
        expect(r.container.querySelector('canvas')).toBeNull();
    });
});
