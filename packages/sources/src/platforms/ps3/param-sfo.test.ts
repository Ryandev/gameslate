import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseParamSfo, PS3_BUILD_ID, ps3BuildId, ps3TitleOf } from './param-sfo.js';
import { fakeParamSfo, fakePs3GameSfo } from './testing/ps3-fakes.js';

/* testing/param.sfo is hand-made (a made-up title, written byte by byte from the format's
 * layout, not by fakeParamSfo), so the parser and the fake's writer are each checked against it */
const GOLDEN = new Uint8Array(fs.readFileSync(new URL('./testing/param.sfo', import.meta.url)));

describe('parseParamSfo', () => {
    it('reads every value of a hand-made PARAM.SFO', () => {
        expect(Object.fromEntries(parseParamSfo(GOLDEN))).toEqual({
            APP_VER: '01.02',
            CATEGORY: 'DG',
            PARENTAL_LEVEL: 5,
            TITLE: 'Test Game: Ünïcode',
            TITLE_ID: 'TEST00001',
            VERSION: '01.00',
        });
    });

    it('reads what the fake writes as it reads the hand-made file', () => {
        const values = Object.fromEntries(parseParamSfo(GOLDEN));
        expect(Object.fromEntries(parseParamSfo(fakeParamSfo(values)))).toEqual(values);
    });

    const corrupt = (edit: (bytes: Uint8Array, view: DataView) => void) => {
        const bytes = GOLDEN.slice();
        edit(bytes, new DataView(bytes.buffer));
        return bytes;
    };

    it.each([
        ['a file too short for its header', GOLDEN.slice(0, 12), /no \\0PSF header/],
        ['another magic', corrupt(b => b.set([0x7f, 0x45], 0)), /no \\0PSF header/],
        [
            'more entries than the tables hold',
            corrupt((_, v) => v.setUint32(16, 100, true)),
            /overlap or run past/,
        ],
        [
            'a data table past the end',
            corrupt((_, v) => v.setUint32(12, 0x10000, true)),
            /overlap or run past/,
        ],
        [
            'a value longer than its room, inside the file',
            corrupt((_, v) => v.setUint32(20 + 4, 9, true)),
            /APP_VER's value runs past/,
        ],
        [
            'a value past the end of the file',
            corrupt((_, v) => v.setUint32(20 + 12, 0x1000, true)),
            /APP_VER's value runs past/,
        ],
        [
            'an unknown format',
            corrupt((_, v) => v.setUint16(20 + 2, 0x0999, true)),
            /APP_VER has an unknown format 0x999/,
        ],
        [
            'an integer that is not 4 bytes',
            corrupt((_, v) => v.setUint32(20 + 2 * 16 + 4, 2, true)),
            /PARENTAL_LEVEL is an integer of 2 bytes/,
        ],
        [
            'a key with no end in its table',
            corrupt((_, v) => v.setUint16(20, 0x38, true)),
            /runs past the key table/,
        ],
        [
            'a key listed twice',
            corrupt((_, v) => v.setUint16(20 + 16, 0, true)),
            /APP_VER is listed twice/,
        ],
        ['a file bigger than any PARAM.SFO', new Uint8Array(70_000), /no \\0PSF header/],
    ])('refuses %s', (_, bytes, message) => {
        expect(() => parseParamSfo(bytes)).toThrow(message);
    });

    it('refuses a file bigger than any PARAM.SFO even with its header', () => {
        const big = new Uint8Array(70_000);
        big.set(GOLDEN);
        expect(() => parseParamSfo(big)).toThrow(/more than 65536/);
    });

    it('reads a string stored without its NUL (format 0x0004), filling its room or not', () => {
        /* VERSION, the sixth entry: "01.00" in a room of 8 */
        const special = corrupt((_, v) => v.setUint16(20 + 5 * 16 + 2, 0x0004, true));
        expect(parseParamSfo(special).get('VERSION')).toBe('01.00');
        const full = corrupt((b, v) => {
            v.setUint16(20 + 5 * 16 + 2, 0x0004, true);
            v.setUint32(20 + 5 * 16 + 4, 8, true);
            b.set(new TextEncoder().encode('01.00abc'), b.length - 8);
        });
        expect(parseParamSfo(full).get('VERSION')).toBe('01.00abc');
    });

    it('refuses a string that is not UTF-8', () => {
        const bytes = fakeParamSfo({ TITLE: 'xx' });
        bytes.set([0xff, 0xfe], bytes.length - 4);
        expect(() => parseParamSfo(bytes)).toThrow(/TITLE isn't UTF-8/);
    });
});

describe('ps3TitleOf', () => {
    it('names the title id, the version and the name, and the build id they make', () => {
        const title = ps3TitleOf(parseParamSfo(GOLDEN));
        expect(title).toEqual({
            titleId: 'TEST00001',
            appVersion: '01.02',
            title: 'Test Game: Ünïcode',
        });
        expect(ps3BuildId(title)).toBe('TEST00001.01.02');
        expect(PS3_BUILD_ID.test(ps3BuildId(title))).toBe(true);
    });

    it.each([
        ['TITLE_ID', { APP_VER: '01.00', TITLE: 'x' }, /no TITLE_ID/],
        ['APP_VER', { TITLE_ID: 'TEST00001', TITLE: 'x' }, /no APP_VER/],
        ['TITLE', { TITLE_ID: 'TEST00001', APP_VER: '01.00' }, /no TITLE/],
    ])('refuses a PARAM.SFO without %s', (_, values, message) => {
        expect(() => ps3TitleOf(parseParamSfo(fakeParamSfo(values)))).toThrow(message);
    });

    it.each([
        ['a title id of another form', fakePs3GameSfo('TEST0001'), /TITLE_ID isn't of the form/],
        [
            'a version of another form',
            fakePs3GameSfo('TEST00001', '1.0'),
            /APP_VER isn't of the form/,
        ],
        [
            'a title id given as a number',
            fakeParamSfo({ TITLE_ID: 1, APP_VER: '01.00', TITLE: 'x' }),
            /no TITLE_ID/,
        ],
    ])('refuses %s', (_, bytes, message) => {
        expect(() => ps3TitleOf(parseParamSfo(bytes))).toThrow(message);
    });
});
