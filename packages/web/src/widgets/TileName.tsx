import type { CSSProperties } from 'react';

/*
 * A name under a small picture (QUEST-107): its lines break at a space or a hyphen first, then
 * before a capital inside a word ("Shadow / Dog"), after its middle dot or before its bracket. The stylesheet draws what is still too wide in
 * smaller letters, by the width `tileNameStyle` gives it.
 */

/* a letter's width in ems in the app's body font, by kind and a little over */
const NARROW_LETTER_EM = 0.38;
const WIDE_LETTER_EM = 0.9;
const LETTER_EM = 0.64;

const letterEm = (letter: string): number => {
    if (/[fijlrtI1'’]/.test(letter)) return NARROW_LETTER_EM;
    return /[mwMWOQ]/.test(letter) ? WIDE_LETTER_EM : LETTER_EM;
};

const SEAM = '\u200b';

/* "ShadowDog" as "Shadow", "Dog", "Iron·Hound" as "Iron·", "Hound" and "Claw(Left)" as "Claw", "(Left)".
 * No look-behind: an older iPad's Safari refuses the whole app for one */
const partsOf = (word: string): string[] =>
    word
        .replace(/(\p{Ll})(\p{Lu})/gu, `$1${SEAM}$2`)
        .replace(/·(?=.)/g, `·${SEAM}`)
        .replace(/(.)\(/g, `$1${SEAM}(`)
        .split(SEAM);

/* each word with the hyphen it ends in, and the spaces between them */
const wordsOf = (name: string): string[] => name.match(/[^\s-]*-+|[^\s-]+|\s+/g) ?? [];

const widthEm = (part: string): number =>
    [...part].reduce((em, letter) => em + letterEm(letter), 0);

/** About how wide the widest part of the name that has no place to break is, in ems. */
export const widestPartEm = (name: string): number =>
    Math.max(0, ...wordsOf(name).flatMap(partsOf).map(widthEm));

/** For the stylesheet: a name is drawn small enough for its widest part (QUEST-107, REFMAN-43). */
export const tileNameStyle = (name: string): CSSProperties & Record<'--word-em', string> => ({
    '--word-em': widestPartEm(name).toFixed(2),
});

/* the word takes a line of its own before it is broken, so its own seam is the last place used */
function Word({ word }: { word: string }) {
    const parts = partsOf(word);
    if (parts.length === 1) return word;
    return (
        <span className="tile-word">
            {parts.map((part, i) => (
                <span key={i}>
                    {i > 0 && <wbr />}
                    {part}
                </span>
            ))}
        </span>
    );
}

export function TileName({ name }: { name: string }) {
    return (
        <span>
            {wordsOf(name).map((word, i) => (
                <Word key={i} word={word} />
            ))}
        </span>
    );
}
