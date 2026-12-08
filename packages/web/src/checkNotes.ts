import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { MapLandmark } from '@gameslate/sdk';

/*
 * Per-pin names and requirements from a pack's locally generated notes file (OoT: check-notes.json,
 * built on the player's PC from Ship of Harkinian's own data; never committed), by location id
 * and pin id.
 */

const CheckNoteSchema = z.object({
    name: z.string(),
    needs: z.array(z.array(z.string())).optional(),
});
export type CheckNote = z.infer<typeof CheckNoteSchema>;

const LocationNotesSchema = z.record(z.string(), CheckNoteSchema);
export type CheckNotes = Record<string, z.infer<typeof LocationNotesSchema>>;

const CheckNotesFileSchema = z.object({ locations: z.record(z.string(), LocationNotesSchema) });

/** A notes file's notes, or null when it doesn't parse (one built before contract 4 doesn't). */
export function parseCheckNotes(raw: unknown): CheckNotes | null {
    const parsed = CheckNotesFileSchema.safeParse(raw);
    return parsed.success ? parsed.data.locations : null;
}

/** The note for a pin of this location, by the pin's id. */
export function findCheckNote(
    notes: CheckNotes | null,
    locationId: string | undefined,
    lm: MapLandmark | null | undefined,
): CheckNote | null {
    if (!lm || !notes || locationId === undefined) return null;
    return notes[locationId]?.[lm.id] ?? null;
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

/** Loads the notes file when the pack declares one; absent until extracted on the PC. */
export function useCheckNotes(
    gameId: string | null,
    file: string | undefined,
    refreshKey: number,
): CheckNotes | null {
    const [notes, setNotes] = useState<CheckNotes | null>(null);
    useEffect(() => {
        setNotes(null);
        if (!gameId || !file) return;
        let cancelled = false;
        fetch(`/local-assets/${gameId}/${file}`, { cache: 'no-cache' })
            .then(r => (r.ok ? r.json() : null))
            .then((body: unknown) => {
                if (body === null || cancelled) return;
                const parsed = parseCheckNotes(body);
                /* a broken notes file must be visible, not silently note-less */
                if (!parsed) console.error(`${file} is invalid: rebuild it in the cog (⚙)`);
                else setNotes(parsed);
            })
            .catch(() => undefined /* not extracted yet: pins keep their plain labels */);
        return () => {
            cancelled = true;
        };
    }, [gameId, file, refreshKey]);
    return notes;
}
