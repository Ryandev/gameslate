/*
 * A paired device's name (docs/specs/pairing.md, PAIRING-137 to 140): the kind the PC guessed from
 * its browser ("iPhone · Safari"), and the name the player may give it. The typed name is text from
 * one device shown on others and in a terminal, so the guess always stands beside it.
 */

/** The most characters a typed name holds, counted as the player sees them typed (code points). */
export const DEVICE_NAME_MAX = 40;

/** What a device is called in a sentence: the typed name with the guess beside it, else the guess. */
export function deviceLabel(d: { name: string; givenName?: string }): string {
    return d.givenName === undefined ? d.name : `${d.givenName} (${d.name})`;
}
