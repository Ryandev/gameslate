import { describe, expect, it } from 'vitest';
import { isKeptName, readTypedName } from './given-name.js';

const ESC = '\u001b';

describe('a typed device name (PAIRING-138)', () => {
    it.each([
        ['a plain name', 'Joshua’s iPhone', 'Joshua’s iPhone'],
        ['spaces at the ends', '  Living room iPad  ', 'Living room iPad'],
        ['one character', 'J', 'J'],
        ['40 characters', 'x'.repeat(40), 'x'.repeat(40)],
        ['40 pictures, each two units long', '🎮'.repeat(40), '🎮'.repeat(40)],
        ['a joined emoji', 'Kids 👨‍👩‍👧', 'Kids 👨‍👩‍👧'],
        ['a colour heart', 'Mum ❤️', 'Mum ❤️'],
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
