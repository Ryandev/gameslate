import { describe, expect, it } from 'vitest';
import { storedZip } from '../common/zip.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { psxPlatform } from '@mabelguide/sources/consoles/psx';
import { parsePsxPresses, planPsxTas, psxTasInput } from './psx-tas.js';
import { checkPsxBios, serialRegion } from './psx-bios.js';
import { withoutPath } from '../common/without-path.js';

const SCPH_1001 = {
    sha1: '10155d8d6e6e832d6ea66db9bc098321fb5e8ebf',
    name: 'SCPH-1001, v2.2 12/04/95 A',
    region: 'U' as const,
    bytes: Buffer.alloc(0),
};
const SCPH_5501 = '0555c6fae8906f3f09baf5988f00e55f88e9f30b';

const KEY =
    'LogKey:#Disk Index|Power|Reset|Open Tray|Close Tray|#P1 Left Stick Up / Down|P1 Left Stick Left / Right|P1 Right Stick Up / Down|P1 Right Stick Left / Right|P1 D-Pad Up|P1 D-Pad Down|P1 D-Pad Left|P1 D-Pad Right|P1 Select|P1 Start|P1 △|P1 X|P1 □|P1 ○|P1 L1|P1 L2|P1 R1|P1 R2|P1 Left Stick, Button|P1 Right Stick, Button|P1 Analog|';
const IDLE = '|    0,....|    1,  128,  128,  128,.................|';

function movie(header: string[] = [], frames = 2000): Buffer {
    const head = [
        'emuVersion Version 2.9.1',
        'Platform PSX',
        'SHA1 074DD6D9',
        `PSX_Firmware_U ${SCPH_5501}`,
        'Core Nymashock',
        ...header,
    ];
    return storedZip([
        ['Header.txt', Buffer.from(`${head.join('\n')}\n`)],
        [
            'Input Log.txt',
            Buffer.from(`[Input]\n${KEY}\n${Array(frames).fill(IDLE).join('\n')}\n[/Input]\n`),
        ],
    ]);
}

const plan = (
    flags: Record<string, string>,
    over: { discHash?: string; movieFile?: Buffer; disc?: string } = {},
) =>
    planPsxTas({
        movieFile: over.movieFile ?? movie(),
        disc: over.disc ?? '/home/user/discs/game.cue',
        frameList: '600,1200',
        flags: new Map(Object.entries({ emulator: 'bizhawk', ...flags })),
        bios: SCPH_1001,
        discHash: () => over.discHash ?? '074DD6D9',
        buildIdOf: () => 'SLUS-01040.130240e8',
        read: () => '',
    });

describe('the BIOS a PlayStation replay boots', () => {
    it.each([
        ['SLUS-01040.130240e8', 'U'],
        ['PUPX-93008.1234abcd', 'U'],
        ['SCES-02105.1234abcd', 'E'],
        ['SLED-02435.1234abcd', 'E'],
        ['SLPS-01234.1234abcd', 'J'],
        ['PAPX-90105.1234abcd', 'J'],
    ] as const)('%s boots a %s BIOS', (id, region) => expect(serialRegion(id)).toBe(region));

    it('refuses a serial whose region it does not know', () => {
        expect(() => serialRegion('XXXX-00001.1234abcd')).toThrow(
            /no region known for a XXXX serial/,
        );
    });

    it("plays on the movie's own BIOS without asking", () => {
        expect(
            checkPsxBios(
                { bios: { region: 'U', sha1: SCPH_1001.sha1 } },
                SCPH_1001,
                'U',
                undefined,
            ),
        ).toBe('movie');
    });

    it("refuses another BIOS than the movie's unless --other-bios allow says so", () => {
        const movieBios = { bios: { region: 'U' as const, sha1: SCPH_5501 } };
        expect(() => checkPsxBios(movieBios, SCPH_1001, 'U', undefined)).toThrow(
            new RegExp(
                `made on the BIOS with sha1 ${SCPH_5501}; PSX_BIOS is SCPH-1001.*--other-bios allow`,
            ),
        );
        expect(checkPsxBios(movieBios, SCPH_1001, 'U', 'allow')).toBe('other');
        expect(() => checkPsxBios({ bios: undefined }, SCPH_1001, 'U', undefined)).toThrow(
            /names no BIOS/,
        );
        expect(() => checkPsxBios(movieBios, SCPH_1001, 'U', 'yes')).toThrow(/takes "allow"/);
    });

    it("refuses a BIOS of another region than the disc's, allowed or not", () => {
        expect(() => checkPsxBios({ bios: undefined }, SCPH_1001, 'J', 'allow')).toThrow(
            /boots a J BIOS/,
        );
        /* a movie made on a Japanese BIOS for a US disc is no movie of this disc */
        const japanese = { bios: { region: 'J' as const, sha1: SCPH_5501 } };
        expect(() => checkPsxBios(japanese, SCPH_1001, 'U', 'allow')).toThrow(
            /movie booted a J BIOS, the disc is U/,
        );
    });
});

describe('a PlayStation replay, checked before BizHawk starts', () => {
    it('is planned when the disc is the movie’s and the BIOS is allowed', () => {
        const p = plan({ 'other-bios': 'allow' });
        expect(p).toMatchObject({
            buildId: 'SLUS-01040.130240e8',
            bizhawkVersion: '2.9.1',
            biosIs: 'other',
            targets: [600, 1200],
        });
        expect(p.snapshotDir).toMatch(
            /snapshots\/SLUS-01040\.130240e8\/[0-9a-f]{12}-bizhawk-2\.9\.1-bios-10155d8d$/,
        );
        expect(p.played).toBeUndefined();
    });

    it('files a run on the PC (--host pc, Mono) in a series of its own, never over the Windows one', () => {
        const p = plan({ 'other-bios': 'allow', host: 'pc' });
        expect(p.emulator).toBe('bizhawk-2.9.1-mono');
        expect(p.snapshotDir).toMatch(/[0-9a-f]{12}-bizhawk-2\.9\.1-mono-bios-10155d8d$/);
        expect(plan({ 'other-bios': 'allow', host: 'windows' }).emulator).toBe('bizhawk-2.9.1');
        expect(() => plan({ 'other-bios': 'allow', host: 'mac' })).toThrow(/--host mac/);
    });

    it('fails loud on a disc that is not the movie’s, naming both hashes', () => {
        expect(() => plan({ 'other-bios': 'allow' }, { discHash: '99E6AE41' })).toThrow(
            'the movie was made on the disc BizHawk hashes 074DD6D9; this disc is 99E6AE41',
        );
    });

    it('needs --emulator bizhawk, a cue, and a BizHawk that has the movie’s core', () => {
        expect(() => plan({ emulator: 'retroarch' })).toThrow(/BizHawk only/);
        expect(() => plan({ 'other-bios': 'allow', bizhawk: '2.7' })).toThrow(
            /Nymashock movie needs BizHawk 2.8/,
        );
        expect(() => plan({ 'other-bios': 'allow', video: 'x' })).toThrow(/--video doesn't apply/);
        expect(() =>
            plan({ 'other-bios': 'allow' }, { disc: '/home/user/discs/game.bin' }),
        ).toThrow(/given as its \.cue/);
    });

    it('takes PS1 pokes in main RAM and presses on the pad, and plays a copy with the presses', () => {
        const p = plan({
            'other-bios': 'allow',
            poke: '700:u8@0x8005e240=1',
            press: '900:Start:2',
        });
        expect(p.pokes).toEqual([expect.objectContaining({ frame: 700, address: 0x8005e240 })]);
        expect(p.presses).toEqual([{ frame: 900, button: 'Start', hold: 2 }]);
        expect(p.played).toBeInstanceOf(Buffer);
        expect(p.snapshotDir).toMatch(/-poke-/);
    });
});

describe('presses on a PlayStation replay', () => {
    it('takes the pad’s buttons by name, inside the movie', () => {
        expect(parsePsxPresses('10:Cross,20:Start:3', 100)).toEqual([
            { frame: 10, button: 'Cross' },
            { frame: 20, button: 'Start', hold: 3 },
        ]);
        expect(() => parsePsxPresses('10:A', 100)).toThrow(/Triangle, Cross, Square, Circle/);
        expect(() => parsePsxPresses('99:Cross:5', 100)).toThrow(/past the movie's 100 frames/);
    });

    it('plays a boot recipe from --steps-at, the movie quiet over it', () => {
        const recipe = new Map([
            ['steps', 'wait 1s, Cross, wait 1s'],
            ['steps-at', '500'],
        ]);
        const input = psxTasInput(recipe, 2000, () => '', 'U');
        expect(input.presses.map(p => [p.frame, p.button])).toEqual([[560, 'Cross']]);
        /* 60 frames, Cross held 4, 60 more: the whole span quiet, both ends included */
        expect(input.quiets).toEqual([{ frame: 500, through: 623 }]);
        expect(() => psxTasInput(new Map([['steps', 'Cross']]), 2000, () => '', 'U')).toThrow(
            /needs --steps-at/,
        );
    });

    it("refuses a recipe's waits in seconds on a PAL disc, which runs at 50 fps, and takes them in frames", () => {
        const at = (steps: string) =>
            psxTasInput(
                new Map([
                    ['steps', steps],
                    ['steps-at', '500'],
                ]),
                2000,
                () => '',
                'E',
            );
        expect(() => at('wait 1s, Cross')).toThrow(/waits in seconds.*PAL disc runs at 50/);
        expect(at('wait 50f, Cross').presses.map(p => p.frame)).toEqual([550]);
    });
});

describe('a disc in what drive prints', () => {
    it("is never named by its path, even through the platform's own error for a .bin it can't read", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'psx-unreadable-'));
        try {
            const bin = path.join(dir, 'My Game (USA).bin');
            fs.writeFileSync(bin, Buffer.alloc(2352 * 30));
            fs.chmodSync(bin, 0);
            const cue = path.join(dir, 'My Game (USA).cue');
            fs.writeFileSync(
                cue,
                'FILE "My Game (USA).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
            );
            /* the platform's own message carries the fs error's, path and all */
            expect(() => psxPlatform.identify([cue])).toThrow(/My Game/);
            expect(() => withoutPath('the disc', () => psxPlatform.identify([cue]))).toThrow(
                /^the disc couldn't be read \(EACCES\)$/,
            );
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
