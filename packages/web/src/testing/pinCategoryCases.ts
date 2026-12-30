import type { MapLandmark } from '@mabelguide/sdk';
import { categoryOfferedFor, type CategoryShown } from '../map/pinVisibility.js';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import { packData } from './fixtures.js';

/*
 * One table for every place that offers pins outside the map (chat chips, the nudge, reply
 * waypoints, the AI's pin list): a pin in a category the player doesn't show is never offered.
 * `spoilers` starts hidden, like a pack's upcoming mission targets; `caches` starts shown.
 */

const GAME_ID = 'g';
const pack = packData({
    pinCategories: [
        { id: 'spoilers', label: 'Spoilers', shownByDefault: false },
        { id: 'caches', label: 'Caches', shownByDefault: true },
    ],
});

export interface PinCategoryCase {
    name: string;
    category: Pick<MapLandmark, 'category'>;
    /** the player's toggles, keyed like `MapOptions.pinCategories` */
    choices: Record<string, boolean>;
    /** false: the pack is still loading (or failed to), so its category defaults are unknown */
    packLoaded: boolean;
    offered: boolean;
}

const row = (
    name: string,
    category: string | undefined,
    choices: Record<string, boolean>,
    offered: boolean,
): PinCategoryCase => ({
    name,
    category: category === undefined ? {} : { category },
    choices,
    packLoaded: true,
    offered,
});

export const PIN_CATEGORY_CASES: PinCategoryCase[] = [
    row('hidden by default', 'spoilers', {}, false),
    row('hidden by default, turned on by the player', 'spoilers', { 'g:spoilers': true }, true),
    row('shown by default', 'caches', {}, true),
    row('shown by default, turned off by the player', 'caches', { 'g:caches': false }, false),
    row('without a category', undefined, {}, true),
    { ...row('pack not loaded', 'caches', {}, false), packLoaded: false },
    { ...row('pack not loaded, without a category', undefined, {}, true), packLoaded: false },
];

export function categoryShownForCase(c: PinCategoryCase): CategoryShown {
    return categoryOfferedFor({
        gameId: GAME_ID,
        mapOptions: mapOptionsFromSaved({ pinCategories: c.choices }),
        pack: c.packLoaded ? pack : undefined,
    });
}
