import {
    playerWorldPosition,
    selectMapLayer,
    type GameManifest,
    type MapLayer,
    type Position3D,
} from '@mabelguide/sdk';

type LocationMap = NonNullable<GameManifest['locations'][string]['map']>;

/**
 * Where the player is as a world point on the floor they are on, the frame the pins are in
 * (MAP-624): on a floor with `roomShift` their spot moved by their room's shift, and none when
 * the room is not in the table. Every distance, bearing, route start and note takes this and
 * never `state.position`, which is in the room's own units there. Without the field it is the
 * position itself.
 */
export function playerWorldOn(
    layer: MapLayer,
    position: Position3D | null | undefined,
): Position3D | null {
    if (!position) return null;
    return playerWorldPosition(layer, position) ?? null;
}

/** `playerWorldOn` for the floor the player's room picks on a place's map; no map, the position. */
export function playerWorld(
    map: LocationMap | undefined,
    position: Position3D | null | undefined,
): Position3D | null {
    if (!position) return null;
    if (!map) return position;
    const { layerId } = selectMapLayer(map, position, null, 0);
    const layer = map.layers.find(l => l.id === layerId);
    return layer ? playerWorldOn(layer, position) : position;
}
