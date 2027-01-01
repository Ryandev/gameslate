import { duplicates } from '../arrays.js';
import type { RoomThingKind } from './room-things-schema.js';

/*
 * The things to use in a room (a switch, the block it raises), for the chat's ROOM section
 * (CHAT-20 to CHAT-22). The catalogue says what each kind is, in the pack's own words;
 * a floor of a map built on the player's PC says which are where, by kind, with no words of its own.
 */

/** The longest text of a kind: each line goes whole or not at all (CHAT-24). */
export const ROOM_THING_TEXT_MAX = 300;
export const NAME_MAX = 60;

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
