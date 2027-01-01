import type { FilteredHint } from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/**
 * A written hint as this level may show it (SPOILERS-15, #1422): none at "Only what I've found";
 * otherwise its parts in order (1, 2, 3) up to the first that names something unseen, so a
 * harmless first part is kept where a later one is held back. A hint whose own fields (not its
 * parts) name something unseen, or whose first part does, is left out whole.
 */
export function hintForLevel(scope: SpoilerScope, hint: FilteredHint): FilteredHint | null {
    if (scope.level === 'found') return null;
    const { availableTiers, ...rest } = hint;
    if (scope.namesUnseen(JSON.stringify(rest))) return null;
    const { 1: first, 2: second, 3: third } = availableTiers;
    if (scope.namesUnseen(first)) return null;
    if (second === undefined || scope.namesUnseen(second))
        return { ...rest, availableTiers: { 1: first } };
    if (third === undefined || scope.namesUnseen(third)) {
        return { ...rest, availableTiers: { 1: first, 2: second } };
    }
    return hint;
}
