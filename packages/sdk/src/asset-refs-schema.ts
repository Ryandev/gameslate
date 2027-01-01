import { isValidAssetOutput } from './assets-schema.js';
import { closeUpImagesOf, floorplanFile, floorplansFromOtherAssets } from './asset-refs.js';
import type { AssetBuild } from './asset-refs.js';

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
