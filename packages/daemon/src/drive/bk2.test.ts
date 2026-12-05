import { describe, expect, it } from 'vitest';
import { deflatedZip } from '../testing/zip.js';
import { parseN64InputLog, readBk2, readZipEntries, readZipEntry } from './bk2.js';

const LOG_KEY =
    'LogKey:#Reset|Power|#P1 X Axis|P1 Y Axis|P1 A Up|P1 A Down|P1 A Left|P1 A Right|P1 DPad U|P1 DPad D|P1 DPad L|P1 DPad R|P1 Start|P1 Z|P1 B|P1 A|P1 C Up|P1 C Down|P1 C Right|P1 C Left|P1 L|P1 R|';
const NEUTRAL = '|..|    0,    0,..................|';

/** A one-entry-per-file zip, deflated, as BizHawk writes a .bk2. */
const zipOf = (files: Record<string, string>) => deflatedZip(Object.entries(files));

describe('BizHawk N64 input logs', () => {
    it('reads the stick, the buttons by the LogKey, and resets', () => {
        const { frames, powerFrames } = parseN64InputLog(
            [
                '[Input]',
                LOG_KEY,
                NEUTRAL,
                '|r.|   -29,  127,........S..A......|',
                '|..|    5,   -3,............u..l.R|',
                '[/Input]',
            ].join('\r\n'),
        );
        expect(frames).toHaveLength(3);
        expect(frames[0]).toEqual({ reset: false, pad: { x: 0, y: 0, buttons: new Set() } });
        expect(frames[1]).toEqual({
            reset: true,
            pad: { x: -29, y: 127, buttons: new Set(['Start', 'A']) },
        });
        expect(frames[2]?.pad.buttons).toEqual(new Set(['C Up', 'C Left', 'R']));
        expect(frames[2]?.pad).toMatchObject({ x: 5, y: -3 });
        expect(powerFrames).toBe(0);
    });

    it('counts the frames that cycle the power', () => {
        const log = [LOG_KEY, NEUTRAL, '|.P|    0,    0,..................|'].join('\n');
        expect(parseN64InputLog(log)).toMatchObject({
            powerFrames: 1,
            frames: [{}, { reset: false }],
        });
    });

    it("refuses a LogKey without BizHawk's Power column", () => {
        expect(() =>
            parseN64InputLog(`${LOG_KEY.replace('Power|', 'Other|')}\n${NEUTRAL}`),
        ).toThrow();
    });

    it.each([
        ['A Left', '..L...............', { x: -127, y: 9 }],
        ['A Right', '...R..............', { x: 127, y: 9 }],
        ['A Up', 'U.................', { x: 4, y: 127 }],
        ['A Down', '.D................', { x: 4, y: -127 }],
        ['A Up over A Down', 'UD................', { x: 4, y: 127 }],
    ])("turns BizHawk 1.x's %s into the stick", (_name, flags, stick) => {
        const [frame] = parseN64InputLog(`${LOG_KEY}\n|..|    4,    9,${flags}|`).frames;
        expect(frame?.pad).toMatchObject(stick);
        expect(frame?.pad.buttons.size).toBe(0);
    });

    it('reads the stick by name when the LogKey puts Y before X (BizHawk 2.10+)', () => {
        /* 0xwas' Kirby 64 movie (TASVideos 7288M, BizHawk 2.11): `#P1 Y Axis|P1 X Axis` */
        const yFirst = LOG_KEY.replace('#P1 X Axis|P1 Y Axis', '#P1 Y Axis|P1 X Axis');
        const [frame] = parseN64InputLog(`${yFirst}\n|..|   -29,  127,..................|`).frames;
        expect(frame?.pad).toMatchObject({ x: 127, y: -29 });
    });

    it("reads player 1 when other controllers are connected, and counts the frames they're used", () => {
        /* theballaam96's DK64 "no levels early" (TASVideos 7165S) connects P2 and presses Start on it */
        const twoPads =
            LOG_KEY + LOG_KEY.replace(/^LogKey:#Reset\|Power\|/, '').replaceAll('P1 ', 'P2 ');
        const { frames, otherPlayerFrames } = parseN64InputLog(
            [
                twoPads,
                '|..|    0,    0,..................|    0,    0,..................|',
                '|..|   12,  -40,...........A......|    0,    0,........S.........|',
                '|..|    0,    0,..................|    1,  127,..................|',
            ].join('\n'),
        );
        expect(frames).toHaveLength(3);
        expect(frames[1]?.pad).toEqual({ x: 12, y: -40, buttons: new Set(['A']) });
        expect(otherPlayerFrames).toBe(2);
    });

    it('refuses a line that does not match the LogKey', () => {
        expect(() => parseN64InputLog(`${LOG_KEY}\n|..|    0,    0,.....|`)).toThrow(
            /doesn't match the LogKey/,
        );
    });

    it('refuses a log without a LogKey, or not an N64 one', () => {
        expect(() => parseN64InputLog(NEUTRAL)).toThrow(/no LogKey/);
        expect(() => parseN64InputLog('LogKey:#Reset|Power|#P1 Up|P1 Down|')).toThrow(/not an N64/);
    });

    it('reads a .bk2: its header and frames', () => {
        const zip = zipOf({
            'Header.txt': 'MovieVersion BizHawk v2.0.0\nPlatform N64\nSHA1 ABCDEF\n',
            'Input Log.txt': `[Input]\n${LOG_KEY}\n${NEUTRAL}\n${NEUTRAL}\n[/Input]\n`,
        });
        const movie = readBk2(zip);
        expect(movie.header.get('SHA1')).toBe('ABCDEF');
        expect(movie.frames).toHaveLength(2);
        expect(movie.otherPlayerFrames).toBe(0);
        expect(readZipEntry(zip, 'Header.txt').toString()).toMatch(/^MovieVersion/);
        expect(() => readZipEntry(zip, 'Comments.txt')).toThrow(/has no Comments.txt/);
    });

    it('unpacks only the file asked for, and refuses a zip listing a name twice', () => {
        /* method 14 (LZMA) isn't read here: a file packed that way stops only a read of it */
        const zip = deflatedZip([
            ['Comments.txt', 'hi', 14],
            ['Header.txt', 'MovieVersion BizHawk v2.0.0\n'],
        ]);
        expect(readZipEntry(zip, 'Header.txt').toString()).toMatch(/^MovieVersion/);
        expect(() => readZipEntry(zip, 'Comments.txt')).toThrow(/compression method 14/);
        expect(() => readZipEntries(zip)).toThrow(/compression method 14/);
        const twice = deflatedZip([
            ['Header.txt', 'one'],
            ['Header.txt', 'two'],
        ]);
        expect(() => readZipEntry(twice, 'Header.txt')).toThrow(/lists Header.txt twice/);
    });

    it('refuses a movie for another console', () => {
        const zip = zipOf({ 'Header.txt': 'Platform SNES\n', 'Input Log.txt': '' });
        expect(() => readBk2(zip)).toThrow(/for SNES, not N64/);
    });
});
