/* Boxes of labels on the screen, in pixels, and where one hangs off the point it is for. */

export interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

export type BoxSide = 'right' | 'left' | 'below' | 'above';

/* The label's gap from its pin, as `.landmark-tag` draws it (margin-left: 5px). */
const SIDE_GAP_PX = 5;
const STACK_GAP_PX = 2;

/** Where a label of this size sits on one side of its pin, as the CSS for that side places it. */
export function labelBox(anchor: Box, size: { width: number; height: number }, side: BoxSide): Box {
    const midY = anchor.top + anchor.height / 2 - size.height / 2;
    const midX = anchor.left + anchor.width / 2 - size.width / 2;
    switch (side) {
        case 'right':
            return { ...size, left: anchor.left + anchor.width + SIDE_GAP_PX, top: midY };
        case 'left':
            return { ...size, left: anchor.left - SIDE_GAP_PX - size.width, top: midY };
        case 'below':
            return { ...size, left: midX, top: anchor.top + anchor.height + STACK_GAP_PX };
        case 'above':
            return { ...size, left: midX, top: anchor.top - STACK_GAP_PX - size.height };
    }
}

/* Touching edges don't count: labels may sit flush. */
export const overlaps = (a: Box, b: Box): boolean =>
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height;
