import { z } from 'zod';
import { NavGraphSchema } from './navigation-schema.js';
import { MissionLabelsSchema } from './mission-labels-schema.js';
import { LocationMetaSchema, MapCellIdSchema, SharedLayerSchema } from './registry-schema.js';
import { HEIGHTS_MAX_ABS, heightsProblem } from './heights.js';
import { meshProblem } from './gs3d.js';
import { BINARY_REF_STANDIN, NOTES_MAX_CHARS, isJsonObjectText } from './assets.js';
import type { AssetOutput } from './assets.js';

/*
 * Asset extraction (docs/plugin-architecture.md § Asset extraction). A plugin lists what it can
 * build from the player's files and builds one asset at a time, returning data, never files:
 * the core validates each output against these schemas, picks every file name and writes it.
 * A floorplan is a drawing the core turns into SVG, so a plugin can't put markup in front of the
 * browser; an image is RGBA the core encodes.
 */

/** An asset or output id: also its file name, so plain lower-case words, dots and dashes. */
export const AssetIdSchema = z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{0,119}$/, 'asset ids are lower-case words, dots and dashes')
    .refine(id => !id.includes('..'), 'asset ids have no ".."');

export const AssetDescriptorSchema = z.object({
    id: AssetIdSchema,
    label: z.string().min(1).max(200),
    /** the places (location ids) this part builds the map of, when the plugin can say: the core
     * builds the part of the place the player is in first, so its map draws before the rest of the
     * game's parts are built (MAP-51) */
    locations: z.array(z.string().min(1).max(200)).max(1000).optional(),
});
export type AssetDescriptor = z.infer<typeof AssetDescriptorSchema>;

export const AssetListSchema = z.object({
    assets: z.array(AssetDescriptorSchema).max(10_000),
    /** things the plugin found but can't build (shown to the player as plain text) */
    notes: z.array(z.string().max(500)).max(1000),
});
export type AssetList = z.infer<typeof AssetListSchema>;

const Colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a #rrggbb colour');
/* path data: move/line/close commands and numbers, nothing that could become markup */
const PathData = z.string().regex(/^[MLHVZmlhvz0-9 .,eE+-]*$/, 'path data');
const Size = z.number().positive().max(100_000);

export const FloorplanLayerSchema = z
    .object({
        /** a filled layer draws each path as its own shape; an unfilled one strokes them as one */
        fill: Colour.optional(),
        fillRule: z.enum(['evenodd', 'nonzero']).optional(),
        stroke: Colour.optional(),
        strokeWidth: z.number().positive().max(100).optional(),
        strokeOpacity: z.number().min(0).max(1).optional(),
        lineCap: z.enum(['round', 'butt', 'square']).optional(),
        paths: z.array(PathData),
        /** the cell each path draws, one per path: the map hides a cell its layer's `exploredWhen`
         * says isn't explored (MAP-19, sdk 0.7.0) */
        cells: z.array(MapCellIdSchema).optional(),
        /** not drawn: each path is the area of its cell, for marking a cell the drawing draws
         * only as part of a bigger shape (a room of several cells) when a list's rows are map
         * cells (MAP-29, sdk 0.10.0). A cell the map layer names a condition for (`exploredWhen`,
         * `secretWhen`, `drawnWhen`) has its picture and its fog cut to its area too, not to the
         * shapes drawn, for a picture of another shape than the outline (MAP-590). Needs `cells`;
         * its paint is ignored */
        cellAreas: z.literal(true).optional(),
        /** this layer is the ground, or the walls, of the drawing's `heights`: an app that draws
         * them replaces it with its own shading (MAP-71); one that doesn't draws it as it is.
         * Needs the drawing's `heights` (MAP-74) */
        ground: z.literal(true).optional(),
        walls: z.literal(true).optional(),
    })
    .refine(l => l.cells === undefined || l.cells.length === l.paths.length, {
        message: 'cells names one cell for each path',
    })
    .refine(l => l.cellAreas === undefined || l.cells !== undefined, {
        message: 'a cellAreas layer names the cell of each path',
    })
    .refine(l => !(l.ground && l.walls), { message: 'a layer is ground or walls, not both' })
    .refine(l => !(l.cellAreas && (l.ground || l.walls)), {
        message: 'a cell-areas layer is never drawn, so it is neither ground nor walls',
    });
export type FloorplanLayer = z.infer<typeof FloorplanLayerSchema>;

/** Binary data in an output: in plugin code a Uint8Array; across the sandbox boundary, an index
 * into the chunks the guest handed the core during that call. */
const BinaryRef = z.number().int().nonnegative();

/** The ground's triangles and the walls, to shade by height relative to the player (MAP-65 to
 * MAP-77): the bytes are checked by `heightsProblem`, by the writer. */
export const FloorplanHeightsSchema = z.object({
    /** the heights file (heights.ts) */
    data: BinaryRef,
    /** the height difference at which the shading stops changing, in the game's units */
    reach: z.number().positive().max(HEIGHTS_MAX_ABS),
});

export const FloorplanDrawingSchema = z
    .object({
        width: Size,
        height: Size,
        /** Ignored since 2026-12-10: a map has no backdrop, the page shows through it (MAP-08).
         * Accepted so plugins built against sdk 0.4.2 or older, which send it, still validate. */
        background: Colour.optional(),
        /** bottom to top */
        layers: z.array(FloorplanLayerSchema).max(100),
        /** optional; an app that doesn't know it draws the layers (an old app drops the field) */
        heights: FloorplanHeightsSchema.optional(),
    })
    .refine(d => d.heights !== undefined || !d.layers.some(l => l.ground || l.walls), {
        message: 'a ground or walls layer needs the drawing’s heights',
    });
export type FloorplanDrawing = z.infer<typeof FloorplanDrawingSchema>;

export const ImagePurposeSchema = z.enum(['atlas', 'map', 'icon', 'actor']);
export type ImagePurpose = z.infer<typeof ImagePurposeSchema>;

/** PNG, lossless WebP, or lossy WebP at a quality from 1 to 100. */
export const ImageEncodingSchema = z.union([
    z.object({ format: z.literal('png') }).strict(),
    z.object({ format: z.literal('webp'), lossless: z.literal(true) }).strict(),
    z.object({ format: z.literal('webp'), quality: z.number().int().min(1).max(100) }).strict(),
]);
export type ImageEncoding = z.infer<typeof ImageEncodingSchema>;

/**
 * One file-shaped result of building an asset; the core decides where each goes:
 *   floorplan → maps/<id>.svg        location → manifest.json (locations[id])
 *   nav       → navs/<id>.json       mesh     → meshes/<id>.bin (+ its atlas beside it)
 *   image     → by purpose: atlases/ (default), maps/, icons/ or actors/<id>.png | .webp
 *   notes     → notes/<id>.json (what a pack's `localSource` reads)
 *   labels    → labels/<id>.json (mission titles the daemon puts over the catalogue's)
 *   sharedLayers → manifest.json (sharedLayers, MAP-507): floors every place may use, whose
 *                  floorplans another output builds
 * The core encodes images from the pixels; every image of a game uses one format (the web app
 * reads one extension per game).
 */
export const AssetOutputSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('floorplan'), id: AssetIdSchema, drawing: FloorplanDrawingSchema }),
    z.object({ kind: z.literal('location'), id: AssetIdSchema, location: LocationMetaSchema }),
    z.object({
        kind: z.literal('sharedLayers'),
        id: AssetIdSchema,
        layers: z.array(SharedLayerSchema).min(1).max(100),
    }),
    z.object({ kind: z.literal('nav'), id: AssetIdSchema, graph: NavGraphSchema }),
    z.object({
        kind: z.literal('mesh'),
        id: AssetIdSchema,
        /** GS3D, checked by the core */
        data: BinaryRef,
        /** the image output (built by this run) that textures it */
        atlas: AssetIdSchema,
    }),
    z.object({
        kind: z.literal('image'),
        id: AssetIdSchema,
        width: z.number().int().positive().max(16_384),
        height: z.number().int().positive().max(16_384),
        /** RGBA, width × height × 4 bytes */
        pixels: BinaryRef,
        /** what the image is for, which picks its folder (default atlas: a mesh's texture) */
        purpose: ImagePurposeSchema.optional(),
        /** how the core encodes it (default PNG) */
        encoding: ImageEncodingSchema.optional(),
    }),
    z.object({
        kind: z.literal('notes'),
        id: AssetIdSchema,
        /** a JSON object, as text: the order of keys that look like numbers ("3", "12") survives
         * only as text, since JavaScript objects list those first */
        json: z
            .string()
            .max(NOTES_MAX_CHARS)
            .refine(isJsonObjectText, 'notes are the text of one JSON object'),
    }),
    z.object({
        kind: z.literal('labels'),
        id: AssetIdSchema,
        /** mission id → the game's own name for it, read from the player's files */
        missions: MissionLabelsSchema,
    }),
]);
export type AssetOutputWire = z.infer<typeof AssetOutputSchema>;

export const AssetResultSchema = z.object({ outputs: z.array(AssetOutputSchema).max(1000) });

/**
 * For plugin tests: whether an extractor's output is one the core takes. AssetOutputSchema is the
 * wire form, where the sandbox has swapped an image's pixels and a mesh's data for a binary
 * reference, so an output straight from `buildAsset` never passes it; this checks the bytes by
 * the core's own rules (an image's pixels fill width × height × 4, a mesh is GS3D: `meshProblem`,
 * which the core's writer runs) and the rest by the schema. Why:
 * mabelguide-n64's first helper checked an image's bytes alone and let through images the core
 * refuses, a bad id or 0 × 0 (2026-12-11).
 */
export function isValidAssetOutput(output: AssetOutput): boolean {
    if (output.kind === 'floorplan') {
        const { heights, ...rest } = output.drawing;
        if (heights && heightsProblem(heights.data) !== null) return false;
        const standIn = heights && { data: BINARY_REF_STANDIN, reach: heights.reach };
        return AssetOutputSchema.safeParse({
            ...output,
            drawing: { ...rest, ...(standIn ? { heights: standIn } : {}) },
        }).success;
    }
    if (output.kind === 'image')
        return (
            output.pixels.length === output.width * output.height * 4 &&
            AssetOutputSchema.safeParse({ ...output, pixels: BINARY_REF_STANDIN }).success
        );
    if (output.kind === 'mesh')
        return (
            meshProblem(output.data) === null &&
            AssetOutputSchema.safeParse({ ...output, data: BINARY_REF_STANDIN }).success
        );
    return AssetOutputSchema.safeParse(output).success;
}
