import {
    placeLayers,
    type GameManifest,
    type LocationMapConfig,
    type MapLayer,
} from '@mabelguide/sdk';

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
 * The place's map as the Map draws it: its own floors, then the shared ones it is offered
 * (`sharedLayers`, MAP-495, MAP-501), marked as shared. Only what draws the Map, its floor tabs and
 * the reply filter that hides names ask for them; every other reader of the manifest reads a
 * place's own floors, so nothing has to remember to leave them out (MAP-509).
 */
export function withSharedFloors(
    manifest: GameManifest | null,
    placeId: string,
    map: LocationMapConfig,
): LocationMapConfig {
    if (!manifest?.sharedLayers) return map;
    const own = manifest.locations[placeId]?.map?.layers.length ?? map.layers.length;
    const shared = placeLayers(manifest, placeId)
        .slice(own)
        .map(l => ({ ...l, [SHARED]: true }));
    return shared.length === 0 ? map : { ...map, layers: [...map.layers, ...shared] };
}
