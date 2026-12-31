import {
    evaluate,
    spoilerKey,
    type Condition,
    type EvaluationContext,
    type GameState,
    type ReferenceRow,
    type SpoilerLevel,
    type SpoilerView,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/* What the app's spoiler setting lets a use of the pad say (PADREF-39, PADREF-43, PADREF-47,
 * PADREF-100 to PADREF-103). */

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

/** The condition as it would read with `items` held. Any other item is left to the state, so one not
 * read stays unknown. */
function withHeld(c: Condition, items: readonly string[]): Condition {
    if ('has' in c) return items.includes(c.has) ? { all: [] } : c;
    if ('all' in c) return { all: c.all.map(part => withHeld(part, items)) };
    if ('any' in c) return { any: c.any.map(part => withHeld(part, items)) };
    if ('not' in c) return { not: withHeld(c.not, items) };
    /* every other condition reads no item */
    return c;
}

/**
 * A row's view on the pad. One held back by nothing but its own `needs` (its reveal is met as soon
 * as they are held) is drawn whole at the level "everything" and is masked below it (PADREF-100,
 * PADREF-101). A story line or a cast mixed into the reveal still holds it back at every level
 * (PADREF-102), and so does a reveal that only holds while its needs are missing: a pack's own "?"
 * row, whose place the page's own takes (PADREF-103).
 */
export const padRowView =
    (level: SpoilerLevel, state: GameState | null, ctx: EvaluationContext) =>
    (row: Pick<ReferenceRow, 'revealWhen' | 'needs'>): SpoilerView => {
        const { revealWhen, needs } = row;
        if (revealWhen === undefined || needs === undefined)
            return rowRevealed(row, state, ctx) ? 'shown' : 'withheld';
        if (state === null) return 'withheld';
        /* results are shared by condition object, and these are made anew on each draw */
        const once = { ...ctx, shared: new Map() };
        if (evaluate(withHeld(revealWhen, needs), state, once) !== 'met') return 'withheld';
        const now = evaluate(revealWhen, state, ctx);
        if (now === 'met' || level === 'all') return 'shown';
        /* not read is not "not found yet": the "?" would claim it */
        return now === 'unmet' ? 'masked' : 'withheld';
    };

/** Whether a needed item is known not to be held: one not read is not called missing. */
export const padNeedMissing =
    (state: GameState | null, ctx: EvaluationContext) =>
    (itemId: string): boolean =>
        state !== null && evaluate({ has: itemId }, state, ctx) === 'unmet';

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
