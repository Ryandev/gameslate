import { useCallback, useMemo } from 'react';
import { actorsInDrawnCells, type EnemyActor, type GameState, type MapLayer } from '@gameslate/sdk';
import { actorsOnFloor, roomsCoveredLive } from '../map/liveActors.js';
import type { MapOptions } from '../map/map-types.js';
import { logUnnamedCells } from '../map/unnamed-cell-log.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { isSharedFloor, ownFloors } from '../session/sharedLayers.js';

/* keeps the actor's type, so a placed enemy stays placed */
const unhurt = <T extends EnemyActor>({ health: _health, ...actor }: T): Omit<T, 'health'> => actor;

/** Live actors on this floor, and the rooms they cover (static actor pins there would repeat them). */
export function useLiveActors(
    gameState: GameState | null,
    mapOptions: Pick<MapOptions, 'showEnemies' | 'showNpcs' | 'showHealthBars'>,
    activeLayer: MapLayer,
    layers: readonly MapLayer[],
) {
    const { level } = useSpoilers().scope;
    /* a shared floor (the whole map) takes no live actor and is no floor of the place's own: its
     * height would split the place's floors in two (MAP-509) */
    const own = useMemo(() => ownFloors(layers), [layers]);
    const onShared = isSharedFloor(activeLayer);
    const allMapRooms = useMemo(() => new Set(own.flatMap(l => l.rooms)), [own]);
    const floorCount = own.length;
    /* MAP-151: an actor in a cell the level hides is not drawn, and covers no static pin: that
     * pin goes by its own cell, so it neither vanishes to tell the actor is there nor shows early. */
    const drawn = useCallback(
        (actors: readonly EnemyActor[]) => {
            logUnnamedCells(actors, layers);
            return actorsInDrawnCells(actors, layers, gameState, level);
        },
        [layers, gameState, level],
    );
    const { showEnemies, showHealthBars } = mapOptions;
    const enemies = useMemo(() => {
        if (!showEnemies || !gameState?.enemies || onShared) return [];
        const onFloor = actorsOnFloor(
            drawn(gameState.enemies),
            activeLayer,
            floorCount,
            allMapRooms,
        );
        /* MAP-194: "Health bars" off draws no bar under a hurt enemy: the pin gets no health */
        return showHealthBars === false ? onFloor.map(unhurt) : onFloor;
    }, [
        onShared,
        showEnemies,
        showHealthBars,
        gameState?.enemies,
        drawn,
        activeLayer,
        floorCount,
        allMapRooms,
    ]);
    const npcs = useMemo(
        () =>
            mapOptions.showNpcs !== false && gameState?.npcs && !onShared
                ? actorsOnFloor(drawn(gameState.npcs), activeLayer, floorCount, allMapRooms)
                : [],
        [
            mapOptions.showNpcs,
            gameState?.npcs,
            onShared,
            drawn,
            activeLayer,
            floorCount,
            allMapRooms,
        ],
    );
    const playerRoomId = gameState?.position?.roomId;
    const npcCoveredRooms = useMemo(
        () => roomsCoveredLive(gameState?.npcs && drawn(gameState.npcs), playerRoomId),
        [gameState?.npcs, drawn, playerRoomId],
    );
    const enemyCoveredRooms = useMemo(
        () => roomsCoveredLive(gameState?.enemies && drawn(gameState.enemies), playerRoomId),
        [gameState?.enemies, drawn, playerRoomId],
    );
    return { enemies, npcs, npcCoveredRooms, enemyCoveredRooms };
}
