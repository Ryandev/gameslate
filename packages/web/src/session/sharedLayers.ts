import { placeLayers, type GameManifest } from '@gameslate/sdk';

/**
 * The manifest with the floors the game declares once (`sharedLayers`, MAP-495) put into each
 * place that is offered them (MAP-501): every reader of a place's floors then reads them as its
 * own. A game that declares none is returned as it is.
 */
export function withPlaceLayers(manifest: GameManifest): GameManifest {
    if (manifest.sharedLayers === undefined) return manifest;
    const { sharedLayers: _shared, ...rest } = manifest;
    const locations = Object.fromEntries(
        Object.entries(manifest.locations).map(([id, loc]) => [
            id,
            loc.map ? { ...loc, map: { ...loc.map, layers: placeLayers(manifest, id) } } : loc,
        ]),
    );
    return { ...rest, locations };
}
