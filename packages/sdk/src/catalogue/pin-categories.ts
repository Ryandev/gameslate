import { z } from 'zod';
import { CatalogueIdSchema } from './id.js';

const Id = CatalogueIdSchema;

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
export const PinGlyphSchema = z.enum(PIN_GLYPHS);
export type PinGlyph = z.infer<typeof PinGlyphSchema>;

/** The words a pin can say the game marks it done with (the map's tick, a pin's card). */
export const PIN_DONE_WORDS = ['Opened', 'Collected', 'Activated', 'Unlocked', 'Found'] as const;
export type PinDoneWord = (typeof PIN_DONE_WORDS)[number];

/** A kind of map pin the player can show or hide (e.g. Doom's ammo, health bonuses). */
export const PinCategorySchema = z.object({
    id: Id,
    label: z.string(),
    /** shown until the player says otherwise */
    shownByDefault: z.boolean(),
    /** the map glyph for its pins (absent: the generic item glyph) */
    icon: PinGlyphSchema.optional(),
    /**
     * How many leading sentences of a pin's `context` its spot card shows, so a spoiler (how a
     * secret opens) waits until the player asks the AI, which gets all of it. Absent: the whole
     * context.
     */
    cardSentences: z.number().int().positive().optional(),
    /**
     * What it is called when the game itself marks one of this category's pins done ("Collected"
     * for an emblem, "Activated" for a statue). Absent: "Opened".
     */
    doneWord: z.enum(PIN_DONE_WORDS).optional(),
    /**
     * Its pins stay a place to go once the game marks them done (an opened door, a lift, a
     * shortcut): shown with `doneWord` but still routable and in the AI's list of the map's
     * pins, and not something to find for the spoiler levels (MAP-62, SPOILERS-39).
     */
    stillAPlace: z.boolean().optional(),
});
export type PinCategory = z.infer<typeof PinCategorySchema>;
