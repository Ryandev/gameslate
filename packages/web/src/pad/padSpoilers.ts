import {
    evaluate,
    spoilerKey,
    type EvaluationContext,
    type GameState,
    type ReferenceRow,
    type SpoilerView,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/* What the app's spoiler setting lets a use of the pad say (PADREF-39, PADREF-43, PADREF-47). */

/** A row's `revealWhen`: the row is drawn only once it is met, whatever the level; unmet, unknown
 * and a state not read all hold it back (PADREF-34). */
export function rowRevealed(
    row: Pick<ReferenceRow, 'revealWhen'>,
    state: GameState | null,
    ctx: EvaluationContext,
): boolean {
    if (row.revealWhen === undefined) return true;
    return state !== null && evaluate(row.revealWhen, state, ctx) === 'met';
}

export const padRowView =
    (state: GameState | null, ctx: EvaluationContext) =>
    (row: ReferenceRow): SpoilerView =>
        rowRevealed(row, state, ctx) ? 'shown' : 'withheld';

/**
 * The name a use's needed item is drawn with, or null where the level keeps it back: the page then
 * draws "?". An id is never a name: an item `label` has no name for (it hands back the id) is
 * null at every level.
 */
export const padNeedName =
    (
        scope: SpoilerScope,
        label: (itemId: string) => string,
        state: GameState | null,
        ctx: EvaluationContext,
    ) =>
    (itemId: string): string | null => {
        const name = label(itemId);
        if (name === itemId || name.trim() === '') return null;
        const has = state === null ? 'unknown' : evaluate({ has: itemId }, state, ctx);
        const view = scope.view(
            spoilerKey.item(itemId),
            {
                found: has,
                kind: 'find',
            },
            [name],
        );
        return view === 'shown' ? name : null;
    };
