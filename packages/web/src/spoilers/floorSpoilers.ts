import { isFloorWithheld, type GameState, type MapLayer, type SpoilerLevel } from '@gameslate/sdk';

/*
 * The floors the Map's floor list draws at a spoiler level (SPOILERS-36): one whose `revealWhen`
 * doesn't hold is left out below level 3, so no button or option names it. The floor shown stays
 * listed, since the player has seen it. With no state read, no reveal holds.
 */
export function floorsDrawn<T extends Pick<MapLayer, 'id' | 'revealWhen'>>(
    floors: readonly T[],
    shownId: string,
    level: SpoilerLevel,
    state: GameState | null,
): T[] {
    return floors.filter(
        f =>
            f.id === shownId ||
            f.revealWhen === undefined ||
            level === 'all' ||
            (state !== null && !isFloorWithheld(level, f, state)),
    );
}
