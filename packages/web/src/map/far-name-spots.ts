/*
 * MAP-379: where a place name goes when every near spot (`nameSpots`) is taken: further out in
 * the same eight directions, a name's own height or width more at each ring, nearest first. A name
 * read a few lines from its point still reads as that place's; one hidden says nothing.
 */

const RINGS = 5;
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

/* a ring's step along an axis: a first step as in `nameSpots` (gap and half the name), then a
 * whole name's size more each ring */
export function farNameSpots(
    size: { width: number; height: number },
    gapPx: number,
): Array<{ dx: number; dy: number }> {
    const spots = [];
    for (let ring = 2; ring < 2 + RINGS; ring++) {
        const stepX = gapPx + size.width / 2 + (ring - 1) * size.width * 0.5;
        const stepY = gapPx + size.height / 2 + (ring - 1) * (size.height + 2);
        for (const [x, y] of DIRECTIONS) spots.push({ dx: x * stepX, dy: y * stepY });
    }
    return spots.sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
}
