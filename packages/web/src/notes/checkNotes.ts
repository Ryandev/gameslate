import { useEffect, useState } from 'react';
import { z } from 'zod';
import {
    PinNotesFileSchema,
    type MapLandmark,
    type PinNote,
    type PinNotesFile,
} from '@gameslate/sdk';

/*
 * Pin names and requirements from the file a pack declares as its `pinNotes` (generated on the
 * player's PC, never committed), by location id and pin id.
 */

export type CheckNote = PinNote;
export type CheckNotes = PinNotesFile['locations'];

/* the shape before contract 4 (sdk 0.4.0): notes by chest flag and token mask, not by pin id */
const OlderCheckNotesFileSchema = z.object({
    locations: z.record(
        z.string(),
        z.object({
            chests: z.record(z.string(), z.unknown()),
            gs: z.record(z.string(), z.unknown()),
        }),
    ),
});

/** What the player hears of a notes file that can't be used. */
export const NOTES_OLDER =
    "This game's pin notes were built by an older GameSlate: rebuild them in the cog (⚙) to see them.";
export const NOTES_UNREADABLE = "This game's pin notes can't be read: rebuild them in the cog (⚙).";

export type CheckNotesRead = NotesRead<CheckNotes>;

/** A notes file's notes, or what the player should hear when they can't be used. */
export function readCheckNotes(raw: unknown, file: string): CheckNotesRead {
    const parsed = PinNotesFileSchema.safeParse(raw);
    if (parsed.success) return { notes: parsed.data.locations, problem: null };
    if (OlderCheckNotesFileSchema.safeParse(raw).success)
        return { notes: null, problem: NOTES_OLDER };
    console.error(`${file} is invalid`, parsed.error);
    return { notes: null, problem: NOTES_UNREADABLE };
}

/* own keys only: a location or pin id may be any string, "constructor" included */
const own = <T>(record: Record<string, T>, key: string): T | undefined =>
    Object.hasOwn(record, key) ? record[key] : undefined;

/** The note for a pin of this location, by the pin's id. */
export function findCheckNote(
    notes: CheckNotes | null,
    locationId: string | undefined,
    lm: MapLandmark | null | undefined,
): CheckNote | null {
    if (!lm || !notes || locationId === undefined) return null;
    const loc = own(notes, locationId);
    return (loc && own(loc, lm.id)) ?? null;
}

/** Alternatives joined with "or"; an empty list means the check needs nothing extra. */
export function formatNeeds(needs: string[][] | undefined): string | null {
    if (!needs) return null;
    if (needs.length === 0) return "nothing special once you're in this area";
    return needs.map(alt => alt.join(' · ')).join('  — or —  ');
}

export function checkNoteTitle(lm: MapLandmark, note: CheckNote | null): string {
    /* MAP-435: a pin a rule has renamed keeps that name, not the plain game's the note gives */
    return lm.ownLabel === undefined ? (note?.name ?? lm.label) : lm.label;
}

/** A notes file as loaded: its notes, or why a file that is there can't be used. */
export interface NotesLoad<T> {
    notes: T | null;
    /** why a notes file that is there can't be used; null when it can, or isn't built yet */
    problem: string | null;
}
export type CheckNotesLoad = NotesLoad<CheckNotes>;
type NotesRead<T> = { notes: T; problem: null } | { notes: null; problem: string };
/** A notes file's notes from its JSON, or what the player should hear when they can't be used. */
export type ReadNotes<T> = (raw: unknown, file: string) => NotesRead<T>;

const HTTP_NOT_FOUND = 404;

/**
 * A notes file of a game, generated on the player's PC: a 404, or no answer from the PC, is
 * nothing built yet; any other failure, or a body that isn't JSON, is a file the player must
 * rebuild (`unreadable`); a body `read` refuses says why itself.
 */
export async function fetchLocalNotes<T>(
    gameId: string,
    file: string,
    read: ReadNotes<T>,
    unreadable: string,
): Promise<NotesLoad<T>> {
    const r = await fetch(`/local-assets/${gameId}/${file}`, { cache: 'no-cache' }).catch(
        () => null,
    );
    if (!r || r.status === HTTP_NOT_FOUND) return { notes: null, problem: null };
    if (!r.ok) {
        console.error(`${file}: HTTP ${r.status}`);
        return { notes: null, problem: unreadable };
    }
    const body: unknown = await r.json().catch((e: unknown) => {
        console.error(`${file} is not JSON`, e);
        return undefined;
    });
    return body === undefined ? { notes: null, problem: unreadable } : read(body, file);
}

/** Pin notes: names and requirements for map pins. */
export function fetchCheckNotes(gameId: string, file: string): Promise<CheckNotesLoad> {
    return fetchLocalNotes(gameId, file, readCheckNotes, NOTES_UNREADABLE);
}

/** Loads a notes file when the pack declares one; absent until extracted on the PC. */
export function useLocalNotes<T>(
    gameId: string | null,
    file: string | undefined,
    refreshKey: number,
    load: (gameId: string, file: string) => Promise<NotesLoad<T>>,
): NotesLoad<T> {
    /* the game and file it was loaded for: another's is never shown, not even for the render
     * between a switch and its effect, yet a refresh of the same keeps it (no flicker) */
    const [loaded, setLoaded] = useState<{ gameId: string; file: string; value: NotesLoad<T> }>();
    useEffect(() => {
        if (!gameId || !file) return;
        let cancelled = false;
        void load(gameId, file).then(value => {
            if (!cancelled) setLoaded({ gameId, file, value });
        });
        return () => {
            cancelled = true;
        };
    }, [gameId, file, refreshKey, load]);
    return loaded && loaded.gameId === gameId && loaded.file === file
        ? loaded.value
        : { notes: null, problem: null };
}

/** The pack's pin notes, once built. */
export function useCheckNotes(
    gameId: string | null,
    file: string | undefined,
    refreshKey: number,
): CheckNotesLoad {
    return useLocalNotes(gameId, file, refreshKey, fetchCheckNotes);
}
