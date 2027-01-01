import { GS3D_VERTEX_BYTES } from '@mabelguide/sdk';
import type { ParsedMeshData } from './mesh-gl.js';

/*
 * A mesh that is only a picture lying flat (MAP-598): Silent Hill's paper maps, a sheet with the
 * marks drawn on it. Turning a flat picture only moves its corners, so it is drawn with ordinary
 * images and never needs the device's 3D graphics, and it can't be tilted (MAP-647).
 */

/** A rectangle of the mesh's picture, laid flat in the world. */
export interface FlatPiece {
    /** the cell its triangles name (GS3D version 3), undefined for none */
    cell: string | undefined;
    /** its rectangle of the picture, in pixels: x, y, width, height */
    tile: readonly [number, number, number, number];
    y: number;
    /** where the rectangle's top left corner lies in the world, and its two sides from there (x, z) */
    corner: readonly [number, number];
    across: readonly [number, number];
    down: readonly [number, number];
}

export interface FlatSheet {
    /** bottom to top, as they are painted */
    pieces: readonly FlatPiece[];
    centerY: number;
    /** the mesh's picture, already loaded */
    pictureUrl: string;
    pictureW: number;
    pictureH: number;
}

/* a mesh this much lower than it is wide is flat: marks lie one unit over a 640-unit sheet */
const FLAT_HEIGHT_PER_WIDTH = 0.01;
/* more rectangles than a drawing's marks: a flat floor of a real level, left to the 3D view */
const PIECES_MAX = 400;
const VERTICES_PER_PIECE = 6;
const WHITE = 0xff_ff_ff_ff;
/* a corner's distance from where its rectangle puts it, in world units */
const CORNER_SLACK = 0.01;

interface Corner {
    x: number;
    y: number;
    z: number;
    u: number;
    v: number;
    tile: [number, number, number, number];
    colour: number;
}

function cornersOf(mesh: ParsedMeshData): Corner[] {
    const view = new DataView(mesh.rawBuffer);
    const count = mesh.opaqueVerts + mesh.xluVerts;
    return Array.from({ length: count }, (_, i) => {
        const at = (mesh.indices ? (mesh.indices[i] ?? 0) : i) * GS3D_VERTEX_BYTES;
        const f = (byte: number) => view.getFloat32(at + byte, true);
        const u16 = (byte: number) => view.getUint16(at + byte, true);
        return {
            x: f(0),
            y: f(4),
            z: f(8),
            u: f(12),
            v: f(16),
            tile: [u16(20), u16(22), u16(24), u16(26)],
            colour: view.getUint32(at + 28, true),
        };
    });
}

const cornerNo = (c: Corner): number => c.u + 2 * c.v;
const isWholeTileCorner = (c: Corner): boolean =>
    (c.u === 0 || c.u === 1) && (c.v === 0 || c.v === 1);

/** Two triangles that together are one upright picture tile as it is (no tint, no repeat), or null. */
function pieceOf(six: readonly Corner[], cells: readonly (string | undefined)[]): FlatPiece | null {
    const [first] = six;
    if (!first || cells[0] !== cells[1]) return null;
    const alike = six.every(
        c =>
            isWholeTileCorner(c) &&
            c.y === first.y &&
            c.colour === WHITE &&
            c.tile.every((n, i) => n === first.tile[i]),
    );
    if (!alike) return null;
    const at = new Map(six.map(c => [cornerNo(c), c]));
    const [topLeft, topRight, bottomLeft, bottomRight] = [0, 1, 2, 3].map(n => at.get(n));
    if (!topLeft || !topRight || !bottomLeft || !bottomRight) return null;
    /* each triangle leaves out one corner; opposite ones, or the two overlap and leave a gap */
    const leftOut = (tri: readonly Corner[]) => 6 - tri.reduce((sum, c) => sum + cornerNo(c), 0);
    if (leftOut(six.slice(0, 3)) + leftOut(six.slice(3)) !== 3) return null;
    const across = [topRight.x - topLeft.x, topRight.z - topLeft.z] as const;
    const down = [bottomLeft.x - topLeft.x, bottomLeft.z - topLeft.z] as const;
    /* every corner used lies where the rectangle puts it (a corner may be stored more than once) */
    const inPlace = six.every(
        c =>
            Math.abs(topLeft.x + c.u * across[0] + c.v * down[0] - c.x) < CORNER_SLACK &&
            Math.abs(topLeft.z + c.u * across[1] + c.v * down[1] - c.z) < CORNER_SLACK,
    );
    if (!inPlace) return null;
    return {
        cell: cells[0],
        tile: first.tile,
        y: first.y,
        corner: [topLeft.x, topLeft.z],
        across,
        down,
    };
}

const spread = (ns: readonly number[]): number => Math.max(...ns) - Math.min(...ns);

function readFlatSheet(mesh: ParsedMeshData): FlatSheet | null {
    const count = mesh.opaqueVerts + mesh.xluVerts;
    if (count === 0 || count % VERTICES_PER_PIECE !== 0) return null;
    if (count > PIECES_MAX * VERTICES_PER_PIECE) return null;
    const corners = cornersOf(mesh);
    const width = Math.max(spread(corners.map(c => c.x)), spread(corners.map(c => c.z)));
    if (spread(corners.map(c => c.y)) > width * FLAT_HEIGHT_PER_WIDTH) return null;
    const pieces: FlatPiece[] = [];
    for (let i = 0; i < count; i += VERTICES_PER_PIECE) {
        const triangle = i / 3;
        const piece = pieceOf(corners.slice(i, i + VERTICES_PER_PIECE), [
            mesh.triangleCells?.[triangle],
            mesh.triangleCells?.[triangle + 1],
        ]);
        if (!piece) return null;
        pieces.push(piece);
    }
    /* the sort is stable: pieces as high as each other keep the mesh's order */
    pieces.sort((a, b) => a.y - b.y);
    const { src, naturalWidth, naturalHeight } = mesh.atlasBitmap;
    return {
        pieces,
        centerY: mesh.centerY,
        pictureUrl: src,
        pictureW: naturalWidth,
        pictureH: naturalHeight,
    };
}

const sheets = new WeakMap<ParsedMeshData, FlatSheet | null>();

/** The mesh as a flat picture, or null when it has any shape of its own; read once per mesh. */
export function findFlatSheet(mesh: ParsedMeshData): FlatSheet | null {
    let sheet = sheets.get(mesh);
    if (sheet === undefined) {
        sheet = readFlatSheet(mesh);
        sheets.set(mesh, sheet);
    }
    return sheet;
}
