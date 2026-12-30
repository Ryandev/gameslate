import { describe, expect, it } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { findFlatSheet } from './flat-sheet.js';
import { pieceTransform } from './MapFlatSheet.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';
import { meshBuffers, type ParsedMeshData } from './mesh-gl.js';
import { PAPER, sheetMesh, type TestPiece } from '../testing/sheetMesh.js';

const loaded = (bytes: Uint8Array): ParsedMeshData => ({
    ...meshBuffers(bytes),
    atlasBitmap: {
        src: '/local-assets/g/meshes/s.webp',
        naturalWidth: 200,
        naturalHeight: 170,
    } as HTMLImageElement,
});
const sheetOf = (pieces: readonly TestPiece[]) => findFlatSheet(loaded(sheetMesh(pieces)));
const paper: TestPiece = { at: [0, 0, 200, 150], tile: [0, 0, 200, 150] };

describe('MAP-598: a mesh that is only a picture lying flat', () => {
    it('is read as the picture’s rectangles, bottom to top, each with its cell', () => {
        const mesh = loaded(sheetMesh([...PAPER].reverse()));
        const sheet = findFlatSheet(mesh);
        expect(sheet?.pieces.map(p => [p.cell, p.y])).toEqual([
            ['paper', 0],
            ['later', 1],
            ['cross', 1],
        ]);
        expect(sheet?.pieces[2]).toMatchObject({
            tile: [0, 150, 20, 20],
            corner: [30, 30],
            across: [20, 0],
            down: [0, 20],
        });
        expect(sheet).toMatchObject({ pictureW: 200, pictureH: 170 });
        /* read once per mesh: the same answer while the Map is drawn again */
        expect(findFlatSheet(mesh)).toBe(sheet);
    });

    it.each<[string, TestPiece[]]>([
        ['a wall or a step up', [paper, { ...paper, y: 30 }]],
        ['a texture repeated over a floor', [{ ...paper, repeat: 4 }]],
        ['a tinted floor', [{ ...paper, colour: 0xff_80_80_80 }]],
        ['more pieces than a drawing has', Array.from({ length: 401 }, () => paper)],
        ['nothing at all', []],
    ])('is not %s', (_what, pieces) => {
        expect(sheetOf(pieces)).toBeNull();
    });

    it('is not triangles that leave a gap between them', () => {
        const mesh = loaded(sheetMesh([paper]));
        const { indices } = mesh;
        expect(findFlatSheet(mesh)).not.toBeNull();
        if (!indices) throw new Error('the made-up sheet has indices');
        const twice = new Uint16Array([...indices.slice(0, 3), ...indices.slice(0, 3)]);
        expect(findFlatSheet({ ...mesh, indices: twice })).toBeNull();
    });
});

describe('MAP-598: a flat picture lies where the pins are, however the Map is tilted', () => {
    const layer = { affine: [2, 0, 5, 0, 3, 7] } as unknown as MapLayer;
    it.each([
        [0, 90],
        [30, 90],
        [0, 45],
        [-120, 30],
    ])('turned %d, tilted to %d', (yawDeg, pitchDeg) => {
        const view: MapView3D = {
            layer,
            vbW: 400,
            vbH: 300,
            angles: { yawDeg, pitchDeg },
            pivotY: 0.5,
        };
        const piece = sheetOf(PAPER)?.pieces[1];
        if (!piece) throw new Error('no piece');
        const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = (
            pieceTransform(piece, view).match(/-?[\d.]+/g) ?? []
        ).map(Number);
        /* its far corner, 20 pixels along and down: world (50, 1, 50) */
        const pin = projectWorldToMap3D(view, { x: 50, y: 1, z: 50 });
        expect(a * 20 + c * 20 + e).toBeCloseTo(pin.u, 2);
        expect(b * 20 + d * 20 + f).toBeCloseTo(pin.v, 2);
    });
});
