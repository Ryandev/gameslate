import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { MapLandmark } from '@gameslate/sdk';

/*
 * Pin names and requirements from the file a pack declares as its `pinNotes` (generated on the
 * player's PC, never committed), by location id and pin id.
 */

const CheckNoteSchema = z.object({
    name: z.string(),
    needs: z.array(z.array(z.string())).optional(),
});
export type CheckNote = z.infer<typeof CheckNoteSchema>;

const LocationNotesSchema = z.record(z.string(), CheckNoteSchema);
export type CheckNotes = Record<string, z.infer<typeof LocationNotesSchema>>;

const CheckNotesFileSchema = z.object({ locations: z.record(z.string(), LocationNotesSchema) });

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

export type CheckNotesRead =
    { notes: CheckNotes; problem: null } | { notes: null; problem: string };

/** A notes file's notes, or what the player should hear when they can't be used. */
export function readCheckNotes(raw: unknown, file: string): CheckNotesRead {
    const parsed = CheckNotesFileSchema.safeParse(raw);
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
    return note?.name ?? lm.label;
}

export interface CheckNotesLoad {
    notes: CheckNotes | null;
    /** why a notes file that is there can't be used; null when it can, or isn't built yet */
    problem: string | null;
}
const NOT_LOADED: CheckNotesLoad = { notes: null, problem: null };

/** Loads the notes file when the pack declares one; absent until extracted on the PC. */
export function useCheckNotes(
    gameId: string | null,
    file: string | undefined,
    refreshKey: number,
): CheckNotesLoad {
    const [load, setLoad] = useState<CheckNotesLoad>(NOT_LOADED);
    useEffect(() => {
        setLoad(NOT_LOADED);
        if (!gameId || !file) return;
        let cancelled = false;
        fetch(`/local-assets/${gameId}/${file}`, { cache: 'no-cache' })
            .then(r => (r.ok ? r.json() : null))
            .then((body: unknown) => {
                if (body === null || cancelled) return;
                /* a broken notes file must be visible, not silently note-less */
                setLoad(readCheckNotes(body, file));
            })
            .catch(() => undefined /* not extracted yet: pins keep their plain labels */);
        return () => {
            cancelled = true;
        };
    }, [gameId, file, refreshKey]);
    return load;
}
