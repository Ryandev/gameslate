import { num, pyRound, pyStr } from '../../shared/tools/py.js';

export const VIEW_W = 1000;
export const VIEW_H = 950;
const AVAIL_W = 840.0;
const AVAIL_H = 790.0;
const CENTER_U = 500.0;
const CENTER_V = 495.0;
const DEFAULT_MARGIN_PX = 28.0;

/** World (x, z) metres → SVG (u, v): u = scale·x + tx, v = scale·z + ty. */
export interface Projection {
    scale: number;
    tx: number;
    ty: number;
}

export function fitProjection(bounds: readonly [number, number, number, number]): Projection {
    const [xmin, xmax, zmin, zmax] = bounds;
    const scale = num(
        pyRound(
            Math.min(AVAIL_W / Math.max(xmax - xmin, 1.0), AVAIL_H / Math.max(zmax - zmin, 1.0)),
            4,
        ),
    );
    const midX = 0.5 * (xmax + xmin);
    const midZ = 0.5 * (zmax + zmin);
    return {
        scale,
        tx: num(pyRound(CENTER_U - scale * midX, 2)),
        ty: num(pyRound(CENTER_V - scale * midZ, 2)),
    };
}

export const toU = (p: Projection, wx: number): number => p.scale * wx + p.tx;
export const toV = (p: Projection, wz: number): number => p.scale * wz + p.ty;

export function inBounds(
    p: Projection,
    wx: number,
    wz: number,
    margin = DEFAULT_MARGIN_PX,
): boolean {
    const u = toU(p, wx);
    const v = toV(p, wz);
    return margin < u && u < VIEW_W - margin && margin < v && v < VIEW_H - margin;
}

/** "u,v" with each coordinate rounded to 0.1 px and printed as a Python float. */
export function formatUv(p: Projection, wx: number, wz: number): string {
    return `${pyStr(pyRound(toU(p, wx), 1))},${pyStr(pyRound(toV(p, wz), 1))}`;
}
