import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { type N64Button, type N64Pad, parseN64InputLog, readBk2, readZipEntry } from './bk2.js';
import type { M64Movie, M64Sample } from './m64.js';
import {
    checkPass,
    inputLine,
    inputLog,
    m64ToBk2,
    parsePassFrames,
    samplesText,
    storedZip,
} from './m64-bk2.js';

const pad = (x: number, y: number, ...buttons: N64Button[]): N64Pad => ({
    x,
    y,
    buttons: new Set(buttons),
});
const IDLE = pad(0, 0);
const START = pad(0, 0, 'Start');
const A = pad(0, 0, 'A');

/* Super Smash Bros. 6069M's LogKey, as BizHawk 2.9.1 wrote it (player 1's part): 1.x logged
 * C Right before C Left */
const BIZHAWK_291_LOG_KEY =
    'LogKey:#Reset|Power|#P1 X Axis|P1 Y Axis|P1 A Up|P1 A Down|P1 A Left|P1 A Right|P1 DPad U|P1 DPad D|P1 DPad L|P1 DPad R|P1 Start|P1 Z|P1 B|P1 A|P1 C Up|P1 C Down|P1 C Left|P1 C Right|P1 L|P1 R|';

describe('a .m64 as a .bk2 input log', () => {
    it("writes BizHawk's line: no reset, the power when cycled, the stick, each button's mnemonic", () => {
        expect(inputLine(IDLE)).toBe('|..|    0,    0,..................|');
        expect(inputLine(pad(-128, 127, 'DPad U', 'Start', 'A', 'C Right', 'L', 'R'))).toBe(
            '|..| -128,  127,....U...S..A...rlr|',
        );
        expect(inputLine(IDLE, true)).toBe('|.P|    0,    0,..................|');
    });

    it("writes BizHawk 2.9.1's own LogKey", () => {
        expect(inputLog([], []).split('\r\n')[1]).toBe(BIZHAWK_291_LOG_KEY);
    });

    it("reads back as the samples, through the log's own parser", () => {
        const samples: M64Sample[] = [START, pad(31, -5, 'Z', 'B', 'A', 'C Down', 'C Left')];
        const log = inputLog(
            [
                { sample: 0, polls: 0 },
                { sample: 0, polls: 1 },
                { sample: 1, polls: 1 },
            ],
            samples,
        );
        expect(log.split('\r\n')[0]).toBe('[Input]');
        expect(parseN64InputLog(log).frames.map(f => f.pad)).toEqual([START, START, samples[1]]);
    });

    it('writes a reset as a power cycle on a neutral pad, which the log counts, after the frames that waited for it', () => {
        const log = inputLog(
            [
                { sample: 0, polls: 0 },
                { sample: 0, polls: 'reset' },
                { sample: 1, polls: 1 },
            ],
            ['reset', A],
        );
        expect(log.split('\r\n').slice(2, 4)).toEqual([inputLine(IDLE), inputLine(IDLE, true)]);
        expect(parseN64InputLog(log)).toMatchObject({
            powerFrames: 1,
            frames: [{ pad: IDLE }, { reset: false, pad: IDLE }, { pad: A }],
        });
    });

    it('refuses a frame past the samples', () => {
        expect(() => inputLog([{ sample: 1, polls: 1 }], [A])).toThrow('frame 0 names sample 1');
    });
});

describe('the BizHawk pass', () => {
    it('hands it the samples as `<bits> <x> <y>` lines, and a reset as R', () => {
        expect(samplesText([pad(-3, 127, 'A', 'Start'), 'reset', pad(0, 0, 'L', 'DPad R')])).toBe(
            '144 -3 127\nR\n8193 0 0\n',
        );
    });

    it('reads back the frames it played', () => {
        expect(parsePassFrames('0 0\n0 1\r\n1 2\n3 R\n\n')).toEqual([
            { sample: 0, polls: 0 },
            { sample: 0, polls: 1 },
            { sample: 1, polls: 2 },
            { sample: 3, polls: 'reset' },
        ]);
        expect(() => parsePassFrames('0 1\nx\n')).toThrow('frames.txt line 2');
    });

    it('checks every sample was read in order, and counts frames whose reads wanted two samples', () => {
        const samples: M64Sample[] = [START, START, A, IDLE, START];
        const report = checkPass(
            [
                { sample: 0, polls: 0 },
                { sample: 0, polls: 2 } /* reads START twice, as meant */,
                { sample: 2, polls: 2 } /* meant A then IDLE: gets A twice */,
                { sample: 4, polls: 1 },
            ],
            samples,
        );
        expect(report).toEqual({
            frames: 4,
            multiPollFrames: 2,
            inexactFrames: [2],
            samplesPlayed: 5,
        });
    });

    it("stops a frame's reads at a reset, which takes a frame of its own after those that waited", () => {
        const samples: M64Sample[] = [A, 'reset', START];
        expect(
            checkPass(
                [
                    { sample: 0, polls: 3 },
                    { sample: 1, polls: 0 },
                    { sample: 1, polls: 0 },
                    { sample: 1, polls: 'reset' },
                    { sample: 2, polls: 1 },
                ],
                samples,
            ),
        ).toMatchObject({ frames: 5, multiPollFrames: 0, samplesPlayed: 3 });
    });

    it("stops a frame's reads at the movie's end", () => {
        expect(checkPass([{ sample: 0, polls: 3 }], [A])).toMatchObject({
            multiPollFrames: 0,
            samplesPlayed: 1,
        });
    });

    it.each([
        [
            'a sample out of order',
            [{ sample: 1, polls: 1 }],
            [A, A],
            /frame 0 set sample 1, but sample 0 was next/,
        ],
        [
            'a reset on a pad',
            [{ sample: 0, polls: 'reset' as const }],
            [A],
            /pressed reset for sample 0, which is a pad/,
        ],
        [
            'a read while waiting on a reset',
            [{ sample: 0, polls: 1 }],
            ['reset' as const],
            /frame 0 read the pad 1 times waiting on reset sample 0/,
        ],
    ])('refuses %s', (_, frames, samples, message) => {
        expect(() => checkPass(frames, samples)).toThrow(message);
    });
});

describe('the .bk2 file', () => {
    it('is a zip any reader opens: stored entries with their CRCs', () => {
        const zip = storedZip([
            ['a.txt', Buffer.from('hello')],
            ['b/c.txt', Buffer.from('world!')],
        ]);
        expect(readZipEntry(zip, 'a.txt').toString()).toBe('hello');
        expect(readZipEntry(zip, 'b/c.txt').toString()).toBe('world!');
        /* the central directory's CRC of the first entry, as an unzip checks it */
        const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
        expect(zip.readUInt32LE(central + 16)).toBe(zlib.crc32(Buffer.from('hello')));
        expect(zip.readUInt16LE(zip.length - 22 + 10)).toBe(2);
    });

    it('opens as the movie: header for the ROM and the BizHawk, frames as the pass played them', () => {
        const movie: M64Movie = {
            viCount: 3,
            rerecords: 27,
            romName: 'F-ZERO X',
            romCrc: Buffer.alloc(4),
            country: 0x45,
            author: 'Lord Tom',
            description: 'Death Race',
            samples: [START, A],
        };
        const bk2 = readBk2(
            m64ToBk2({
                movie,
                frames: [
                    { sample: 0, polls: 0 },
                    { sample: 0, polls: 1 },
                    { sample: 1, polls: 1 },
                ],
                bizhawkVersion: '2.9.1',
                romSha1: 'abc123',
                gameName: 'F-ZERO X',
                source: 'lordtom-fzerox-deathrace.m64',
            }),
        );
        expect(Object.fromEntries(bk2.header)).toEqual({
            MovieVersion: 'BizHawk v2.0',
            Author: 'Lord Tom',
            emuVersion: 'Version 2.9.1',
            OriginalEmuVersion: 'Version 2.9.1',
            Platform: 'N64',
            GameName: 'F-ZERO X',
            SHA1: 'ABC123',
            Core: 'Mupen64Plus',
            rerecordCount: '27',
        });
        expect(bk2.frames.map(f => f.pad)).toEqual([START, START, A]);
    });
});
