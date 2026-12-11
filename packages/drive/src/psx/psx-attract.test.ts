import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PSX_RAM_BYTES } from '@gameslate/sources/consoles/psx';
import { loadSeries } from '../common/snapshot-series.js';
import { PSX_SERIES } from './psx-codes.js';
import {
    coreFpsFromLog,
    parsePsxWatch,
    parsePsxWatches,
    planPsxAttract,
    psxSnapshotRoot,
    writePsxRunRecord,
    writePsxSample,
} from './psx-attract.js';

const RA = [
    ['retroarch', '/opt/ra'],
    ['core', '/opt/cores/pcsx_rearmed_libretro.so'],
] as const;

describe('parsePsxWatch (golden)', () => {
    it.each([
        ['0x80000000:4', 0x80000000, 4],
        ['0x801ffffc:4', 0x801ffffc, 4],
        ['0x800A1B2E:2', 0x800a1b2e, 2],
        ['0x801fffff:1', 0x801fffff, 1],
        /* KSEG1 is the same RAM, uncached: watched at its KSEG0 address */
        ['0xa0010000:2', 0x80010000, 2],
    ])('reads %s', (spec, address, size) => {
        expect(parsePsxWatch(spec)).toEqual({ spec, address, size });
    });

    it.each([
        ['0x80000000', /isn't 0x8xxxxxxx/],
        ['0x8000000:4', /isn't 0x8xxxxxxx/],
        ['0x80000000:3', /isn't 0x8xxxxxxx/],
        ['0x80200000:1', /2 MB RAM/],
        ['0x801ffffe:4', /2 MB RAM/],
        ['0x1f800000:4', /2 MB RAM/],
        ['0xbfc00000:4', /2 MB RAM/],
        ['0x80000002:4', /aligned/],
        ['0x80000001:2', /aligned/],
    ])('refuses %s', (spec, why) => {
        expect(() => parsePsxWatch(spec)).toThrow(why);
    });

    it('reads a list, refusing one address twice (KSEG0 and KSEG1 alike)', () => {
        expect(parsePsxWatches('0x80000010:2,0x80000020:1').map(w => w.address)).toEqual([
            0x80000010, 0x80000020,
        ]);
        expect(parsePsxWatches(undefined)).toEqual([]);
        expect(() => parsePsxWatches('0x80000010:2,0xa0000010:2')).toThrow(/twice/);
    });
});

describe('planPsxAttract', () => {
    it('samples every n frames inside the run', () => {
        const plan = planPsxAttract('3600', new Map([['every', '1200'], ...RA]));
        expect(plan).toMatchObject({ frames: 3600, everyFrames: [1200, 2400, 3600], watches: [] });
        expect(planPsxAttract('3000', new Map([['every', '1200'], ...RA])).everyFrames).toEqual([
            1200, 2400,
        ]);
    });

    it.each([
        ['1900', '600', [600, 1200, 1800]],
        ['1800', '600', [600, 1200, 1800]],
        ['600', '600', [600]],
        ['599', '1', Array.from({ length: 599 }, (_, i) => i + 1)],
    ])('a run of %s frames, every %s, samples at its multiples', (length, every, frames) => {
        expect(planPsxAttract(length, new Map([['every', every], ...RA])).everyFrames).toEqual(
            frames,
        );
    });

    it.each([
        [
            'an --every longer than the run',
            '600',
            [['every', '1200']],
            /--every 1200 is longer than the run \(600 frames\)/,
        ],
        [
            'an --every longer than a watched run',
            '600',
            [
                ['every', '1200'],
                ['watch', '0x80000010:1'],
            ],
            /--every 1200 is longer than the run/,
        ],
        ['a run that would snapshot nothing', '600', [], /give --every or --watch/],
        ['a length that is no count', '60s', [['every', '10']], /isn't a whole number/],
        ['over an hour', '216001', [['every', '10']], /over an hour/],
        [
            'an N64 flag',
            '600',
            [
                ['every', '10'],
                ['pak', 'memory'],
            ],
            /--pak isn't for a PlayStation/,
        ],
        ['a bad --every', '600', [['every', '0']], /--every 0/],
    ] as const)('refuses %s', (_what, length, flags, why) => {
        expect(() => planPsxAttract(length, new Map([...flags, ...RA]))).toThrow(why);
    });

    it('needs RetroArch and its core named', () => {
        expect(() => planPsxAttract('600', new Map([['every', '300']]))).toThrow(
            /--retroarch <exe> --core/,
        );
    });

    it('takes a watch alone', () => {
        const plan = planPsxAttract('600', new Map([['watch', '0x80000010:2'], ...RA]));
        expect(plan.everyFrames).toEqual([]);
        expect(plan.watches).toHaveLength(1);
    });
});

describe("RetroArch's log", () => {
    it("reads the core's frame rate once it has started", () => {
        expect(coreFpsFromLog('[INFO] [Core] Loading dynamic libretro core')).toBeNull();
        expect(
            coreFpsFromLog(
                '[INFO] [Core] Geometry: 256x240, Aspect: 1.333, FPS: 59.94, Sample rate: 44100.00 Hz.\n',
            ),
        ).toBe(59.94);
        expect(coreFpsFromLog('[INFO] [Core] Geometry: 256x240, FPS: 0.00, Sample')).toBeNull();
    });
});

describe('PlayStation snapshots on disk', () => {
    let root = '';
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-psx-attract-'));
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('names the run by the build id, the core and its start', () => {
        const at = new Date('2026-12-11T20:41:07.123Z');
        expect(psxSnapshotRoot('SLUS-01040.1a2b3c4d', '/cores/pcsx_rearmed_libretro.so', at)).toBe(
            path.join(
                os.homedir(),
                '.cache/gameslate/snapshots/SLUS-01040.1a2b3c4d/attract-retroarch-pcsx_rearmed-20261211T204107Z',
            ),
        );
    });

    it('files a sample as ram.bin, ram.json, screen.png and sample.json (golden)', () => {
        const ram = new Uint8Array(PSX_RAM_BYTES);
        ram.set([0x78, 0x56, 0x34, 0x12], 0x10);
        const dir = writePsxSample(root, {
            frame: 1200,
            ram,
            screen: Buffer.from('png'),
            reason: 'every',
            runMs: 20012,
            watched: { '0x80000010:4': 0x12345678 },
        });
        expect(dir).toBe(path.join(root, '001200'));
        expect(fs.readdirSync(dir).sort()).toEqual([
            'ram.bin',
            'ram.json',
            'sample.json',
            'screen.png',
        ]);
        expect(fs.readFileSync(path.join(dir, 'ram.json'), 'utf8')).toBe(
            '{"platform":"psx","byteOrder":"little"}\n',
        );
        expect(fs.readFileSync(path.join(dir, 'sample.json'), 'utf8')).toBe(
            '{"frame":1200,"reason":"every","runMs":20012,"watched":{"0x80000010:4":305419896}}\n',
        );
        expect(fs.readFileSync(path.join(dir, 'screen.png'), 'utf8')).toBe('png');
        const [snap] = loadSeries(root, { ...PSX_SERIES, allowPoked: false });
        expect(snap?.ram.readUInt32LE(0x10)).toBe(0x12345678);
        expect(snap?.layout).toEqual({ platform: 'psx', byteOrder: 'little' });
    });

    it("refuses RAM that isn't the console's 2 MB", () => {
        expect(() =>
            writePsxSample(root, {
                frame: 1,
                ram: new Uint8Array(16),
                screen: Buffer.alloc(0),
                reason: 'end',
                runMs: 0,
                watched: {},
            }),
        ).toThrow(/holds 2097152 bytes, not 16/);
    });

    it('records the run beside its samples (golden)', () => {
        const plan = planPsxAttract('3600', new Map([['every', '1200'], ...RA]));
        writePsxRunRecord(root, {
            buildId: 'SLUS-01040.1a2b3c4d',
            dataTrackSha1: 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
            core: '/cores/pcsx_rearmed_libretro.so',
            fps: 60,
            plan,
        });
        expect(fs.readFileSync(path.join(root, 'run.json'), 'utf8')).toBe(
            '{\n "buildId": "SLUS-01040.1a2b3c4d",\n "dataTrackSha1": "da39a3ee5e6b4b0d3255bfef95601890afd80709",\n "core": "pcsx_rearmed_libretro.so",\n "fps": 60,\n "frames": 3600,\n "every": 1200,\n "watch": []\n}\n',
        );
    });
});
