/*
 * MAP-379: where a place name goes when every near spot (`nameSpots`) is taken: further out in
 * the same eight directions, at five rings, nearest first. A ring steps half a name's width more
 * sideways and a line (the name's height and the line gap) more vertically, and a spot the near
 * ones already hold is left out, so every far spot is a new one. A name read a few lines from its
 * point still reads as that place's; one hidden says nothing. A spot is never further than
 * `MAX_WIDTHS` widths sideways or `MAX_HEIGHTS` heights up or down: past that a name reads as the
 * next place's, and a name that cannot sit near its own place fades rather than mislead.
 */

const RINGS = 5;
const MAX_WIDTHS = 2;
const MAX_HEIGHTS = 3;
/* between two lines of names, as in `nameSpots` */
const LINE_GAP_PX = 2;
const DIRECTIONS = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
] as const;

type Spot = { dx: number; dy: number };

/* a first step as in `nameSpots` (gap and half the name), then a ring's step more each ring; the
 * `near` spots are left out */
export function farNameSpots(
    size: { width: number; height: number },
    gapPx: number,
    near: readonly Spot[],
): Spot[] {
    const spots: Spot[] = [];
    for (let ring = 2; ring < 2 + RINGS; ring++) {
        const stepX = gapPx + size.width / 2 + (ring - 1) * size.width * 0.5;
        const stepY = gapPx + size.height / 2 + (ring - 1) * (size.height + LINE_GAP_PX);
        for (const [x, y] of DIRECTIONS) {
            const spot = { dx: x * stepX, dy: y * stepY };
            const reach =
                Math.abs(spot.dx) <= MAX_WIDTHS * size.width &&
                Math.abs(spot.dy) <= MAX_HEIGHTS * size.height;
            if (reach && !near.some(n => n.dx === spot.dx && n.dy === spot.dy)) spots.push(spot);
        }
    }
    return spots.sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
}
