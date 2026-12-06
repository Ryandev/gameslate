import type { MapLandmark } from '@gameslate/sdk';
import { categoryShownFor } from '../pinVisibility.js';
import { mapOptionsFromSaved } from '../prefs.js';

/*
 * One table for every place that offers pins outside the map (chat chips, the nudge): a pin
 * in a category the player doesn't show is never offered. `spoilers` starts hidden, like a
 * pack's upcoming mission targets; `caches` starts shown.
 */

const GAME_ID = 'g';
const PIN_CATEGORIES = [
    { id: 'spoilers', label: 'Spoilers', shownByDefault: false },
    { id: 'caches', label: 'Caches', shownByDefault: true },
];

export interface PinCategoryCase {
    name: string;
    category: Pick<MapLandmark, 'category'>;
    /** the player's toggles, keyed like `MapOptions.pinCategories` */
    choices: Record<string, boolean>;
    offered: boolean;
}

export const PIN_CATEGORY_CASES: PinCategoryCase[] = [
    { name: 'hidden by default', category: { category: 'spoilers' }, choices: {}, offered: false },
    {
        name: 'hidden by default, turned on by the player',
        category: { category: 'spoilers' },
        choices: { 'g:spoilers': true },
        offered: true,
    },
    { name: 'shown by default', category: { category: 'caches' }, choices: {}, offered: true },
    {
        name: 'shown by default, turned off by the player',
        category: { category: 'caches' },
        choices: { 'g:caches': false },
        offered: false,
    },
    { name: 'without a category', category: {}, choices: {}, offered: true },
];

export function categoryShownForCase(c: PinCategoryCase): (category: string) => boolean {
    return categoryShownFor({
        gameId: GAME_ID,
        pinCategories: PIN_CATEGORIES,
        mapOptions: mapOptionsFromSaved({ pinCategories: c.choices }),
    });
}
