import { z } from 'zod';
import { AssetIdSchema } from '../assets.js';
import {
    ConditionSchema,
    evaluate,
    type ConditionResult,
    type EvaluationContext,
} from '../condition.js';
import type { GameState } from '../types.js';
import { saveReadIn } from '../spoilers.js';
import { CatalogueIdSchema } from '../catalogue/id.js';

/*
 * The file a catalogue names as its `actorNotes` (sdk 0.7.0, MAP-20): what the player's own game
 * data says of each kind of enemy or actor (its HP, what hurts it, what it drops), built by the
 * plugin's asset code on the player's PC and never committed (data-licensing.md). Keyed by
 * `actorLabelToSlug` of the label its live dot or pin carries. The core draws them on the pin's
 * card; nothing in them goes to the chat.
 */

const Text = z.string().min(1).max(80);
/* a sentence or a run of places, which a `stats` value (80) is too short for */
const Long = z.string().min(1).max(400);
const Words = z.array(Text).min(1).max(20);

export const ActorDropSchema = z
    .object({
        /** what it drops, as the game names it */
        item: Text,
        /** the catalogue item it is, so an item's card can name the enemies that drop it (QUEST-100,
         * sdk 0.47.0); `item` stays the text the enemy's card draws and is never matched */
        itemId: CatalogueIdSchema.optional(),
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
        /** the story has come to where it lives, which is no record of a meeting: while it holds the
         * name, picture, places and drops may show, with no tick and no count (QUEST-103) */
        namedWhen: ConditionSchema.optional(),
        /** until it may be named, Ref's list has no "?" in its place and counts it nowhere: that it is
         * still to come is itself a secret, as a boss's may be (QUEST-108). Needs one of the two
         * above; does nothing in a list whose `namesSafe` names everybody */
        absentUntilNamed: z.literal(true).optional(),
        /** its picture: the id of an `image` output of `purpose: 'actor'` the game's asset code
         * builds, drawn on its Ref row and its card once built (QUEST-11, sdk 0.9.0). Several
         * actors may name one picture: a list entry and the live dot of its name */
        picture: AssetIdSchema.optional(),
        /** where it is met, one line a group ("Skills 1-2: E1M1-E1M7"), drawn first as the Where
         * line (design rule 10); longer than a `stats` value may be (QUEST-13, sdk 0.22.0) */
        where: z.array(Long).min(1).max(8).optional(),
        /** the choices of the Ref list's filters it belongs to, by filter id (QUEST-21, sdk
         * 0.33.0): `{ kind: ['boss'], area: ['a', 'b'] }`, several choices of one filter allowed
         * (an enemy met in two areas); `actorFilterEntryProblems` checks the ids */
        filters: z.record(CatalogueIdSchema, z.array(CatalogueIdSchema).min(1).max(20)).optional(),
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
        /** a sentence on how to fight it, drawn last, after the labelled lines (QUEST-13, sdk
         * 0.22.0) */
        tip: Long.optional(),
    })
    .strict()
    .refine(a => !a.absentUntilNamed || a.seenWhen !== undefined || a.namedWhen !== undefined, {
        message: 'absentUntilNamed needs seenWhen or namedWhen: nothing would ever name it',
    });
export type ActorFacts = z.infer<typeof ActorFactsSchema>;

/**
 * Whether the game's record or the story lets an actor be named below the Everything level
 * (QUEST-106): `met` while `seenWhen` or `namedWhen` holds, `unknown` with neither, or where none
 * holds and one can't be read, and always while no save is read.
 */
export function actorNamed(
    facts: Pick<ActorFacts, 'seenWhen' | 'namedWhen'>,
    state: GameState | null,
    ctx: EvaluationContext = {},
): ConditionResult {
    const opens = [facts.seenWhen, facts.namedWhen].filter(c => c !== undefined);
    if (state === null || !saveReadIn(state) || opens.length === 0) return 'unknown';
    return evaluate({ any: opens }, state, ctx);
}

export const ActorNotesFileSchema = z.object({
    /** by actor key (`actorLabelToSlug`) */
    actors: z.record(z.string(), ActorFactsSchema),
});
export type ActorNotesFile = z.infer<typeof ActorNotesFileSchema>;
