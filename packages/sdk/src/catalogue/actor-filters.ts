import type { Condition } from '../condition.js';
import { duplicates } from '../arrays.js';
import type { ActorNotesFile } from '../map/actor-notes.js';
import type { ActorFilter, ActorFilterChoice } from './actor-filters-schema.js';

/** The places a choice stands for: its `locationIds`, its `locationId`, or none (QUEST-98). */
export function choicePlaces(
    choice: Pick<ActorFilterChoice, 'locationId' | 'locationIds'>,
): string[] {
    return choice.locationIds ?? (choice.locationId === undefined ? [] : [choice.locationId]);
}

/** at most this many kinds of filter on one list, so the chips stay a few rows */
export const MAX_ACTOR_FILTERS = 6;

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
