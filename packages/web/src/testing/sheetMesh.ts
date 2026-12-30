import { GS3D_VERTEX_BYTES, meshWithCells } from '@mabelguide/sdk';

/* A made-up paper map as a GS3D mesh: rectangles of one picture laid flat, as Silent Hill's are. */

export interface TestPiece {
    /** x, z of its top left corner and its width and depth in the world */
    at: [number, number, number, number];
    /** its rectangle of the picture */
    tile: [number, number, number, number];
    y?: number;
    cell?: string;
    colour?: number;
    /** the texture repeated this often across it */
    repeat?: number;
}

const HEADER_BYTES = 32;
/* two triangles: each corner's place along and down the rectangle */
const CORNERS = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 0],
    [1, 1],
    [0, 1],
] as const;

export function sheetMesh(pieces: readonly TestPiece[]): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(HEADER_BYTES + pieces.length * 6 * GS3D_VERTEX_BYTES);
    bytes.set([...'GS3D'].map(c => c.charCodeAt(0)));
    const view = new DataView(bytes.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, pieces.length * 6, true);
    pieces.forEach((p, n) =>
        CORNERS.forEach(([u, v], c) => {
            const o = HEADER_BYTES + (n * 6 + c) * GS3D_VERTEX_BYTES;
            const [x, z, w, d] = p.at;
            const floats = [x + u * w, p.y ?? 0, z + v * d, u * (p.repeat ?? 1), v];
            floats.forEach((f, i) => view.setFloat32(o + i * 4, f, true));
            p.tile.forEach((t, i) => view.setUint16(o + 20 + i * 2, t, true));
            view.setUint32(o + 28, p.colour ?? 0xff_ff_ff_ff, true);
        }),
    );
    const cells = pieces.flatMap(p => [p.cell, p.cell]);
    return new Uint8Array(meshWithCells(bytes, cells));
}

/** The paper, one mark drawn on it and one the game draws later. */
export const PAPER: readonly TestPiece[] = [
    { at: [0, 0, 200, 150], tile: [0, 0, 200, 150], cell: 'paper' },
    { at: [30, 30, 20, 20], tile: [0, 150, 20, 20], y: 1, cell: 'cross' },
    { at: [150, 100, 20, 20], tile: [20, 150, 20, 20], y: 1, cell: 'later' },
];
