import { pyFloat, pyRound } from '../../shared/tools/py.js';
import type { PyFloat } from '../../shared/tools/py.js';

/* World (x, z) → SVG (u, v) on the 1000×950 canvas: u = scale·x + tx, v = scale·z + ty. */

export const VIEW_W = 1000;
export const VIEW_H = 950;

const AVAIL_W = 840.0;
const AVAIL_H = 790.0;
const MIN_SPAN = 40.0;
const CENTER_U = 500.0;
const CENTER_V = 495.0;
const DEFAULT_MARGIN = 28;

export interface Affine {
    scale: number;
    tx: number;
    ty: number;
    /** [scale, 0, tx, 0, scale, ty] as written to the manifest. */
    matrix: PyFloat[];
}

export interface Extent {
    xMin: number;
    xMax: number;
    zMin: number;
    zMax: number;
}

export function computeAffine({ xMin, xMax, zMin, zMax }: Extent): Affine {
    const spanX = Math.max(xMax - xMin, MIN_SPAN);
    const spanZ = Math.max(zMax - zMin, MIN_SPAN);
    const scale = pyRound(Math.min(AVAIL_W / spanX, AVAIL_H / spanZ), 5).value;
    const mx = 0.5 * (xMax + xMin);
    const mz = 0.5 * (zMax + zMin);
    const tx = pyRound(CENTER_U - scale * mx, 2).value;
    const ty = pyRound(CENTER_V - scale * mz, 2).value;
    const zero = pyFloat(0);
    return {
        scale,
        tx,
        ty,
        matrix: [pyFloat(scale), zero, pyFloat(tx), zero, pyFloat(scale), pyFloat(ty)],
    };
}

export const toU = (a: Affine, wx: number): number => a.scale * wx + a.tx;
export const toV = (a: Affine, wz: number): number => a.scale * wz + a.ty;

export const toUv = (a: Affine, wx: number, wz: number): [PyFloat, PyFloat] => [
    pyRound(toU(a, wx), 1),
    pyRound(toV(a, wz), 1),
];

export function inBounds(a: Affine, wx: number, wz: number, margin = DEFAULT_MARGIN): boolean {
    const u = toU(a, wx);
    const v = toV(a, wz);
    return margin < u && u < VIEW_W - margin && margin < v && v < VIEW_H - margin;
}
