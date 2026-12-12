import { describe, expect, it } from 'vitest';
import { readZipEntry, storedZip } from '../common/zip.js';
import { pressedPsxMovie, readPsxBk2 } from './psx-bk2.js';

/* the LogKeys BizHawk writes for each PS1 core (Nymashock 2.9.1, Octoshock 2.4.2) */
const NYMA_KEY =
    'LogKey:#Disk Index|Power|Reset|Open Tray|Close Tray|#P1 Left Stick Up / Down|P1 Left Stick Left / Right|P1 Right Stick Up / Down|P1 Right Stick Left / Right|P1 D-Pad Up|P1 D-Pad Down|P1 D-Pad Left|P1 D-Pad Right|P1 Select|P1 Start|P1 △|P1 X|P1 □|P1 ○|P1 L1|P1 L2|P1 R1|P1 R2|P1 Left Stick, Button|P1 Right Stick, Button|P1 Analog|';
const NYMA_IDLE = '|    0,....|    1,  128,  128,  128,.................|';
const OCTO_KEY =
    'LogKey:#Disc Select|Open|Close|Reset|#P1 LStick X|P1 LStick Y|P1 RStick X|P1 RStick Y|P1 Up|P1 Down|P1 Left|P1 Right|P1 Select|P1 Start|P1 Square|P1 Triangle|P1 Circle|P1 Cross|P1 L1|P1 R1|P1 L2|P1 R2|P1 L3|P1 R3|P1 MODE|#P2 LStick X|P2 LStick Y|P2 RStick X|P2 RStick Y|P2 Up|P2 Down|P2 Left|P2 Right|P2 Select|P2 Start|P2 Square|P2 Triangle|P2 Circle|P2 Cross|P2 L1|P2 R1|P2 L2|P2 R2|P2 L3|P2 R3|P2 MODE|';
const OCTO_IDLE =
    '|    1,...|  128,  128,  128,  128,.................|  128,  128,  128,  128,.................|';

const HEADER = [
    'MovieVersion BizHawk v2.0',
    'emuVersion Version 2.9.1',
    'Platform PSX',
    'GameName Some Game (USA)',
    'SHA1 074DD6D9',
    'PSX_Firmware_U 0555C6FAE8906F3F09BAF5988F00E55F88E9F30B',
    'Core Nymashock',
];

function movie(opts: { header?: string[]; key?: string; lines?: string[] } = {}): Buffer {
    const lines = opts.lines ?? Array.from({ length: 10 }, () => NYMA_IDLE);
    return storedZip([
        ['Header.txt', Buffer.from(`${(opts.header ?? HEADER).join('\r\n')}\r\n`)],
        [
            'Input Log.txt',
            Buffer.from(
                `[Input]\r\n${opts.key ?? NYMA_KEY}\r\n${lines.join('\r\n')}\r\n[/Input]\r\n`,
            ),
        ],
    ]);
}

const logLines = (zip: Buffer) =>
    readZipEntry(zip, 'Input Log.txt')
        .toString('utf8')
        .split('\r\n')
        .filter(l => l.startsWith('|'));

describe('a PlayStation .bk2', () => {
    it("reads the core, BizHawk's disc hash, the BIOS it was made on and its length", () => {
        const m = readPsxBk2(movie());
        expect(m.core).toBe('Nymashock');
        expect(m.discHash).toBe('074DD6D9');
        expect(m.bios).toEqual({ region: 'U', sha1: '0555c6fae8906f3f09baf5988f00e55f88e9f30b' });
        expect(m.frames).toBe(10);
        expect(m.header.get('GameName')).toBe('Some Game (USA)');
    });

    it('reads an Octoshock movie, and one whose header names no BIOS', () => {
        const header = HEADER.filter(l => !l.startsWith('PSX_Firmware')).map(l =>
            l === 'Core Nymashock' ? 'Core Octoshock' : l,
        );
        const m = readPsxBk2(movie({ header, key: OCTO_KEY, lines: [OCTO_IDLE, OCTO_IDLE] }));
        expect(m.core).toBe('Octoshock');
        expect(m.bios).toBeUndefined();
        expect(m.frames).toBe(2);
    });

    it.each([
        [
            'an N64 movie',
            HEADER.map(l => (l === 'Platform PSX' ? 'Platform N64' : l)),
            /for N64, not PSX/,
        ],
        [
            'another core',
            HEADER.map(l => (l === 'Core Nymashock' ? 'Core Mednafen' : l)),
            /core "Mednafen"/,
        ],
        [
            'a ROM sha1 for a disc hash',
            HEADER.map(l => (l.startsWith('SHA1') ? `SHA1 ${'A'.repeat(40)}` : l)),
            /8-digit/,
        ],
        [
            'two BIOSes',
            [...HEADER, 'PSX_Firmware_J 77B10118D21AC7FFA9B35F9C4FD814DA240EB3E9'],
            /names 2 BIOSes/,
        ],
        [
            'a BIOS hash that is no SHA-1',
            HEADER.map(l => (l.startsWith('PSX_Firmware') ? 'PSX_Firmware_U 1234' : l)),
            /isn't a SHA-1/,
        ],
    ])('refuses %s', (_name, header, message) => {
        expect(() => readPsxBk2(movie({ header }))).toThrow(message);
    });

    it('refuses a log with no player 1 controller', () => {
        expect(() => readPsxBk2(movie({ key: 'LogKey:#Disk Index|Power|' }))).toThrow(
            /no player 1/,
        );
    });
});

describe('presses on a PlayStation movie', () => {
    it("holds a button on player 1's pad from its frame, in either core's column for it", () => {
        const nyma = logLines(pressedPsxMovie(movie(), [{ frame: 3, button: 'Cross', hold: 2 }]));
        /* X is Nymashock's 8th button: D-Pad ×4, Select, Start, △, X */
        expect(nyma[2]).toBe(NYMA_IDLE);
        expect(nyma[3]).toBe('|    0,....|    1,  128,  128,  128,.......P.........|');
        expect(nyma[4]).toBe(nyma[3]);
        expect(nyma[5]).toBe(NYMA_IDLE);
        const octo = logLines(
            pressedPsxMovie(movie({ key: OCTO_KEY, lines: Array(6).fill(OCTO_IDLE) }), [
                { frame: 1, button: 'Cross', hold: 1 },
            ]),
        );
        /* Octoshock's Cross is its 10th: Up Down Left Right Select Start Square Triangle Circle Cross; P2 untouched */
        expect(octo[1]).toBe(
            '|    1,...|  128,  128,  128,  128,.........P.......|  128,  128,  128,  128,.................|',
        );
    });

    it('refuses a press of a button the movie already holds there', () => {
        const held = '|    0,....|    1,  128,  128,  128,.....S...........|';
        const lines = [NYMA_IDLE, held, NYMA_IDLE, NYMA_IDLE, NYMA_IDLE, NYMA_IDLE, NYMA_IDLE];
        expect(() =>
            pressedPsxMovie(movie({ lines }), [{ frame: 2, button: 'Start', hold: 1 }]),
        ).toThrow(/already holds Start at frame 1/);
    });

    it("quiets a window: player 1's buttons up, the axes as the movie has them", () => {
        const busy = '|    0,....|    1,  128,  128,  128,UD..S.T..........|';
        const out = logLines(
            pressedPsxMovie(movie({ lines: Array(5).fill(busy) }), [], [{ frame: 1, through: 2 }]),
        );
        expect(out[0]).toBe(busy);
        expect(out[1]).toBe(NYMA_IDLE);
        expect(out[2]).toBe(NYMA_IDLE);
        expect(out[3]).toBe(busy);
    });

    it('refuses a press past the movie', () => {
        expect(() => pressedPsxMovie(movie(), [{ frame: 9, button: 'Start', hold: 4 }])).toThrow(
            /runs past the movie's 10 frames/,
        );
    });
});
