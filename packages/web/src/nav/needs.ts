import type { Condition, NavLink } from '@gameslate/sdk';

/*
 * What a shut way waits for. A key is something the player carries: an item held (`has`) or
 * counted (`counter`). Anything else is something done in the place, such as a switch or a room
 * cleared. A lock that's open once unlocked (`any` of its flag or the key) still needs the key.
 */
function carried(c: Condition): boolean {
    if ('has' in c || 'counter' in c) return true;
    if ('all' in c) return c.all.some(carried);
    if ('any' in c) return c.any.some(carried);
    return 'not' in c && carried(c.not);
}

/** Whether a way needs a key, rather than only something done (MAP-81). */
export const needsKey = (l: NavLink): boolean => l.requires !== undefined && carried(l.requires);
