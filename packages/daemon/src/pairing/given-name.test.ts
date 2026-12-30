import { describe, expect, it } from 'vitest';
import { isKeptName, readTypedName } from './given-name.js';

const ESC = '\u001b';
/* a black flag, the letters as tags, and the tag that ends them */
const flag = (letters: string) =>
    `\u{1F3F4}${[...letters].map(c => String.fromCodePoint(0xe0000 + (c.codePointAt(0) ?? 0))).join('')}\u{E007F}`;

describe('a typed device name (PAIRING-138)', () => {
    it.each([
        ['a plain name', 'Joshua’s iPhone', 'Joshua’s iPhone'],
        ['spaces at the ends', '  Living room iPad  ', 'Living room iPad'],
        ['one character', 'J', 'J'],
        ['40 characters', 'x'.repeat(40), 'x'.repeat(40)],
        ['40 pictures, each two units long', '🎮'.repeat(40), '🎮'.repeat(40)],
        ['a joined emoji', 'Kids 👨‍👩‍👧', 'Kids 👨‍👩‍👧'],
        ['a colour heart', 'Mum ❤️', 'Mum ❤️'],
        ['a joined emoji with a colour heart in it', '❤️‍🔥', '❤️‍🔥'],
        ['the flag of Scotland', `Mum ${flag('gbsct')}`, `Mum ${flag('gbsct')}`],
        ['a keycap', 'Tablet 2️⃣', 'Tablet 2️⃣'],
        ['a Burmese syllable with five marks', 'မြွှေး', 'မြွှေး'],
        ['an accent written apart', 'Zoe\u0308', 'Zoe\u0308'],
        ['another script', 'טלפון של יוסי', 'טלפון של יוסי'],
        ['a script that needs a joiner', 'می‌خواهم', 'می‌خواهم'],
        ['marks a page would read as code', '<b>&"it"</b>', '<b>&"it"</b>'],
    ])('PAIRING-138: %s is kept', (_what, typed, name) => {
        expect(readTypedName(typed)).toEqual({ kind: 'name', name });
        expect(isKeptName(name)).toBe(true);
    });

    it.each([
        ['nothing', ''],
        ['spaces only', '   '],
    ])('PAIRING-138: %s takes the typed name away', (_what, typed) => {
        expect(readTypedName(typed)).toEqual({ kind: 'cleared' });
    });

    it.each([
        ['41 characters', 'x'.repeat(41)],
        ['an escape code that clears the line', `iPad${ESC}[2K${ESC}[1G`],
        ['an escape code at the end', `iPad ${ESC}`],
        ['the one-byte escape', 'iPad\u009b2K'],
        ['a carriage return', 'iPad\rMake'],
        ['a line break', 'iPad\nThe PC'],
        ['a line break at the end', 'iPad\n'],
        ['a tab', 'iPad\tPC'],
        ['a backspace', 'iPad\b\b\b\b'],
        ['a line separator', 'iPad\u2028PC'],
        ['a paragraph separator', 'iPad\u2029PC'],
        ['a right-to-left override', 'iPad \u202Eenohp'],
        ['a right-to-left isolate', 'iPad \u2067x'],
        ['a right-to-left mark', 'iPad\u200F'],
        ['a zero-width space', 'iP\u200Bad'],
        ['a byte order mark', '\uFEFFiPad'],
        ['a soft hyphen', 'iP\u00ADad'],
        ['tag letters', 'iPad\u{E0041}'],
        ['a flag that spells something else', flag('hello')],
        ['a flag’s letters with no flag', flag('gbeng').slice(2)],
        ['a flag’s letters with no end', flag('gbeng').slice(0, -2)],
        ['a joiner at the end', 'iPad\u200D'],
        ['a joiner at the start', '\u200CiPad'],
        ['a joiner beside a space', 'iPad\u200D 2'],
        ['two joiners in a row', 'iP\u200D\u200Dad'],
        ['a colour picker with no picture', 'iPad\uFE0F'],
        ['two colour pickers in a row', '❤\uFE0F\uFE0F'],
        ['accents piled on a letter', `Z${'\u0301'.repeat(7)}oe`],
        ['half a pair', 'iPad\uD83D'],
        ['a private character', 'iPad\uE000'],
        ['a letter that draws nothing', '\u3164'],
        ['a mark that hides a note', 'iPad\uFFF9PC'],
        ['only a joiner', '\u200D'],
        ['only a blank Braille cell', '\u2800'],
    ])('PAIRING-138: %s is refused, not cleaned', (_what, typed) => {
        expect(readTypedName(typed)).toEqual({ kind: 'refused' });
        expect(isKeptName(typed)).toBe(false);
    });
});
