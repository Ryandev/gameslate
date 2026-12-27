import { placeLayers, type GameManifest, type MapLayer } from '@gameslate/sdk';

const SHARED = 'shared';

/** Whether a floor is one the game declares once for its places (`sharedLayers`), as the Map
 * has it: a picture of the world that no place's own coordinates fit (MAP-509). */
export const isSharedFloor = (layer: object): boolean =>
    SHARED in layer && Reflect.get(layer, SHARED) === true;

/** The place's own floors: those that are not shared. */
export const ownFloors = <L extends MapLayer>(layers: readonly L[]): L[] => {
    const own = layers.filter(l => !isSharedFloor(l));
    return own.length > 0 ? own : [...layers];
};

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
            loc.map
                ? {
                      ...loc,
                      map: { ...loc.map, layers: markShared(manifest, id, loc.map.layers.length) },
                  }
                : loc,
        ]),
    );
    return { ...rest, locations };
}

/* a place's floors, those it is offered from `sharedLayers` marked as shared */
function markShared(manifest: GameManifest, placeId: string, ownCount: number): MapLayer[] {
    return placeLayers(manifest, placeId).map((l, i) =>
        i < ownCount ? l : { ...l, [SHARED]: true },
    );
}
