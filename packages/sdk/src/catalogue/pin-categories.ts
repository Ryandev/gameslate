/**
 * The map glyphs the web app draws (packages/web/src/map/map-glyphs.tsx draws exactly these, and its
 * test fails when the two drift). A pin category names one as its `icon`, so a pack asking for a
 * glyph nobody draws fails its schema instead of quietly drawing as an item.
 */
export const PIN_GLYPHS = [
    'key',
    'weapon',
    'health',
    'armor',
    'ammo',
    'powerup',
    'bonus',
    'secret',
    'enemy',
    'npc',
    'start',
    'exit',
    'door',
    'switch',
    'item',
] as const;

/** The words a pin can say the game marks it done with (the map's tick, a pin's card). */
// prettier-ignore
export const PIN_DONE_WORDS = ['Opened', 'Collected', 'Activated', 'Unlocked', 'Found', 'Beaten'] as const;
export type PinDoneWord = (typeof PIN_DONE_WORDS)[number];
