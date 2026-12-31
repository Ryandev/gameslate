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
/* one small room alone isn't blown up more than a pinned step's picture is (`--zoom`: 4) */
const MOST_ENLARGED = 4;

/** `shapes` are only those drawn for the player: a room held back must not shape the picture. */
export function frameOf(
    shapes: readonly VectorShape[],
    [vbW, vbH]: readonly [number, number],
): Frame {
    const box = boxOf(shapes);
    if (!box) return { x: 0, y: 0, w: vbW, h: vbH };
    const [bw, bh] = [box.right - box.left, box.bottom - box.top];
    const air = 2 * AIR * Math.max(bw, bh);
    const w = Math.max(bw + air, vbW / MOST_ENLARGED);
    const h = Math.max(bh + air, vbH / MOST_ENLARGED);
    return { x: (box.left + box.right - w) / 2, y: (box.top + box.bottom - h) / 2, w, h };
}
