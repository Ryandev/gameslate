import {
    isFloorWithheld,
    type EvaluationContext,
    type GameState,
    type MapLayer,
    type SpoilerLevel,
} from '@mabelguide/sdk';

/*
 * The floors the Map's floor list draws at a spoiler level (SPOILERS-36): one whose `revealWhen`
 * doesn't hold is left out below level 3, so no button or option names it. With no state read, no
 * reveal holds. `ctx` resolves its `{ mission }` conditions (SPOILERS-40).
 */
export function floorWithheld(
    floor: Pick<MapLayer, 'revealWhen'>,
    level: SpoilerLevel,
    state: GameState | null,
    ctx: EvaluationContext = {},
): boolean {
    if (floor.revealWhen === undefined || level === 'all') return false;
    return state === null || isFloorWithheld(level, floor, state, ctx);
}

/** The floors listed: those not withheld, and the `keepIds` floors, which the player has seen (the
 * one shown, and the one they stand on). */
export function floorsDrawn<T extends Pick<MapLayer, 'id' | 'revealWhen'>>(
    floors: readonly T[],
    keepIds: readonly string[],
    {
        level,
        state,
        ctx = {},
    }: { level: SpoilerLevel; state: GameState | null; ctx?: EvaluationContext },
): T[] {
    return floors.filter(f => keepIds.includes(f.id) || !floorWithheld(f, level, state, ctx));
}
