import { z } from 'zod';

/*
 * The file a catalogue names as its `pinNotes` (sdk 0.4.0): names and requirements for map pins,
 * generated on the player's PC. The plugin's builder writes it and the core reads it, both
 * through this schema, so the two can't drift. Other top-level keys are the plugin's own.
 */

export const PinNoteSchema = z.object({
    /** the pin card's whole title */
    name: z.string(),
    /** alternatives, each a list of requirements; empty means nothing beyond reaching the spot */
    needs: z.array(z.array(z.string())).optional(),
});
export type PinNote = z.infer<typeof PinNoteSchema>;

export const PinNotesFileSchema = z.object({
    /** by location id, then by pin id */
    locations: z.record(z.string(), z.record(z.string(), PinNoteSchema)),
});
export type PinNotesFile = z.infer<typeof PinNotesFileSchema>;
