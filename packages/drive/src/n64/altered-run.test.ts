import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PAKS, idleMovie } from './attract.js';
import { readBk2, readZipEntry } from './bk2.js';
import { planAlteredTas, refuseN64OnPc } from './altered-run.js';
import { pokesKey, readAlterations } from './poke.js';
import { sha1 } from './tas-run.js';

const rom = Buffer.alloc(0x1000);
rom.writeUInt32BE(0x80371240, 0);
const movie = idleMovie({ frames: 400, rom, romSha1: 'ab'.repeat(20), bizhawkVersion: '2.9.1' });
/* a stand-in for a --video or --cpu copy: the same movie on other sync settings */
const copy = idleMovie({
    frames: 400,
    rom,
    romSha1: 'ab'.repeat(20),
    bizhawkVersion: '2.9.1',
    pak: PAKS.memory,
    presses: [{ frame: 50, button: 'B', hold: 300 }],
});
const start = { frame: 100, button: 'Start', hold: 4 } as const;

let dir = '';
afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = '';
});

function plan(run: {
    unpressed?: Buffer;
    flags?: Array<[string, string]>;
    presses?: Array<typeof start>;
    quiets?: Array<{ frame: number; through: number }>;
}) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'altered-'));
    const roots: string[] = [];
    const got = planAlteredTas({
        movieFile: movie,
        unpressed: run.unpressed,
        flags: new Map(run.flags ?? []),
        presses: run.presses ?? [],
        quiets: run.quiets ?? [],
        rootFor: movieSha1 => {
            roots.push(movieSha1);
            return path.join(dir, movieSha1.slice(0, 12));
        },
        targets: [300],
        resumeFrom: undefined,
        read: () => '',
    });
    return { ...got, roots };
}

describe('planning a BizHawk TAS run', () => {
    it('plays the movie itself and files nothing extra when nothing is altered', () => {
        const got = plan({});
        expect(got.played).toBeUndefined();
        expect(got.snapshotDir).toBe(path.join(dir, sha1(movie).slice(0, 12)));
        expect(fs.existsSync(path.join(got.snapshotDir, 'pokes.json'))).toBe(false);
        expect(plan({ unpressed: copy }).played).toBe(copy);
    });

    it('plays a quiet window rested, and files it', () => {
        const quiets = [{ frame: 60, through: 80 }];
        const got = plan({ unpressed: copy, quiets });
        if (!got.played) throw new Error('expected a played copy');
        const frames = readBk2(got.played).frames;
        expect(frames.slice(60, 81).every(f => f.pad.buttons.size === 0)).toBe(true);
        expect(frames[59]?.pad.buttons.has('B')).toBe(true);
        expect(frames[81]?.pad.buttons.has('B')).toBe(true);
        expect(readAlterations(got.snapshotDir)).toEqual({ pokes: [], presses: [], quiets });
        expect(got.targets).toEqual([60, 90, 180, 300]);
    });

    it('presses on the --video/--cpu copy, keeping its files, and keys by the unpressed copy', () => {
        const got = plan({ unpressed: copy, presses: [start] });
        if (!got.played) throw new Error('expected a played copy');
        for (const name of ['Header.txt', 'SyncSettings.json'])
            expect(readZipEntry(got.played, name)).toEqual(readZipEntry(copy, name));
        expect(readBk2(got.played).frames[100]?.pad.buttons.has('Start')).toBe(true);
        expect(got.roots).toEqual([sha1(copy)]);
        expect(got.snapshotDir).toBe(
            `${path.join(dir, sha1(copy).slice(0, 12))}-poke-${pokesKey([], [start])}`,
        );
    });

    it('files pokes and presses together', () => {
        const got = plan({ flags: [['poke', '200:u8@0x801cab84=1']], presses: [start] });
        const poke = { frame: 200, type: 'u8', address: 0x801cab84, value: 1, hold: false };
        expect(got.pokes).toEqual([poke]);
        expect(readAlterations(got.snapshotDir)).toEqual({
            pokes: [poke],
            presses: [start],
            quiets: [],
        });
        expect(got.snapshotDir.endsWith(`-poke-${pokesKey([poke as never], [start])}`)).toBe(true);
    });
});

describe('an N64 run on the gaming PC', () => {
    it('refuses an N64 run on the PC host, naming why, and lets Windows runs by', () => {
        expect(() => refuseN64OnPc(new Map([['host', 'pc']]))).toThrow(
            /PlayStation movies only.*Proton.*3D scene black/,
        );
        expect(() => refuseN64OnPc(new Map())).not.toThrow();
        expect(() => refuseN64OnPc(new Map([['host', 'windows']]))).not.toThrow();
    });

    it('refuses --host pc before a BizHawk replay or attract run is planned', () => {
        expect(() => plan({ flags: [['host', 'pc']] })).toThrow(/PlayStation movies only/);
    });
});
