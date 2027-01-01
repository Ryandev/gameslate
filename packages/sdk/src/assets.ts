import { guard } from './guard.js';
import type { AssetOutputWire, FloorplanDrawing, FloorplanLayer } from './assets-schema.js';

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

export function isJsonObjectText(text: string): boolean {
    try {
        const value: unknown = JSON.parse(text);
        return typeof value === 'object' && value !== null && !Array.isArray(value);
    } catch {
        /* Recovered: text that isn't JSON is the answer "no", not a failure. */
        return false;
    }
}

/** A floorplan's drawing as plugin code returns it: its heights as bytes (`encodeHeights`).
 * `FloorplanDrawing` is what crosses the sandbox, where they are a reference. */
export type FloorplanDrawingOutput = Omit<FloorplanDrawing, 'heights'> & {
    heights?: { data: Uint8Array; reach: number };
};

type FloorplanWire = Extract<AssetOutputWire, { kind: 'floorplan' }>;
/** An output as plugin code builds it: binary data as bytes. */
export type AssetOutput =
    | Exclude<AssetOutputWire, { kind: 'mesh' | 'image' | 'floorplan' }>
    | (Omit<FloorplanWire, 'drawing'> & { drawing: FloorplanDrawingOutput })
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
    /** what the plugin's WebAssembly passes to `mabel.input_read` to read this file straight
     * into its memory. Set by the core; a test's hand-made input has none. */
    readonly handle?: number;
}

/* what stands where an output's bytes were once the sandbox has moved them out (the wire form) */
export const BINARY_REF_STANDIN = 0;
