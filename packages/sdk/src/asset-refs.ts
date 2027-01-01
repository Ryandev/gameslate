import type { CloseUpImage } from './map/close-up-schema.js';
import type { AssetOutput } from './assets.js';
import type { AssetOutputWire } from './assets-schema.js';

/*
 * The rules the core's asset writer (packages/daemon/src/assets/writer.ts) holds a game's assets
 * to beyond each output's own shape, exported so a plugin's test asks the core's rule rather than
 * a copy of it (mabelguide-ps1 copied the writer's layer rule into `plugin/valid-output.ts` until
 * sdk 0.7.3).
 */

/** The file a floorplan output is written to: what a location's map layer names as its `svg`. */
export const floorplanFile = (id: string): string => `maps/${id}.svg`;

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
    const named = outputs.flatMap(o =>
        o.kind === 'location'
            ? (o.location.map?.layers ?? []).map(layer => layer.svg)
            : o.kind === 'sharedLayers'
              ? o.layers.map(layer => layer.svg)
              : [],
    );
    return [...new Set(named.filter(svg => !own.has(svg)))];
}

/** One asset's outputs, as its asset code built them. */
export interface AssetBuild {
    id: string;
    outputs: readonly AssetOutput[];
}

/* every close picture image one asset's location and shared layers name (MAP-605) */
export function closeUpImagesOf(outputs: readonly AssetOutput[]): CloseUpImage[] {
    const layers = outputs.flatMap(o =>
        o.kind === 'location'
            ? (o.location.map?.layers ?? [])
            : o.kind === 'sharedLayers'
              ? o.layers
              : [],
    );
    return layers.flatMap(layer =>
        Object.values(layer.closeUp?.cells ?? {}).flatMap(cell => cell.images),
    );
}
