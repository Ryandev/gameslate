import type { CloseUp, CloseUpImage } from './close-up-schema.js';

/*
 * MAP-603, MAP-604: a map layer's close pictures, one for each of its cells, drawn in the place of
 * the flat drawing once the Map is zoomed in. The plugin gives the pictures' ids and own sizes
 * (the app counts memory before it loads any); the core never cuts a picture further.
 */

export const CLOSE_UP_FROM_MAX = 6;
export const CLOSE_UP_IMAGES_MAX = 3;
/* a box's far edge is a sum of floats: a rounding error is not outside the floor */
const BOX_SLACK = 1e-6;

export const pixelsOf = (image: CloseUpImage | undefined): number =>
    image === undefined ? 0 : image.width * image.height;

/** One line a problem: a close picture's box that is not inside its floor's viewBox. */
export function closeUpBoxProblems(
    closeUp: CloseUp,
    viewBox: readonly [number, number],
    where: string,
): string[] {
    return Object.entries(closeUp.cells).flatMap(([cell, { box }]) => {
        const [x, y, w, h] = box;
        const inside =
            x >= 0 && y >= 0 && x + w <= viewBox[0] + BOX_SLACK && y + h <= viewBox[1] + BOX_SLACK;
        return inside
            ? []
            : [`${where}: the close picture of cell ${cell} lies outside the floor's viewBox`];
    });
}
