import type { FloorplanDrawingOutput } from './assets.js';

/*
 * The check beside `isValidAssetOutput` for a drawing with heights (MAP-453). Hybrid draws a
 * stroke that isn't a `ground` or `walls` layer's, and isn't in an ink the app keeps for fills, at
 * every height (MAP-240): an unmarked outline of the whole ground then shows every storey's edges
 * at once (Zelda, 2026-12-25).
 */

/* The inks the web's map keeps for fills (`PLAN_INKS` in packages/web/src/map/floorplan.ts, those
 * not named "line"); a stroke in one is no line for Hybrid. tests/fill-inks.test.ts fails when the
 * two lists drift. */
export const FILL_INK_HEX: ReadonlySet<string> = new Set([
    '#090d16',
    '#131c2e',
    '#0a192f',
    '#0e1624',
    '#1c2a42',
    '#13263e',
]);

/** The indexes of a drawing's layers whose stroke Hybrid would draw at every height. */
export function strokesAtEveryHeight(drawing: FloorplanDrawingOutput): number[] {
    if (drawing.heights === undefined) return [];
    return drawing.layers.flatMap((layer, i) =>
        layer.stroke !== undefined &&
        layer.fill === undefined &&
        !layer.ground &&
        !layer.walls &&
        !layer.cellAreas &&
        layer.paths.length > 0 &&
        !FILL_INK_HEX.has(layer.stroke.toLowerCase())
            ? [i]
            : [],
    );
}
