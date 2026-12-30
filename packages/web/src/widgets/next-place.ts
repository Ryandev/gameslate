import type { NextStep } from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/** The step's area, or its chapter's, or where the player stands, and whether it may be named:
 * visited, or here (SPOILERS-55). */
export function nextPlace(scope: SpoilerScope, next: Pick<NextStep, 'step' | 'chapter'>) {
    const where = next.step.locationId ?? next.chapter.locationId ?? scope.here;
    const visited = where !== undefined && (scope.visited.has(where) || scope.here === where);
    return { where, visited };
}
