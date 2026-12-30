import { DEVICE_NAME_MAX } from '@mabelguide/sdk';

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
/* a joiner between two things to see, which emoji and some scripts can't be written without; one
 * at an end, beside a space or beside another is only hidden */
const JOINER = /(?<=[\p{L}\p{M}\p{N}\p{P}\p{S}\uFE0F])[\u200C\u200D](?=[\p{L}\p{N}\p{P}\p{S}])/gu;
/* the two selectors that pick a plain or a colour picture, once, straight after it */
const PICKER = /(?<=[\p{N}\p{P}\p{S}])[\uFE0E\uFE0F]/gu;
/* the flags of England, Scotland and Wales: a black flag, the country in tag letters and their end.
 * Any other tag letters could spell a hidden message */
const FLAG =
    /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}/gu;
/* accents piled on one letter run over the lines above and below; no script needs more than this */
const PILED = /\p{M}{7}/u;
/* a letter, digit, sign or picture: something to see; the blank Braille cell is a sign that isn't */
const SEEN = /[\p{L}\p{N}\p{P}\p{S}]/u;
const BLANK = /\u2800/g;

export type TypedName = { kind: 'name'; name: string } | { kind: 'cleared' } | { kind: 'refused' };

/** A typed name as it will be kept: spaces at its ends dropped; `cleared` when nothing is left. A
 * hidden character is refused, not removed, wherever it stands: a line break at the end too. */
export function readTypedName(typed: string): TypedName {
    const plain = typed.replace(FLAG, '\u{1F3F4}').replace(JOINER, '').replace(PICKER, '');
    if (HIDDEN.test(plain) || PILED.test(plain)) return { kind: 'refused' };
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
