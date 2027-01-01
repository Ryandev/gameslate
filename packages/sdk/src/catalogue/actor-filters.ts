import { z } from 'zod';
import { PackConditionSchema } from '../condition-schema.js';
import type { Condition } from '../condition.js';
import { duplicates } from '../arrays.js';
import { CatalogueIdSchema } from './id.js';
import type { ActorNotesFile } from '../map/actor-notes.js';

/*
 * The filters on Ref's list of enemies (QUEST-20, QUEST-21, sdk 0.33.0): the pack names each
 * kind of filter and its choices (boss or not; the area an enemy is met in), and each entry in
 * the actor-notes file says which choices it belongs to (`ActorFactsSchema.filters`). The app
 * knows no kind by name, so a new kind is more data and no app change.
 */

const Id = CatalogueIdSchema;

export const ActorFilterChoiceSchema = z
    .object({
        id: Id,
        /** the chip's text */
        label: z.string().min(1).max(40),
        /** the choice is offered below spoiler level 3 once this holds (an area reached): an
         * area not reached is not named by its chip (QUEST-22) */
        revealWhen: PackConditionSchema.optional(),
        /** the state's `locationId` this choice stands for, so a filter that `startsOnHere` opens
         * on the area the player is in */
        locationId: z.string().min(1).optional(),
        /** several `locationId`s one choice stands for (a boss room and the floors around it);
         * never together with `locationId` (QUEST-98) */
        locationIds: z.array(z.string().min(1)).min(1).optional(),
    })
    .strict()
    .refine(c => c.locationId === undefined || c.locationIds === undefined, {
        message: 'a choice names locationId or locationIds, not both',
    });
export type ActorFilterChoice = z.infer<typeof ActorFilterChoiceSchema>;

/** The places a choice stands for: its `locationIds`, its `locationId`, or none (QUEST-98). */
export function choicePlaces(
    choice: Pick<ActorFilterChoice, 'locationId' | 'locationIds'>,
): string[] {
    return choice.locationIds ?? (choice.locationId === undefined ? [] : [choice.locationId]);
}

export const ActorFilterSchema = z
    .object({
        id: Id,
        /** what the row of chips is for, said to a screen reader ("Area") */
        label: z.string().min(1).max(40),
        choices: z.array(ActorFilterChoiceSchema).min(1).max(80),
        /** the list opens on the choice whose `locationId` is where the player is, when one is */
        startsOnHere: z.literal(true).optional(),
    })
    .strict();
export type ActorFilter = z.infer<typeof ActorFilterSchema>;

/** at most this many kinds of filter on one list, so the chips stay a few rows */
export const MAX_ACTOR_FILTERS = 6;
export const ActorFiltersSchema = z.array(ActorFilterSchema).min(1).max(MAX_ACTOR_FILTERS);

/** the conditions a list's filters hold, labelled for the pack check's messages */
export function actorFilterSites(
    filters: readonly ActorFilter[] | undefined,
): [string, Condition][] {
    return (filters ?? []).flatMap(f =>
        f.choices.flatMap((c): [string, Condition][] =>
            c.revealWhen ? [[`actor filter ${f.id}/${c.id}.revealWhen`, c.revealWhen]] : [],
        ),
    );
}

/** what is wrong with the filters as declared: repeated ids, a "start here" that can't */
export function actorFilterDeclarationProblems(
    filters: readonly ActorFilter[] | undefined,
): string[] {
    const list = filters ?? [];
    return [
        ...duplicates(list.map(f => f.id)).map(d => `duplicate actor filter id "${d}"`),
        ...list.flatMap(f => [
            ...duplicates(f.choices.map(c => c.id)).map(
                d => `actor filter ${f.id}: duplicate choice id "${d}"`,
            ),
            ...(f.startsOnHere && !f.choices.some(c => choicePlaces(c).length > 0)
                ? [`actor filter ${f.id}: starts on here but no choice names a locationId`]
                : []),
        ]),
    ];
}

/**
 * Checks an actor-notes file against the list's filters: an entry may only name a filter the
 * list declares and a choice that filter offers. Run on the file when it is read, since the
 * file is built on the player's PC and the catalogue can't see it.
 */
export function actorFilterEntryProblems(
    filters: readonly ActorFilter[] | undefined,
    file: ActorNotesFile,
): string[] {
    const choices = new Map((filters ?? []).map(f => [f.id, new Set(f.choices.map(c => c.id))]));
    return Object.entries(file.actors).flatMap(([key, facts]) =>
        Object.entries(facts.filters ?? {}).flatMap(([filterId, chosen]) => {
            const offered = choices.get(filterId);
            if (offered === undefined) return [`actor ${key}: unknown filter "${filterId}"`];
            return chosen
                .filter(c => !offered.has(c))
                .map(c => `actor ${key}: filter ${filterId} has no choice "${c}"`);
        }),
    );
}
