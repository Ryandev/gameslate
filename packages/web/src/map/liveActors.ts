import { isPlaced, type EnemyActor, type MapLayer, type PlacedActor } from '@mabelguide/sdk';

/* Live NPCs and enemies streamed from the game's memory: which floor shows them, and which rooms
 * they cover (where the registry's static actor pins would be duplicates). */

type FloorSpan = Pick<MapLayer, 'id' | 'rooms' | 'yRange'>;

/**
 * Actors on this floor, one of the place's own `floors` (MAP-577). A room only one floor lists
 * settles it, however high the actor is. Otherwise height does, between the floors that list the
 * room (every floor, when none does); an actor whose room is known is never lost between them.
 */
export function actorsOnFloor<T extends EnemyActor>(
    actors: readonly T[],
    floor: Pick<MapLayer, 'id'>,
    floors: readonly FloorSpan[],
): Array<T & PlacedActor> {
    /* a boss with no position (MAP-230) is on no floor: it has no marker */
    return actors.filter(isPlaced).filter(a => floorsOf(a, floors).some(f => f.id === floor.id));
}

function floorsOf({ y, roomId }: PlacedActor, floors: readonly FloorSpan[]): readonly FloorSpan[] {
    const listing = roomId === undefined ? [] : floors.filter(f => f.rooms.includes(roomId));
    if (listing.length === 1) return listing;
    const among = listing.length > 0 ? listing : floors;
    const within = among.filter(f => withinFloorHeight(y, f, floors.length));
    /* with no room, nothing says the actor is on a floor at all: height alone decides */
    if (within.length > 0 || roomId === undefined) return within;
    return [...among].sort((a, b) => heightGap(y, a) - heightGap(y, b)).slice(0, 1);
}

/** How far `y` is outside the floor's height range; 0 within it, or when it gives none. */
function heightGap(y: number, { yRange }: Pick<MapLayer, 'yRange'>): number {
    return yRange ? Math.max(yRange[0] - y, y - yRange[1], 0) : 0;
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
