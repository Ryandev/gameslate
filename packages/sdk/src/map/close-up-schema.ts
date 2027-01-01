import { z } from 'zod';
import { CELL_ID_PATTERN } from '../cell-id.js';
import { CLOSE_UP_FROM_MAX, CLOSE_UP_IMAGES_MAX, pixelsOf } from './close-up.js';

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
