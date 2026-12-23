import { z } from 'zod';
import { NavGraphSchema } from './navigation.js';
import { MissionLabelsSchema } from './mission-labels.js';
import { LocationMetaSchema, MapCellIdSchema } from './registry.js';
import { guard } from './guard.js';
import { HEIGHTS_MAX_ABS, heightsProblem } from './heights.js';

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
         * cells (MAP-29, sdk 0.10.0). Needs `cells`; its paint is ignored */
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

const cellAttr = (cell: string | undefined) => (cell === undefined ? '' : ` data-cell="${cell}"`);

/* a stroked layer's paths, one stroke per cell (each path's own, in order), or all as one */
function strokeRuns(layer: FloorplanLayer): Array<{ cell: string | undefined; d: string }> {
    const { cells } = layer;
    if (!cells) return [{ cell: undefined, d: layer.paths.join('') }];
    const byCell = new Map<string, string[]>();
    layer.paths.forEach((d, i) => {
        const cell = cells[i];
        guard(cell !== undefined, `floorplan layer: path ${i} has no cell`);
        byCell.set(cell, [...(byCell.get(cell) ?? []), d]);
    });
    return [...byCell].map(([cell, ds]) => ({ cell, d: ds.join('') }));
}

/* the web's map reads this group's shapes as cell areas and never draws them (MAP-29) */
export const CELL_AREAS_ATTR = 'data-cell-areas';

/* the attributes the web's map reads a heights drawing by (MAP-76) */
export const GROUND_ATTR = 'data-ground';
export const WALLS_ATTR = 'data-walls';
export const HEIGHTS_REACH_ATTR = 'data-heights-reach';

function layerToSvg(layer: FloorplanLayer): string[] {
    if (layer.cellAreas)
        return [
            `  <g ${CELL_AREAS_ATTR}="" fill="none" stroke="none">`,
            ...layer.paths.map((d, i) => `    <path${cellAttr(layer.cells?.[i])} d="${d}"/>`),
            '  </g>',
        ];
    if (layer.fill) {
        const rule = layer.fillRule ? ` fill-rule="${layer.fillRule}"` : '';
        return [
            `  <g fill="${layer.fill}"${rule} stroke="none">`,
            ...layer.paths.map((d, i) => `    <path${cellAttr(layer.cells?.[i])} d="${d}"/>`),
            '  </g>',
        ];
    }
    if (layer.paths.length === 0) return [];
    const attrs = [
        layer.stroke ? `stroke="${layer.stroke}"` : '',
        layer.strokeOpacity !== undefined ? `stroke-opacity="${layer.strokeOpacity}"` : '',
        layer.strokeWidth !== undefined ? `stroke-width="${layer.strokeWidth}"` : '',
        layer.lineCap ? `stroke-linecap="${layer.lineCap}"` : '',
        'fill="none"',
    ].filter(Boolean);
    return strokeRuns(layer).map(
        run => `  <path${cellAttr(run.cell)} ${attrs.join(' ')} d="${run.d}"/>`,
    );
}

/* a ground or walls layer, in a group that says so: the app that shades by height leaves it out */
function markedLayerToSvg(layer: FloorplanLayer): string[] {
    const mark = layer.ground ? GROUND_ATTR : layer.walls ? WALLS_ATTR : null;
    const lines = layerToSvg(layer);
    return mark === null ? lines : [`  <g ${mark}="">`, ...lines, '  </g>'];
}

/** The SVG for a drawing. Every value in it has passed the schema, so it's safe to serve. */
export function floorplanToSvg(drawing: FloorplanDrawing): string {
    const { width: w, height: h } = drawing;
    const reach = drawing.heights ? ` ${HEIGHTS_REACH_ATTR}="${drawing.heights.reach}"` : '';
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${reach}>`,
        ...drawing.layers.flatMap(markedLayerToSvg),
        '</svg>',
        '',
    ].join('\n');
}

/** The largest notes output, in characters. */
export const NOTES_MAX_CHARS = 16 * 1024 * 1024;

function isJsonObjectText(text: string): boolean {
    try {
        const value: unknown = JSON.parse(text);
        return typeof value === 'object' && value !== null && !Array.isArray(value);
    } catch {
        /* Recovered: text that isn't JSON is the answer "no", not a failure. */
        return false;
    }
}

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
 * The core encodes images from the pixels; every image of a game uses one format (the web app
 * reads one extension per game).
 */
export const AssetOutputSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('floorplan'), id: AssetIdSchema, drawing: FloorplanDrawingSchema }),
    z.object({ kind: z.literal('location'), id: AssetIdSchema, location: LocationMetaSchema }),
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

/** An output as plugin code builds it: binary data as bytes. */
type FloorplanWire = Extract<AssetOutputWire, { kind: 'floorplan' }>;
export type AssetOutput =
    | Exclude<AssetOutputWire, { kind: 'mesh' | 'image' | 'floorplan' }>
    | (Omit<FloorplanWire, 'drawing'> & {
          drawing: Omit<FloorplanDrawing, 'heights'> & {
              heights?: { data: Uint8Array; reach: number };
          };
      })
    | (Omit<Extract<AssetOutputWire, { kind: 'mesh' }>, 'data'> & { data: Uint8Array })
    | (Omit<Extract<AssetOutputWire, { kind: 'image' }>, 'pixels'> & { pixels: Uint8Array });

/** How the player chose the files: picked one by one (they belong together), or a whole folder
 * (the plugin takes what it recognises). */
export type InputPick = 'files' | 'folder';

/** A player's file the core opened for an extraction: its name and size, read by range. */
export interface InputFile {
    /** the file's name: relative to the picked folder (`mods/x.o2r`), or one the core gives a
     * file from elsewhere (`registry/manifest.json`, `downloads/<id>`) */
    readonly name: string;
    readonly size: number;
    read(offset: number, length: number): Uint8Array;
    /** what the plugin's WebAssembly passes to `gameslate.input_read` to read this file straight
     * into its memory. Set by the core; a test's hand-made input has none. */
    readonly handle?: number;
}

const GS3D_MAGIC = 'GS3D';
const GS3D_HEADER_BYTES = 32;
const GS3D_VERTEX_BYTES = 36;

/** Why bytes aren't a GS3D mesh (magic, version 1, length matching its opaque and translucent
 * vertex counts), or null. */
export function meshProblem(data: Uint8Array): string | null {
    if (data.length < GS3D_HEADER_BYTES) return 'shorter than a GS3D header';
    /* by loop, not a spread: plugin code runs it in the sandbox, which bounds spread calls */
    const magic = Array.from(data.subarray(0, 4), b => String.fromCharCode(b)).join('');
    if (magic !== GS3D_MAGIC) return 'not GS3D';
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (view.getUint32(4, true) !== 1) return 'not GS3D version 1';
    /* opaque vertices, then translucent ones (packages/web/src/map/mesh-gl.ts reads both) */
    const vertices = view.getUint32(8, true) + view.getUint32(12, true);
    if (data.length !== GS3D_HEADER_BYTES + vertices * GS3D_VERTEX_BYTES) {
        return `length doesn't match its ${vertices} vertices`;
    }
    return null;
}

/* what stands where an output's bytes were once the sandbox has moved them out (the wire form) */
const BINARY_REF_STANDIN = 0;

/**
 * For plugin tests: whether an extractor's output is one the core takes. AssetOutputSchema is the
 * wire form, where the sandbox has swapped an image's pixels and a mesh's data for a binary
 * reference, so an output straight from `buildAsset` never passes it; this checks the bytes by
 * the core's own rules (an image's pixels fill width × height × 4, a mesh is GS3D: `meshProblem`,
 * which the core's writer runs) and the rest by the schema. Why:
 * gameslate-n64's first helper checked an image's bytes alone and let through images the core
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
