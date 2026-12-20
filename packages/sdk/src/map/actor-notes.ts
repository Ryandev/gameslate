import { z } from 'zod';
import { AssetIdSchema } from '../assets.js';
import { ConditionSchema } from '../condition.js';

/*
 * The file a catalogue names as its `actorNotes` (sdk 0.7.0, MAP-20): what the player's own game
 * data says of each kind of enemy or actor (its HP, what hurts it, what it drops), built by the
 * plugin's asset code on the player's PC and never committed (data-licensing.md). Keyed by
 * `actorLabelToSlug` of the label its live dot or pin carries. The core draws them on the pin's
 * card; nothing in them goes to the chat.
 */

const Text = z.string().min(1).max(80);
const Words = z.array(Text).min(1).max(20);

export const ActorDropSchema = z
    .object({
        /** what it drops, as the game names it */
        item: Text,
        /** the chance a defeat drops it, 0 < chance <= 1; absent when the game gives none */
        chance: z.number().gt(0).max(1).optional(),
        /** the game's own record that the player has had this drop (a rare-drop bit): ticked on
         * the card once it holds; absent when the game keeps none (QUEST-12, sdk 0.11.0) */
        hadWhen: ConditionSchema.optional(),
    })
    .strict();
export type ActorDrop = z.infer<typeof ActorDropSchema>;

export const ActorFactsSchema = z
    .object({
        /** its name as the game gives it, for the Ref list of them (QUEST-09, sdk 0.8.0); a pin's
         * card is titled by the pin */
        name: Text.optional(),
        /** the game's own record that the player has met it (a bestiary or enemy-list
         * bit): below spoiler level 3 the Ref list names it once this holds (QUEST-10, sdk 0.8.0) */
        seenWhen: ConditionSchema.optional(),
        /** its picture: the id of an `image` output of `purpose: 'actor'` the game's asset code
         * builds, drawn on its Ref row and its card once built (QUEST-11, sdk 0.9.0). Several
         * actors may name one picture: a list entry and the live dot of its name */
        picture: AssetIdSchema.optional(),
        hp: z.number().int().nonnegative().optional(),
        /** other numbers the game keeps (Attack, Defence, EXP), in the game's own words */
        stats: z
            .array(z.object({ label: Text, value: Text }).strict())
            .max(12)
            .optional(),
        weakTo: Words.optional(),
        resists: Words.optional(),
        immuneTo: Words.optional(),
        absorbs: Words.optional(),
        drops: z.array(ActorDropSchema).min(1).max(12).optional(),
    })
    .strict();
export type ActorFacts = z.infer<typeof ActorFactsSchema>;

export const ActorNotesFileSchema = z.object({
    /** by actor key (`actorLabelToSlug`) */
    actors: z.record(z.string(), ActorFactsSchema),
});
export type ActorNotesFile = z.infer<typeof ActorNotesFileSchema>;
