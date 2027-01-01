import {
    actorLabelToSlug,
    ActorNotesFileSchema,
    effectiveLandmarkKind,
    type ActorFacts,
    type ActorNotesFile,
    type MapLandmark,
} from '@mabelguide/sdk';
import { fetchLocalNotes, useLocalNotes, type NotesLoad } from './checkNotes.js';

/*
 * What each kind of enemy or actor is (HP, weaknesses, drops), from the file a pack declares as
 * its `actorNotes`, built from the player's own game data (MAP-20). Drawn on a pin's card; never
 * sent to the chat.
 */

export type ActorNotes = ActorNotesFile['actors'];

export const ACTOR_NOTES_UNREADABLE =
    "This game's enemy facts can't be read: rebuild them in the cog (⚙).";

function readActorNotes(raw: unknown, file: string) {
    const parsed = ActorNotesFileSchema.safeParse(raw);
    if (parsed.success) return { notes: parsed.data.actors, problem: null };
    console.error(`${file} is invalid`, parsed.error);
    return { notes: null, problem: ACTOR_NOTES_UNREADABLE };
}

export function fetchActorNotes(gameId: string, file: string): Promise<NotesLoad<ActorNotes>> {
    return fetchLocalNotes(gameId, file, readActorNotes, ACTOR_NOTES_UNREADABLE);
}

/** The pack's actor facts, once built. */
export function useActorNotes(
    gameId: string | null,
    file: string | undefined,
    refreshKey: number,
): NotesLoad<ActorNotes> {
    return useLocalNotes(gameId, file, refreshKey, fetchActorNotes);
}

/** An actor note's picture (QUEST-11), by the `picture` it names. */
export type ActorPictureSrc = (picture: string | undefined) => string | null;

/** A picture the player's assets haven't built (yet) is none, never a broken image. `rev` is
 * the build's, so a rebuilt picture under the same id isn't the phone's cached one. */
export function makeActorPictureSrc(
    gameId: string | null | undefined,
    built: ReadonlySet<string> | undefined,
    ext: 'webp' | 'png',
    rev: string | undefined,
): ActorPictureSrc {
    const query = rev ? `?r=${rev}` : '';
    return picture =>
        gameId && picture && built?.has(picture)
            ? `/local-assets/${gameId}/actors/${picture}.${ext}${query}`
            : null;
}

/** A live actor's or an actor pin's entry: its key and facts, by the entry it names or else its
 * label's actor key; only an enemy or NPC has any. */
export function findActorFacts(
    notes: ActorNotes | null,
    lm: MapLandmark | null | undefined,
): { key: string; facts: ActorFacts } | undefined {
    if (!notes || !lm) return undefined;
    const kind = effectiveLandmarkKind(lm);
    if (kind !== 'enemy' && kind !== 'npc') return undefined;
    const key = actorNotesKey(notes, lm);
    const facts = key === undefined ? undefined : notes[key];
    return key === undefined || facts === undefined ? undefined : { key, facts };
}

/** The notes entry of an actor: the one it names, else its label's key; none when the file lacks
 * both, and none for one the game calls "?" (MAP-302, MAP-632), whatever it names. The one place the
 * key is worked out: the card's facts and the token's picture use it. */
export function actorNotesKey(
    notes: ActorNotes,
    lm: Pick<MapLandmark, 'label' | 'notes'>,
): string | undefined {
    if (lm.label === '?') return undefined;
    if (lm.notes !== undefined && Object.hasOwn(notes, lm.notes)) return lm.notes;
    const key = actorLabelToSlug(lm.label);
    return Object.hasOwn(notes, key) ? key : undefined;
}
