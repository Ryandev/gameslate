import { z } from 'zod';
import { duplicates } from '../arrays.js';
import { CatalogueIdSchema } from '../catalogue/id.js';
import { ConditionSchema } from '../condition-schema.js';

/*
 * The things to use in a room (a switch, the block it raises), for the chat's ROOM section
 * (CHAT-20 to CHAT-22). The catalogue says what each kind is, in the pack's own words;
 * a floor of a map built on the player's PC says which are where, by kind, with no words of its own.
 */

/** The longest text of a kind: each line goes whole or not at all (CHAT-24). */
export const ROOM_THING_TEXT_MAX = 300;
const NAME_MAX = 60;

const Text = z.string().min(1).max(ROOM_THING_TEXT_MAX);
const Name = z.string().min(1).max(NAME_MAX);

/** One kind of thing to use, declared once in the catalogue (`roomThings`). */
export const RoomThingKindSchema = z
    .object({
        id: CatalogueIdSchema,
        /** what the player would call it: "Green floor switch" */
        name: Name,
        /** what works it: "a Goron pound" */
        workedBy: Text.optional(),
        /** what using it does */
        does: Text.optional(),
        /** what else matters, such as how long it lasts */
        note: Text.optional(),
        /** the words for its state: "pressed" and "not pressed"; none, "used" and "not used" */
        states: z.object({ used: Name, unused: Name }).strict().optional(),
        /** it rises and sinks as it is worked, so the chat says no height for it */
        moves: z.literal(true).optional(),
        /** the id of the Ref entry that says how it is worked */
        reference: CatalogueIdSchema.optional(),
    })
    .strict();
export type RoomThingKind = z.infer<typeof RoomThingKindSchema>;

/** One of them in a room, on a floor of a built map (`things`). */
export const RoomThingSchema = z
    .object({
        /** its own id, unique in the place */
        id: z.string().min(1).max(64),
        /** a `roomThings` id of the catalogue; one the catalogue lacks is left out */
        kind: CatalogueIdSchema,
        room: z.number().int(),
        world: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
        /** when it is there at all; unmet leaves it out, unknown doesn't */
        when: ConditionSchema.optional(),
        /** when it is used (pressed, raised, open); not read is never "not used" */
        usedWhen: ConditionSchema.optional(),
        /** below spoiler level 3 it is left out until this holds */
        revealWhen: ConditionSchema.optional(),
        /** the ids of the things in the same room that using it changes */
        changes: z.array(z.string().min(1).max(64)).min(1).max(8).optional(),
        /** a way on: what stands in it while that is used (raised, shut), and the things in the same
         * room whose working moves it out of the way */
        barredBy: z
            .array(
                z
                    .object({
                        thing: z.string().min(1).max(64),
                        until: z.array(z.string().min(1).max(64)).min(1).max(4).optional(),
                    })
                    .strict(),
            )
            .min(1)
            .max(4)
            .optional(),
    })
    .strict();
export type RoomThing = z.infer<typeof RoomThingSchema>;

/** What is wrong with a catalogue's kinds: an id twice, or a Ref entry that isn't there. */
export function roomThingProblems(
    kinds: readonly RoomThingKind[] | undefined,
    referenceIds: ReadonlySet<string>,
): string[] {
    return [
        ...duplicates((kinds ?? []).map(k => k.id)).map(id => `duplicate room thing id "${id}"`),
        ...(kinds ?? [])
            .filter(k => k.reference !== undefined && !referenceIds.has(k.reference))
            .map(k => `room thing ${k.id}: unknown reference entry "${k.reference}"`),
    ];
}
