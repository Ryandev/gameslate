import type { VectorShape } from '../map/floorplan.js';
import { boxOf } from '../map/shape-geometry.js';

/*
 * MISSIONS-75: the part of a floor its whole picture shows: the box round what is drawn for this
 * player, with a little air. A floor's drawing is often mostly margin, or rooms the player hasn't
 * found, and its middle is then nothing at all.
 */

/** the part of a drawing shown, in the drawing's own units */
export interface Frame {
    x: number;
    y: number;
    w: number;
    h: number;
}

/* the air on each side, as a share of the longer side */
const AIR = 0.06;

/**
 * Null when a shape can't be measured, or there is none. Only `shapes`, those drawn for the player,
 * say what the frame is: the floor's own size has no part in it, or the picture would tell how big a
 * place he has hardly seen is.
 */
export function frameOf(shapes: readonly VectorShape[]): Frame | null {
    const box = boxOf(shapes);
    if (!box) return null;
    const [bw, bh] = [box.right - box.left, box.bottom - box.top];
    const air = AIR * Math.max(bw, bh);
    return { x: box.left - air, y: box.top - air, w: bw + 2 * air, h: bh + 2 * air };
}
