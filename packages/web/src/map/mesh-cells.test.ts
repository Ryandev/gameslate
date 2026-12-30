import { describe, expect, it, vi } from 'vitest';
import { cellViewFor, meshWithCells, type GameState } from '@mabelguide/sdk';
import { meshBuffers, meshDrawn, meshDrawnKey, type ParsedMeshData } from './mesh-gl.js';

/* A mesh by hand, no game data: three opaque triangles and one translucent, 12 vertices. */
function handMesh(): Uint8Array {
    const count = 12;
    const out = new Uint8Array(32 + count * 36);
    out.set([...'GS3D'].map(c => c.charCodeAt(0)));
    const view = new DataView(out.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, 9, true);
    view.setUint32(12, 3, true);
    for (let i = 0; i < count; i++) out.set(new Uint8Array(36).fill(i + 1), 32 + i * 36);
    return out;
}

const atlasBitmap = { naturalWidth: 8, naturalHeight: 8 } as HTMLImageElement;
const withCells = (cells: (string | undefined)[]): ParsedMeshData => ({
    ...meshBuffers(meshWithCells(handMesh(), cells)),
    atlasBitmap,
});

/* the layer names two cells; the game's map memory says "hall" is explored and "tower" is not */
const layer = {
    exploredWhen: {
        hall: { bit: { set: 'castleMap', index: 0, mask: 0b11 } },
        tower: { bit: { set: 'castleMap', index: 1, mask: 0b11 } },
    },
};
const state = (flagSets?: GameState['flagSets']): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'x',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    ...(flagSets ? { flagSets } : {}),
});
const read = state({ castleMap: [0b01, 0] });

/** the triangles still drawn, as the indices of each in the order drawn */
const drawn = (m: ParsedMeshData) => Array.from(m.indices ?? []);

describe('MAP-96: the 3D map draws the explored cells of a version 3 mesh', () => {
    /* triangles 0..2 opaque, 3 translucent */
    const mesh = withCells(['hall', 'tower', undefined, 'tower']);
    const all = drawn(mesh);

    it('level 2 and 1 leave out the triangles of a cell not explored, opaque and translucent', () => {
        for (const level of ['left', 'found'] as const) {
            const m = meshDrawn(mesh, cellViewFor(layer, read, level));
            expect([m.opaqueVerts, m.xluVerts]).toEqual([6, 0]);
            expect(drawn(m)).toEqual([...all.slice(0, 3), ...all.slice(6, 9)]);
        }
    });

    it('"Everything" draws every triangle', () => {
        const m = meshDrawn(mesh, cellViewFor(layer, read, 'all'));
        expect(drawn(m)).toEqual(all);
        expect([m.opaqueVerts, m.xluVerts]).toEqual([9, 3]);
    });

    it('a triangle with no cell, or in a cell the layer names no condition for, is drawn', () => {
        const m = meshDrawn(
            withCells(['cellar', undefined, 'tower', 'cellar']),
            cellViewFor(layer, read, 'found'),
        );
        expect([m.opaqueVerts, m.xluVerts]).toEqual([6, 3]);
    });

    it('a cell whose state is not read is drawn: unknown is neither hidden nor explored', () => {
        const m = meshDrawn(mesh, cellViewFor(layer, state(), 'found'));
        expect(drawn(m)).toEqual(all);
        const noState = meshDrawn(mesh, cellViewFor(layer, null, 'found'));
        expect(drawn(noState)).toEqual(all);
    });

    it('a cell that becomes explored is drawn at once, and the drawn key says so', () => {
        const before = cellViewFor(layer, read, 'found');
        const after = cellViewFor(layer, state({ castleMap: [0b01, 0b01] }), 'found');
        expect(meshDrawnKey(mesh, before)).not.toBe(meshDrawnKey(mesh, after));
        expect(drawn(meshDrawn(mesh, after))).toEqual(all);
        expect(meshDrawnKey(mesh, before)).toBe(meshDrawnKey(mesh, before));
    });

    it('the drawn key asks the view once per distinct cell, not once per triangle', () => {
        const crowded = withCells(['hall', 'hall', 'tower', 'hall']);
        const view = vi.fn(cellViewFor(layer, read, 'found'));
        meshDrawnKey(crowded, view);
        meshDrawnKey(crowded, view);
        expect(view).toHaveBeenCalledTimes(4);
        expect(view.mock.calls.map(([cell]) => cell)).toEqual(['hall', 'tower', 'hall', 'tower']);
    });

    it('a changed cell state still changes the key of a crowded mesh', () => {
        const crowded = withCells(['hall', 'hall', 'tower', 'hall']);
        const key = (s: GameState) => meshDrawnKey(crowded, cellViewFor(layer, s, 'found'));
        expect(key(read)).not.toBe(key(state({ castleMap: [0b01, 0b01] })));
        expect(key(read)).toBe(key(state({ castleMap: [0b01, 0] })));
    });

    it('a mesh that names no cells is drawn whole as it is', () => {
        const plain: ParsedMeshData = { ...meshBuffers(handMesh()), atlasBitmap };
        expect(meshDrawn(plain, cellViewFor(layer, read, 'found'))).toBe(plain);
    });
});
