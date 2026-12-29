import { DEVICE_NAME_MAX } from '@gameslate/sdk';

/*
 * The rule a typed device name must pass on the PC (docs/specs/pairing.md, PAIRING-138). The name
 * comes from one device and is shown on others and in the PC's terminal, where an escape code
 * could rewrite the question before a yes, and a text-direction character turn a line round.
 */

/** What a name that breaks the rule is told. */
export const DEVICE_NAME_REFUSED = `A name is 1 to ${DEVICE_NAME_MAX} characters, with no line breaks or hidden characters.`;

/* control and format characters (escape, line feed, text direction, tags), line and paragraph
 * separators, half of a pair, private use, and the letters that draw nothing */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}]/u;
/* what emoji and some scripts can't be written without: the two joiners and the two variation
 * selectors that pick a plain or a colour picture */
const NEEDED = /\u200C|\u200D|\uFE0E|\uFE0F/g;
/* a letter, digit, sign or picture: something to see; the blank Braille cell is a sign that isn't */
const SEEN = /[\p{L}\p{N}\p{P}\p{S}]/u;
const BLANK = /\u2800/g;

export type TypedName = { kind: 'name'; name: string } | { kind: 'cleared' } | { kind: 'refused' };

/** A typed name as it will be kept: spaces at its ends dropped; `cleared` when nothing is left. A
 * hidden character is refused, not removed, wherever it stands: a line break at the end too. */
export function readTypedName(typed: string): TypedName {
    if (HIDDEN.test(typed.replace(NEEDED, ''))) return { kind: 'refused' };
    const name = typed.trim();
    if (name === '') return { kind: 'cleared' };
    if ([...name].length > DEVICE_NAME_MAX) return { kind: 'refused' };
    return SEEN.test(name.replace(BLANK, '')) ? { kind: 'name', name } : { kind: 'refused' };
}

/** Whether a name read from the PC's own file is one the rule would have kept. */
export function isKeptName(name: string): boolean {
    const read = readTypedName(name);
    return read.kind === 'name' && read.name === name;
}
