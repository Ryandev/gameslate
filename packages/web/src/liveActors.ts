import type { EnemyActor, MapLayer } from '@gameslate/sdk';

/* Live NPCs and enemies streamed from the game's memory: which floor shows them, and which rooms
 * they cover (where the registry's static actor pins would be duplicates). */

/** Actors on this floor: not in a room another floor owns, and (multi-floor maps) within its height. */
export function actorsOnFloor<T extends EnemyActor>(
    actors: readonly T[],
    floor: Pick<MapLayer, 'rooms' | 'yRange'>,
    floorCount: number,
    allRooms: ReadonlySet<number>,
): T[] {
    const rooms = new Set(floor.rooms);
    return actors.filter(a => {
        if (
            a.roomId !== undefined &&
            rooms.size > 0 &&
            allRooms.has(a.roomId) &&
            !rooms.has(a.roomId)
        ) {
            return false;
        }
        /* Height only tells floors apart: on a one-floor map it would just hide actors that hover or
         * sit outside a loose yRange (e.g. Ganondorf floating over his arena). */
        if (floor.yRange && floorCount > 1) {
            const [yLo, yHi] = floor.yRange;
            const margin = Math.max(4, (yHi - yLo) * 0.2);
            if (a.y < yLo - margin || a.y > yHi + margin) return false;
        }
        return true;
    });
}

/** The player's room and every room with a live actor; empty when actors aren't streamed at all. */
export function roomsCoveredLive(
    actors: readonly EnemyActor[] | undefined,
    playerRoomId: number | undefined,
): Set<number> {
    const rooms = new Set<number>();
    if (actors === undefined) return rooms;
    if (playerRoomId !== undefined) rooms.add(playerRoomId);
    for (const a of actors) if (a.roomId !== undefined) rooms.add(a.roomId);
    return rooms;
}
