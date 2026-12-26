import { z } from 'zod';
import { PackConditionSchema } from '../condition.js';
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
// prettier-ignore
export const PIN_DONE_WORDS = ['Opened', 'Collected', 'Activated', 'Unlocked', 'Found', 'Beaten'] as const;
export type PinDoneWord = (typeof PIN_DONE_WORDS)[number];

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

/**
 * Status rules for registry map pins the pack knows more about than the registry does
 * (e.g. "an Owl Statue here is activated when owl bit N is set"). A rule applies to every pin it
 * matches; matching fields combine with AND.
 */
export const PinRuleSchema = z
    .object({
        id: Id,
        match: z
            .object({
                at: z.string().min(1).optional(),
                /* the pin's effective kind (objective, poi, npc, …) */
                kind: z.string().min(1).optional(),
                ids: z.array(z.string().min(1)).min(1).optional(),
                label: z.string().min(1).optional(),
                labelContains: z.string().min(1).optional(),
                /** the pin's `storyLayer` (sdk 0.6.0) */
                storyLayer: z.string().min(1).optional(),
            })
            .strict()
            .refine(m => Object.keys(m).length > 0, 'match needs at least one field'),
        collectedBy: PackConditionSchema.optional(),
        /* e.g. an NPC that is only in this room on one day of the cycle */
        hiddenWhen: PackConditionSchema.optional(),
        /* local-assets icon id drawn for the pin when it was extracted on the PC */
        icon: Id.optional(),
        /** the pin is safe to name before it's collected once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** its `context` (what a chest holds) is safe to show before it's collected once this
         * holds (SPOILERS-19, sdk 0.6.0) */
        contextRevealWhen: PackConditionSchema.optional(),
        /** its `holds` line is safe to show once this holds (SPOILERS-45, sdk 0.36.0) */
        holdsRevealWhen: PackConditionSchema.optional(),
        /** the area (location id) the pin is in or leads to, where its map spans several: unvisited,
         * it is unseen (SPOILERS-12, sdk 0.6.0) */
        area: z.string().min(1).optional(),
        /** another name for the pin while `labelWhen` is met (a randomizer's chest is not the plain
         * game's "Boss Key Chest"); plain text, no picture, and the pin's own name still matches
         * `match.label` (MAP-431, sdk 0.43.0) */
        label: z.string().min(1).optional(),
        labelWhen: PackConditionSchema.optional(),
        /** with `label`: the pin's `context` is not shown or given to the AI either, as it may name
         * what the pin holds (MAP-431, sdk 0.43.0) */
        dropContext: z.boolean().optional(),
    })
    .strict()
    .refine(r => (r.label === undefined) === (r.labelWhen === undefined), {
        message: 'label and labelWhen go together',
    })
    .refine(r => r.dropContext === undefined || r.label !== undefined, {
        message: 'dropContext goes with a label',
    })
    .refine(
        r =>
            r.collectedBy ??
            r.hiddenWhen ??
            r.icon ??
            r.revealWhen ??
            r.contextRevealWhen ??
            r.holdsRevealWhen ??
            r.area ??
            r.label,
        'rule needs collectedBy, hiddenWhen, icon, revealWhen, contextRevealWhen, holdsRevealWhen, area or label',
    );
export type PinRule = z.infer<typeof PinRuleSchema>;
