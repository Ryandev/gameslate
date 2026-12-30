import { selectMapLayer, type GameManifest, type Position3D } from '@mabelguide/sdk';

type LocationMap = NonNullable<GameManifest['locations'][string]['map']>;

/**
 * Whether the player's position is in a room's own units: the floor it is on (chosen by its room
 * number, shifted or not) carries `roomShift` (MAP-618). A route start, a distance or a bearing
 * made from such a position and a world point would be wrong, so those callers skip it.
 */
export function playerInRoomUnits(
    map: LocationMap | undefined,
    position: Position3D | null | undefined,
): boolean {
    if (!map || !position) return false;
    const { layerId } = selectMapLayer(map, position, null, 0);
    return map.layers.find(l => l.id === layerId)?.roomShift !== undefined;
}
