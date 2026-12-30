import { z } from 'zod';
import { CELL_ID_PATTERN } from '../cell-id.js';

/*
 * MAP-603, MAP-604: a map layer's close pictures, one for each of its cells, drawn in the place of
 * the flat drawing once the Map is zoomed in. The plugin gives the pictures' ids and own sizes
 * (the app counts memory before it loads any); the core never cuts a picture further.
 */

export const CLOSE_UP_FROM_MAX = 6;
export const CLOSE_UP_IMAGES_MAX = 3;
/* a box's far edge is a sum of floats: a rounding error is not outside the floor */
const BOX_SLACK = 1e-6;

/* the same pattern as `AssetIdSchema`, which can't be imported here (assets.ts imports the registry) */
const closeUpImageId = z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{0,119}$/, 'asset ids are lower-case words, dots and dashes')
    .refine(id => !id.includes('..'), 'asset ids have no ".."');

const CloseUpImageSchema = z.object({
    id: closeUpImageId,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
});
export type CloseUpImage = z.infer<typeof CloseUpImageSchema>;

const pixelsOf = (image: CloseUpImage | undefined): number =>
    image === undefined ? 0 : image.width * image.height;

const CloseUpCellSchema = z.object({
    /** x, y, width, height in the floor's viewBox units */
    box: z.tuple([
        z.number().finite(),
        z.number().finite(),
        z.number().finite().positive(),
        z.number().finite().positive(),
    ]),
    /** 1 to 3 of one picture, the smallest first */
    images: z
        .array(CloseUpImageSchema)
        .min(1)
        .max(CLOSE_UP_IMAGES_MAX)
        .refine(
            images =>
                images.every((image, i) => i === 0 || pixelsOf(image) > pixelsOf(images[i - 1])),
            'images are in rising size',
        ),
});
export type CloseUpCell = z.infer<typeof CloseUpCellSchema>;

export const CloseUpSchema = z.object({
    /** the Map's own zoom from which the close pictures are drawn: over 1, at most 6 */
    from: z.number().finite().gt(1).max(CLOSE_UP_FROM_MAX),
    cells: z.record(z.string().regex(CELL_ID_PATTERN, 'a cell id'), CloseUpCellSchema),
});
export type CloseUp = z.infer<typeof CloseUpSchema>;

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
