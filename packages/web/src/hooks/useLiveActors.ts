import { useMemo } from 'react';
import type { GameState, MapLayer } from '@gameslate/sdk';
import { actorsOnFloor, roomsCoveredLive } from '../map/liveActors.js';
import type { MapOptions } from '../map/map-types.js';

/** Live actors on this floor, and the rooms they cover (static actor pins there would repeat them). */
export function useLiveActors(
    gameState: GameState | null,
    mapOptions: Pick<MapOptions, 'showEnemies' | 'showNpcs'>,
    activeLayer: MapLayer,
    layers: readonly MapLayer[],
) {
    const allMapRooms = useMemo(() => new Set(layers.flatMap(l => l.rooms)), [layers]);
    const floorCount = layers.length;
    const enemies = useMemo(
        () =>
            mapOptions.showEnemies && gameState?.enemies
                ? actorsOnFloor(gameState.enemies, activeLayer, floorCount, allMapRooms)
                : [],
        [mapOptions.showEnemies, gameState?.enemies, activeLayer, floorCount, allMapRooms],
    );
    const npcs = useMemo(
        () =>
            mapOptions.showNpcs !== false && gameState?.npcs
                ? actorsOnFloor(gameState.npcs, activeLayer, floorCount, allMapRooms)
                : [],
        [mapOptions.showNpcs, gameState?.npcs, activeLayer, floorCount, allMapRooms],
    );
    const playerRoomId = gameState?.position?.roomId;
    const npcCoveredRooms = useMemo(
        () => roomsCoveredLive(gameState?.npcs, playerRoomId),
        [gameState?.npcs, playerRoomId],
    );
    const enemyCoveredRooms = useMemo(
        () => roomsCoveredLive(gameState?.enemies, playerRoomId),
        [gameState?.enemies, playerRoomId],
    );
    return { enemies, npcs, npcCoveredRooms, enemyCoveredRooms };
}
