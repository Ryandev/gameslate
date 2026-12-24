// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    cellViewFor,
    decodeHeights,
    encodeHeights,
    type GameState,
    type MapLayer,
    type SpoilerLevel,
} from '@gameslate/sdk';
import { parseVectorFloorplan } from './floorplan.js';
import { groundShading, medianHeightWithin, shownCells, stableCells } from './height-shade.js';
import {
    GROUND_FRAGMENT_CELLS,
    GROUND_VERTEX_CELLS,
    WALL_FRAGMENT_CELLS,
    WALL_VERTEX_CELLS,
    createHeightsGl,
    drawHeights,
    uploadHeights,
    uploadShownCells,
} from './heights-gl.js';
import { device } from './heights-speed.js';
import { BaseMap } from './MapLayers.js';
import { fakeGl } from '../testing/fakeGl.js';
import { render } from '../testing/render.js';

/* Two rooms stacked: "hall" (explored) and "tower" (not), each a triangle on the same spot at its
 * own height, a wall each, and a triangle and a wall in no room. By hand, no game data. */
const heights = decodeHeights(
    encodeHeights({
        triangles: [
            [0, 0, 0, 10, 0, 0, 0, 10, 0],
            [0, 0, 100, 10, 0, 100, 0, 10, 100],
            [20, 0, 50, 30, 0, 50, 20, 10, 50],
        ],
        walls: [
            [0, 0, 5, 0, 0, 9],
            [0, 0, 5, 0, 100, 109],
        ],
        triangleCells: ['hall', 'tower', undefined],
        wallCells: ['hall', 'tower'],
    }),
);

const layer: Pick<MapLayer, 'exploredWhen'> = {
    exploredWhen: {
        hall: { bit: { set: 'castleMap', index: 0, mask: 0b11 } },
        tower: { bit: { set: 'castleMap', index: 1, mask: 0b11 } },
    },
};
const state = (flags: number[]): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'x',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    flagSets: { castleMap: flags },
});
const hallOnly = state([0b01, 0]);
const both = state([0b01, 0b10]);
const viewAt = (level: SpoilerLevel, s: GameState = hallOnly) => cellViewFor(layer, s, level);

describe('MAP-110: the cells shown, at each spoiler level', () => {
    it.each(['left', 'found'] as const)(
        'level %s draws the explored room and what names no room, not the other room',
        level => {
            /* slot 0 is no cell; hall is slot 1 and tower slot 2 */
            expect(Array.from(shownCells(heights, viewAt(level)) ?? [])).toEqual([1, 1, 0]);
        },
    );

    it('"Everything" draws every room', () => {
        expect(Array.from(shownCells(heights, viewAt('all')) ?? [])).toEqual([1, 1, 1]);
    });

    it('a room explored while the map is open is drawn from then on', () => {
        expect(Array.from(shownCells(heights, viewAt('found', both)) ?? [])).toEqual([1, 1, 1]);
    });

    it('a cell the layer names no condition for is drawn, as MAP-19 draws it', () => {
        const none = cellViewFor({}, hallOnly, 'found');
        expect(Array.from(shownCells(heights, none) ?? [])).toEqual([1, 1, 1]);
    });

    it('a file that names no cells has nothing to hide', () => {
        const plain = decodeHeights(encodeHeights({ triangles: [], walls: [] }));
        expect(shownCells(plain, viewAt('found'))).toBeNull();
    });

    it('the same rooms give the same bytes, so a poll opens nothing', () => {
        const first = shownCells(heights, viewAt('found'));
        expect(stableCells(first, shownCells(heights, viewAt('found')))).toBe(first);
        expect(stableCells(first, shownCells(heights, viewAt('found', both)))).not.toBe(first);
    });
});

describe('MAP-113: a picked floor takes its middle height from the ground shown', () => {
    const all = [-1000, 1000] as const;
    it('leaves out the ground of a room not shown', () => {
        const shown = shownCells(heights, viewAt('found'));
        /* hall (0) and the roomless triangle (50), not the tower's (100): their median is 25 */
        expect(medianHeightWithin(heights, all, shown)).toBe(25);
        expect(medianHeightWithin(heights, all, shownCells(heights, viewAt('all')))).toBe(50);
    });
});

describe('MAP-111: ground that names cells is shaded when the heights name them', () => {
    const SVG =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-heights-reach="900">' +
        '<g data-ground="" data-cell="tower"><g fill="#131c2e"><path d="M10 10L30 10L30 20Z"/></g></g>' +
        '<g data-walls="" data-cell="tower"><path stroke="#7dd3fc" fill="none" d="M10 10L30 10"/></g></svg>';
    const plan = parseVectorFloorplan(SVG);
    const plain = decodeHeights(encodeHeights({ triangles: [], walls: [] }));

    it('reads the plan as tagging its ground and walls', () => {
        expect(
            (plan?.shapes ?? []).filter(s => s.role !== undefined && s.cell === 'tower'),
        ).toHaveLength(2);
    });

    it('shades when the heights name cells', () => {
        expect(groundShading(plan, heights, 0, null)?.reach).toBe(900);
    });

    it('draws the flat SVG when the heights name none', () => {
        expect(groundShading(plan, plain, 0, null)).toBeNull();
    });
});

describe('MAP-110: the shaders leave out what is not shown, before the depth is written', () => {
    it('discards a triangle or wall whose byte is off, ahead of the colour and the depth', () => {
        const at = (src: string, text: string) => src.indexOf(text);
        const discard = at(GROUND_FRAGMENT_CELLS, 'if (v_on < 0.5) discard;');
        expect(discard).toBeGreaterThan(0);
        expect(discard).toBeLessThan(at(GROUND_FRAGMENT_CELLS, 'gl_FragDepth'));
        expect(at(WALL_FRAGMENT_CELLS, 'if (v_on < 0.5) discard;')).toBeGreaterThan(0);
        expect(GROUND_VERTEX_CELLS).toContain('v_on = a_on;');
        expect(WALL_VERTEX_CELLS).toContain('v_on = a_on;');
    });
});

describe('MAP-114: a room opening sends the mask, never the geometry', () => {
    const geometry = (f: ReturnType<typeof fakeGl>) =>
        f.named('bufferData').filter(c => c[2] instanceof Float32Array);
    const masks = (f: ReturnType<typeof fakeGl>) =>
        f.named('bufferData').filter(c => c[2] instanceof Uint8Array);
    const setUp = () => {
        const f = fakeGl();
        const st = createHeightsGl(f.canvas);
        if (!st) throw new Error('no gl');
        expect(uploadHeights(st, heights)).toBe(true);
        return { f, st };
    };

    it('sends a byte a corner and a byte a wall, 0 for a room not shown', () => {
        const { f, st } = setUp();
        uploadShownCells(st, heights, shownCells(heights, viewAt('found')) ?? new Uint8Array());
        const [corners, walls] = masks(f).map(c => Array.from(c[2] as Uint8Array));
        expect(corners).toEqual([1, 1, 1, 0, 0, 0, 1, 1, 1]);
        expect(walls).toEqual([1, 0]);
    });

    it('a new room is two small buffers and no geometry', () => {
        const { f, st } = setUp();
        uploadShownCells(st, heights, shownCells(heights, viewAt('found')) ?? new Uint8Array());
        const sent = geometry(f).length;
        uploadShownCells(
            st,
            heights,
            shownCells(heights, viewAt('found', both)) ?? new Uint8Array(),
        );
        expect(geometry(f)).toHaveLength(sent);
        expect(Array.from(masks(f)[2]?.[2] as Uint8Array)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
    });

    it('draws with the cell programs, the mask read as an attribute of each corner and wall', () => {
        const { f, st } = setUp();
        uploadShownCells(st, heights, shownCells(heights, viewAt('found')) ?? new Uint8Array());
        drawHeights(st, f.canvas, {
            you: 0,
            reach: 900,
            part: { x: 0, y: 0, w: 100, h: 100 },
            pxW: 10,
            pxH: 10,
            pxPerCss: 1,
        });
        expect(f.named('getAttribLocation').filter(c => c[2] === 'a_on')).toHaveLength(2);
        const pointers = f.named('vertexAttribPointer').filter(c => c[2] === 1);
        expect(pointers.map(c => c[3])).toEqual(['UNSIGNED_BYTE', 'UNSIGNED_BYTE']);
    });
});

describe('MAP-110, MAP-112: the map with a hidden room', () => {
    const SVG =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-heights-reach="900">' +
        '<g data-ground="" data-cell="tower"><g fill="#131c2e"><path d="M10 10L30 10L30 20Z"/></g></g>' +
        '<g data-ground="" data-cell="hall"><g fill="#131c2e"><path d="M40 40L60 40L60 60Z"/></g></g></svg>';
    const plan = parseVectorFloorplan(SVG);
    const TOWER = 'M10 10L30 10L30 20Z';
    const HALL = 'M40 40L60 40L60 60Z';

    let asked: Map<number, () => void>;
    let nextFrame = 0;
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
    const frame = () =>
        act(() => {
            const now = [...asked.values()];
            asked.clear();
            now.forEach(cb => cb());
        });

    const map = (level: SpoilerLevel, s: GameState) => {
        const cellView = viewAt(level, s);
        return (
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
                cellView={cellView}
                shading={groundShading(plan, heights, 0, shownCells(heights, cellView))}
                onCenterYLoaded={() => {}}
            />
        );
    };
    const fogged = (c: HTMLElement) =>
        [...c.querySelectorAll('.map-unexplored [d]')].map(e => e.getAttribute('d'));

    it('MAP-112: fogs the masked room (its ground shape too) at "What is left"', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { container } = render(map('left', hallOnly));
        frame();
        expect(container.querySelector('canvas')).not.toBeNull();
        expect(fogged(container)).toEqual([TOWER]);
        expect(HALL).not.toBe(TOWER);
    });

    it('MAP-110: at "Only what I have found" nothing is fogged and the room is not drawn', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { container } = render(map('found', hallOnly));
        frame();
        expect(fogged(container)).toEqual([]);
        const mask = f.named('bufferData').find(c => c[2] instanceof Uint8Array);
        expect(Array.from((mask?.[2] as Uint8Array | undefined) ?? [])).toEqual([
            1, 1, 1, 0, 0, 0, 1, 1, 1,
        ]);
    });

    it('MAP-114: a room explored while the map is open sends its mask and no geometry', () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const { rerender, container } = render(map('found', hallOnly));
        frame();
        const geometry = () => f.named('bufferData').filter(c => c[2] instanceof Float32Array);
        const sent = geometry().length;
        rerender(map('found', both));
        frame();
        expect(geometry()).toHaveLength(sent);
        const masks = f.named('bufferData').filter(c => c[2] instanceof Uint8Array);
        expect(Array.from(masks[2]?.[2] as Uint8Array)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
        expect(fogged(container)).toEqual([]);
    });
});
