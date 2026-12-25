import { isPlaced, type EnemyActor, type MapLayer, type PlacedActor } from '@gameslate/sdk';

/* Live NPCs and enemies streamed from the game's memory: which floor shows them, and which rooms
 * they cover (where the registry's static actor pins would be duplicates). */

/** Actors on this floor: not in a room another floor owns, and (multi-floor maps) within its height. */
export function actorsOnFloor<T extends EnemyActor>(
    actors: readonly T[],
    floor: Pick<MapLayer, 'rooms' | 'yRange'>,
    floorCount: number,
    allRooms: ReadonlySet<number>,
): Array<T & PlacedActor> {
    const rooms = new Set(floor.rooms);
    /* a boss with no position (MAP-230) is on no floor: it has no marker */
    return actors.filter(isPlaced).filter(a => {
        if (
            a.roomId !== undefined &&
            rooms.size > 0 &&
            allRooms.has(a.roomId) &&
            !rooms.has(a.roomId)
        ) {
            return false;
        }
        return withinFloorHeight(a.y, floor, floorCount);
    });
}

/** Whether height `y` is on this floor, with a margin; always on a one-floor map. */
export function withinFloorHeight(
    y: number,
    floor: Pick<MapLayer, 'yRange'>,
    floorCount: number,
): boolean {
    /* Height only tells floors apart: on a one-floor map it would just hide actors that hover or
     * sit outside a loose yRange (e.g. Ganondorf floating over his arena). */
    if (!floor.yRange || floorCount <= 1) return true;
    const [yLo, yHi] = floor.yRange;
    const margin = Math.max(4, (yHi - yLo) * 0.2);
    return y >= yLo - margin && y <= yHi + margin;
}

/** The player's room and every room with a live actor; empty when actors aren't streamed at all. */
export function roomsCoveredLive(
    actors: readonly EnemyActor[] | undefined,
    playerRoomId: number | undefined,
): Set<number> {
    const rooms = new Set<number>();
    if (actors === undefined) return rooms;
    if (playerRoomId !== undefined) rooms.add(playerRoomId);
    /* one with no position (MAP-230) covers no room: no marker stands there */
    for (const a of actors) if (isPlaced(a) && a.roomId !== undefined) rooms.add(a.roomId);
    return rooms;
}
