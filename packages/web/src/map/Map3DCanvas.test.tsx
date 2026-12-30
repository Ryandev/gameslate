// @vitest-environment jsdom
import { act, cloneElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cellViewFor, meshWithCells, type GameState, type MapLayer } from '@mabelguide/sdk';
import { Map3DCanvas } from './Map3DCanvas.js';
import { meshBuffers, type ParsedMeshData } from './mesh-gl.js';
import type * as MeshGl from './mesh-gl.js';
import { fakeGl } from '../testing/fakeGl.js';
import { render } from '../testing/render.js';

const h = vi.hoisted(() => ({ load: vi.fn<() => Promise<ParsedMeshData | null>>() }));
vi.mock('./mesh-gl.js', async importActual => ({
    ...(await importActual<typeof MeshGl>()),
    loadMeshAndAtlas: h.load,
}));

/* two triangles, 6 vertices, one in each of two cells */
function twoCellMesh(): ParsedMeshData {
    const count = 6;
    const bytes = new Uint8Array(32 + count * 36);
    bytes.set([...'GS3D'].map(c => c.charCodeAt(0)));
    const view = new DataView(bytes.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, count, true);
    view.setUint32(12, 0, true);
    return {
        ...meshBuffers(meshWithCells(bytes, ['hall', 'tower'])),
        atlasBitmap: { naturalWidth: 8, naturalHeight: 8 } as HTMLImageElement,
    };
}

const layer = {
    id: 'f1',
    affine: [1, 0, 0, 0, 1, 0],
    exploredWhen: {
        hall: { bit: { set: 'castleMap', index: 0, mask: 0b11 } },
        tower: { bit: { set: 'castleMap', index: 1, mask: 0b11 } },
    },
} as unknown as MapLayer;
const state = (tower: number): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'x',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    flagSets: { castleMap: [1, tower] },
});

const canvasOf = (cellView: ReturnType<typeof cellViewFor>) => (
    <Map3DCanvas
        gameId="game"
        layer={layer}
        vbW={100}
        vbH={100}
        angles={{ yawDeg: 0, pitchDeg: 45 }}
        pivotY={0}
        cellView={cellView}
    />
);
const settle = () => act(() => new Promise<void>(done => setTimeout(done, 20)));

beforeEach(() => h.load.mockResolvedValue(twoCellMesh()));
afterEach(() => vi.restoreAllMocks());

describe('MAP-96: when a cell becomes explored its triangles are drawn at once', () => {
    it('uploads the mesh again, with the cell’s triangles, when the cell view changes', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(canvasOf(cellViewFor(layer, state(0), 'found')));
        await settle();
        /* the index buffer's size per upload: 3 indices of the hall's triangle, 2 bytes each */
        const sizes = () =>
            f
                .named('bufferData')
                .filter(c => c[1] === 'ELEMENT_ARRAY_BUFFER')
                .map(c => (c[2] as ArrayBufferView).byteLength);
        expect(sizes()).toEqual([6]);

        /* the same view again: nothing to upload */
        r.rerender(canvasOf(cellViewFor(layer, state(0), 'found')));
        await settle();
        expect(sizes()).toEqual([6]);

        /* the tower is explored: its triangle is uploaded with the hall's */
        r.rerender(canvasOf(cellViewFor(layer, state(1), 'found')));
        await settle();
        expect(sizes()).toEqual([6, 12]);
        expect(h.load).toHaveBeenCalledTimes(1);
    });
});

describe('MAP-587: a graphics context the device takes back', () => {
    const shown = cellViewFor(layer, state(1), 'found');
    /* past the moment waited between canvases (500 ms), and the mesh drawn on it */
    const newCanvas = () => act(() => new Promise<void>(done => setTimeout(done, 700)));
    const drawn = (f: ReturnType<typeof fakeGl>) => f.named('drawElements').length;

    it('draws the mesh again on a new canvas when the context is lost', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(canvasOf(shown));
        await settle();
        const old = r.container.querySelector('canvas');
        const before = drawn(f);
        expect(before).toBeGreaterThan(0);
        act(() => void old?.dispatchEvent(new Event('webglcontextlost')));
        await newCanvas();
        expect(r.container.querySelector('canvas')).not.toBe(old);
        expect(drawn(f)).toBeGreaterThan(before);
    });

    it('waits for the page to be seen again before it makes the new one', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        const r = render(canvasOf(shown));
        await settle();
        const old = r.container.querySelector('canvas');
        act(() => void old?.dispatchEvent(new Event('webglcontextlost')));
        await newCanvas();
        expect(r.container.querySelector('canvas')).toBe(old);
        seen.mockReturnValue('visible');
        act(() => void document.dispatchEvent(new Event('visibilitychange')));
        await newCanvas();
        expect(r.container.querySelector('canvas')).not.toBe(old);
    });

    it('says so when the device gives no context at all', async () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const onNoGraphics = vi.fn();
        render(cloneElement(canvasOf(shown), { onNoGraphics }));
        await settle();
        expect(onNoGraphics).toHaveBeenCalledTimes(1);
        expect(onNoGraphics).toHaveBeenCalledWith('no-context');
    });

    it('stops after three losses in a short time, and says so instead of making canvases for ever', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const onNoGraphics = vi.fn();
        const r = render(cloneElement(canvasOf(shown), { onNoGraphics }));
        await settle();
        const lose = async () => {
            const old = r.container.querySelector('canvas');
            act(() => void old?.dispatchEvent(new Event('webglcontextlost')));
            await newCanvas();
            return r.container.querySelector('canvas') !== old;
        };
        expect([await lose(), await lose()]).toEqual([true, true]);
        expect(onNoGraphics).not.toHaveBeenCalled();
        expect(await lose()).toBe(false);
        expect(onNoGraphics.mock.calls).toEqual([['contexts-lost']]);
    });

    it('losses far apart are each drawn again', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const clock = vi.spyOn(performance, 'now');
        const onNoGraphics = vi.fn();
        const r = render(cloneElement(canvasOf(shown), { onNoGraphics }));
        await settle();
        for (let n = 1; n <= 4; n++) {
            clock.mockReturnValue(n * 60_000);
            const old = r.container.querySelector('canvas');
            act(() => void old?.dispatchEvent(new Event('webglcontextlost')));
            await newCanvas();
            expect(r.container.querySelector('canvas')).not.toBe(old);
        }
        expect(onNoGraphics).not.toHaveBeenCalled();
    });
});

describe('MAP-600: a device that refuses the picture says so instead of a blank canvas', () => {
    const shown = cellViewFor(layer, state(1), 'found');
    it.each([
        ['no-shader', { compiles: false }],
        ['upload-refused', { refusesPicture: true }],
        ['gl-error', { error: 1285 }],
    ] as const)('%s', async (why, fault) => {
        const f = fakeGl(fault);
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const onNoGraphics = vi.fn();
        render(cloneElement(canvasOf(shown), { onNoGraphics }));
        await settle();
        expect(onNoGraphics.mock.calls).toEqual([[why]]);
    });

    it('a card with nothing wrong is asked once a load and says nothing', async () => {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const onNoGraphics = vi.fn();
        render(cloneElement(canvasOf(shown), { onNoGraphics }));
        await settle();
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(onNoGraphics).not.toHaveBeenCalled();
        expect(f.named('getError')).toHaveLength(1);
    });
});

describe('MAP-599: a drawn frame that may be gone is drawn again', () => {
    const shown = cellViewFor(layer, state(1), 'found');
    let resized: () => void = () => undefined;
    beforeEach(() => {
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(changed: () => void) {
                    resized = changed;
                }
                observe() {}
                disconnect() {}
            },
        );
    });
    afterEach(() => vi.unstubAllGlobals());
    async function drawnCanvas() {
        const f = fakeGl();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(f.gl as never);
        const r = render(canvasOf(shown));
        await settle();
        return { r, draws: () => f.named('drawElements').length };
    }
    const frame = (ms = 40) => act(() => new Promise<void>(done => setTimeout(done, ms)));

    it('on the frame after a load', async () => {
        const { draws } = await drawnCanvas();
        await frame();
        expect(draws()).toBe(2);
    });

    it('when the page is seen again, and not when it is hidden', async () => {
        const { draws } = await drawnCanvas();
        await frame();
        const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        await frame();
        expect(draws()).toBe(2);
        seen.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pageshow'));
        await frame();
        expect(draws()).toBe(3);
    });

    it('once the size has settled, not at each step of a pinch', async () => {
        const { draws } = await drawnCanvas();
        await frame();
        for (let i = 0; i < 5; i++) resized();
        expect(draws()).toBe(2);
        await frame(400);
        expect(draws()).toBe(3);
    });

    it('never after the Map has gone', async () => {
        const { r, draws } = await drawnCanvas();
        await frame();
        resized();
        r.unmount();
        document.dispatchEvent(new Event('visibilitychange'));
        await frame(400);
        expect(draws()).toBe(2);
    });
});
