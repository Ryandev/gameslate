// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cellViewFor, meshWithCells, type GameState, type MapLayer } from '@gameslate/sdk';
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
