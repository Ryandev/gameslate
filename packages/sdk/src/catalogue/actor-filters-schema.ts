import { z } from 'zod';
import { PackConditionSchema } from '../condition-schema.js';
import { CatalogueIdSchema } from './id.js';
import { MAX_ACTOR_FILTERS } from './actor-filters.js';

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
export const ActorFiltersSchema = z.array(ActorFilterSchema).min(1).max(MAX_ACTOR_FILTERS);
