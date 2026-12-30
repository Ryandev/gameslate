import { z } from 'zod';

/*
 * A paired device's name (docs/specs/pairing.md, PAIRING-137 to 140): the kind the PC guessed from
 * its browser ("iPhone · Safari"), and the name the player may give it. The typed name is text from
 * one device shown on others and in a terminal, so the guess always stands beside it.
 */

/** The most characters a typed name holds, counted as the player sees them typed (code points). */
export const DEVICE_NAME_MAX = 40;

/** POST /api/pairing/rename. `id` is the device to name, sent by the PC and the primary device
 * only: any other device names itself, and which one it is comes from its session. An empty name
 * takes the typed one away. */
export const PairingRenameBodySchema = z
    .object({ id: z.string().max(64).optional(), name: z.string() })
    .strict();

/** What a device is called in a sentence: the typed name with the guess beside it, else the guess. */
export function deviceLabel(d: { name: string; givenName?: string }): string {
    return d.givenName === undefined ? d.name : `${d.givenName} (${d.name})`;
}
