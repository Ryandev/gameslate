import type { CloseUpImage } from './map/close-up.js';
import { isValidAssetOutput, type AssetOutput, type AssetOutputWire } from './assets.js';

/*
 * The rules the core's asset writer (packages/daemon/src/assets/writer.ts) holds a game's assets
 * to beyond each output's own shape, exported so a plugin's test asks the core's rule rather than
 * a copy of it (mabelguide-ps1 copied the writer's layer rule into `plugin/valid-output.ts` until
 * sdk 0.7.3).
 */

/** The file a floorplan output is written to: what a location's map layer names as its `svg`. */
export const floorplanFile = (id: string): string => `maps/${id}.svg`;

/* the svg files one output's map layers name (a location's own, or a shared set) */
function svgNamesOf(output: AssetOutput | AssetOutputWire): string[] {
    if (output.kind === 'location') {
        return (output.location.map?.layers ?? []).map(layer => layer.svg);
    }
    if (output.kind === 'sharedLayers') return output.layers.map(layer => layer.svg);
    return [];
}

/**
 * The floorplan files one asset's location layers draw that the asset doesn't build itself, in
 * the order they're named. Another asset of the same game builds each (MAP-21): the core writes
 * the asset once that one has, and fails it when the run ends without it.
 */
export function floorplansFromOtherAssets(
    outputs: readonly (AssetOutput | AssetOutputWire)[],
): string[] {
    const own = new Set(
        outputs.flatMap(o => (o.kind === 'floorplan' ? [floorplanFile(o.id)] : [])),
    );
    const named = outputs.flatMap(output => svgNamesOf(output));
    return [...new Set(named.filter(svg => !own.has(svg)))];
}

/** One asset's outputs, as its asset code built them. */
export interface AssetBuild {
    id: string;
    outputs: readonly AssetOutput[];
}

/**
 * For plugin tests: what the core would refuse in a game's assets built in full, one line a
 * problem: an output it doesn't take (`isValidAssetOutput`), and a location layer drawing a
 * floorplan no asset of the game builds (MAP-21). Run it over every asset the plugin lists for a
 * real input and assert it's empty: a check of one output at a time can't see the second, and
 * mabelguide-ps1 0.4.3 passed one and built 4 of Symphony of the Night's 34 assets.
 */
export function builtAssetProblems(assets: readonly AssetBuild[]): string[] {
    const built = new Set(
        assets.flatMap(a =>
            a.outputs.flatMap(o => (o.kind === 'floorplan' ? [floorplanFile(o.id)] : [])),
        ),
    );
    const pictures = new Map(
        assets.flatMap(a =>
            a.outputs.flatMap(o =>
                o.kind === 'image' && o.purpose === 'map' ? [[o.id, o] as const] : [],
            ),
        ),
    );
    return assets.flatMap(({ id, outputs }) => [
        ...outputs.flatMap(o =>
            isValidAssetOutput(o) ? [] : [`${id}: its ${o.kind} ${o.id} isn't one the core takes`],
        ),
        ...floorplansFromOtherAssets(outputs).flatMap(svg =>
            built.has(svg) ? [] : [`${id}: a map layer draws ${svg}, which no asset builds`],
        ),
        ...closeUpImagesOf(outputs).flatMap(image => {
            const made = pictures.get(image.id);
            if (!made) return [`${id}: a close picture is ${image.id}, which no asset builds`];
            return made.width === image.width && made.height === image.height
                ? []
                : [
                      `${id}: a close picture says ${image.id} is ${image.width}x${image.height}, built ${made.width}x${made.height}`,
                  ];
        }),
    ]);
}

/* every close picture image one asset's location and shared layers name (MAP-605) */
function closeUpImagesOf(outputs: readonly AssetOutput[]): CloseUpImage[] {
    const layers = outputs.flatMap(output => {
        if (output.kind === 'location') return output.location.map?.layers ?? [];
        if (output.kind === 'sharedLayers') return output.layers;
        return [];
    });
    return layers.flatMap(layer =>
        Object.values(layer.closeUp?.cells ?? {}).flatMap(cell => cell.images),
    );
}
