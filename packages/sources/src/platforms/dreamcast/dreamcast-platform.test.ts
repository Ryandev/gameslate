import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createDreamcastPlatform, tracksSha1 } from './dreamcast-platform.js';
import { fakeGdi, fakeIpBin, fakeRawTrack } from './testing/dreamcast-fakes.js';

const GDI = '/home/user/roms/dc/Test Game/Test Game.gdi';
const TRACK3 = '/home/user/roms/dc/Test Game/track03.bin';

const platformWith = (files: ReadonlyMap<string, Uint8Array>) =>
    createDreamcastPlatform({ readHead: (p, n) => files.get(p)?.slice(0, n) ?? null });

const game = () =>
    new Map([
        [GDI, fakeGdi()],
        [TRACK3, fakeRawTrack()],
    ]);

function errorOf(run: () => unknown): string {
    try {
        run();
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
    return 'no error';
}

describe('the Dreamcast platform', () => {
    const platform = platformWith(game());

    it("SETTINGS-59: identifies the .gdi on RetroArch's command line by its IP.BIN", () => {
        const image = platform.identify([
            '/usr/bin/retroarch',
            '--libretro',
            '/usr/lib/libretro/flycast_libretro.so',
            GDI,
        ]);
        expect(image?.buildId).toBe('T-00001.V1.002');
        expect(image?.disc).toMatchObject({ product: 'T-00001', version: 'V1.002' });
        /* the image's file is the track IP.BIN is in */
        expect(image?.path).toBe(TRACK3);
        expect(image?.tracks).toEqual([TRACK3]);
    });

    it('reads a .gdi in capitals with a quoted track file, and cooked sectors', () => {
        const gdi = '/home/user/roms/dc/GAME.GDI';
        const cooked = new Uint8Array(2048);
        cooked.set(fakeIpBin({ product: 'T-00002' }));
        const files = new Map([
            [gdi, fakeGdi(['Track 03.iso'], 2048)],
            ['/home/user/roms/dc/Track 03.iso', cooked],
        ]);
        const image = platformWith(files).identify(['retroarch', gdi]);
        expect(image?.buildId).toBe('T-00002.V1.002');
        expect(image?.path).toBe('/home/user/roms/dc/Track 03.iso');
    });

    it('SETTINGS-59: pins every data track of the high-density area, in order, and stamps them all', async () => {
        const TRACK5 = '/home/user/roms/dc/Test Game/track05.bin';
        const files = new Map([
            [GDI, fakeGdi(['track03.bin', 'track04.raw', 'track05.bin'])],
            [TRACK3, fakeRawTrack()],
            [TRACK5, new Uint8Array(4)],
        ]);
        const hashed: (readonly string[])[] = [];
        const image = createDreamcastPlatform({
            readHead: (p, n) => files.get(p)?.slice(0, n) ?? null,
            sha1: paths => {
                hashed.push(paths);
                return Promise.resolve('c'.repeat(40));
            },
        }).identify(['retroarch', GDI]);
        expect(image?.tracks).toEqual([TRACK3, TRACK5]);
        expect(image?.otherFiles).toEqual([TRACK5]);
        await image?.sha1();
        expect(hashed).toEqual([[TRACK3, TRACK5]]);
    });

    it.each([
        ['an image of another kind', '/home/user/roms/dc/game.chd'],
        ['a .gdi that is not there', '/home/user/roms/dc/gone.gdi'],
        ['a file named .gdi that is not one', '/home/user/roms/dc/other.gdi'],
    ])('takes %s for no game', (_, file) => {
        const files = new Map([
            ['/home/user/roms/dc/game.chd', fakeRawTrack()],
            ['/home/user/roms/dc/other.gdi', Uint8Array.of(0x80, 0x37, 0x12, 0x40)],
        ]);
        expect(platformWith(files).identify(['retroarch', file])).toBeNull();
    });

    it.each([
        ['whose track is missing', new Map([[GDI, fakeGdi()]]), /track 3 isn't there/],
        [
            'whose track holds no IP.BIN',
            new Map([
                [GDI, fakeGdi()],
                [TRACK3, fakeRawTrack(new Uint8Array(0x100))],
            ]),
            /track 3 doesn't start with a Dreamcast IP.BIN/,
        ],
        [
            'whose first track is shorter than a sector',
            new Map([
                [GDI, fakeGdi()],
                [TRACK3, new Uint8Array(100)],
            ]),
            /track 3 is shorter than a sector/,
        ],
        [
            'whose later data track is missing (or not a file)',
            new Map([
                [GDI, fakeGdi(['track03.bin', 'track04.raw', 'track05.bin'])],
                [TRACK3, fakeRawTrack()],
            ]),
            /track 5 isn't there/,
        ],
        [
            'whose IP.BIN names no product',
            new Map([
                [GDI, fakeGdi()],
                [TRACK3, fakeRawTrack(fakeIpBin({ product: '' }))],
            ]),
            /product number or version isn't one/,
        ],
    ])('says a .gdi %s, by its own name, rather than take it for no game', (_, files, why) => {
        const error = errorOf(() => platformWith(files).identify(['retroarch', GDI]));
        expect(error).toMatch(/^a Dreamcast disc on the command line couldn't be read: /);
        expect(error).toMatch(why);
        expect(error).toMatch(/\(Test Game\.gdi\)$/);
        expect(error).not.toContain('/home/user');
    });

    it("names a disc it can't read by its file's name and the error's code, not its folders", () => {
        const denied = Object.assign(new Error(`EACCES: permission denied, open '${GDI}'`), {
            code: 'EACCES',
        });
        const error = errorOf(() =>
            createDreamcastPlatform({
                readHead: () => {
                    throw denied;
                },
            }).identify(['retroarch', GDI]),
        );
        expect(error).toBe(
            "a Dreamcast disc on the command line couldn't be read: EACCES (Test Game.gdi)",
        );
    });

    it('says a version of a game a plugin knows is not verified, and stays quiet otherwise', () => {
        const image = platform.identify(['retroarch', GDI]);
        expect(image?.unverifiedRevision(['T-00001.V1.000', 'T-00009.V1.002'])).toBe(
            'T-00001 (buildId T-00001.V1.002 not in verified offset table)',
        );
        expect(image?.unverifiedRevision(['T-000011.V1.002', 'T-0000.V1.002'])).toBeNull();
    });

    it("refuses a RAM anchor, naming the image by its file's name alone: Flycast's memory is found by its name", () => {
        const image = platform.identify(['retroarch', GDI]);
        const error = errorOf(() => image?.withRamAnchor({ romOffset: 0, ramAddress: 0x8c010000 }));
        expect(error).toMatch(
            /^track03\.bin: a Dreamcast game's memory is found by Flycast's name/,
        );
        expect(error).not.toContain('/home/user');
    });

    it('says which disc of a set a plugin has no build of, and a version of one it has', () => {
        const disc2 = platformWith(
            new Map([
                [GDI, fakeGdi()],
                [TRACK3, fakeRawTrack(fakeIpBin({ device: '0000 GD-ROM2/2' }))],
            ]),
        ).identify(['retroarch', GDI]);
        expect(disc2?.unverifiedRevision(['T-00001.V1.002'])).toBe(
            'T-00001 disc 2 (buildId T-00001.V1.002.d2 not in verified offset table: its plugin verified other discs)',
        );
        expect(disc2?.unverifiedRevision(['T-00001.V1.000.d2'])).toBe(
            'T-00001 (buildId T-00001.V1.002.d2 not in verified offset table)',
        );
        const disc1 = platform.identify(['retroarch', GDI]);
        expect(disc1?.unverifiedRevision(['T-00001.V1.002.d2'])).toBe(
            'T-00001 disc 1 (buildId T-00001.V1.002 not in verified offset table: its plugin verified other discs)',
        );
    });
});

describe('tracksSha1', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-dreamcast-'));
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('SETTINGS-59: hashes the tracks one after another', async () => {
        const a = path.join(dir, 'a.bin');
        const b = path.join(dir, 'b.bin');
        fs.writeFileSync(a, Uint8Array.of(1, 2, 3));
        fs.writeFileSync(b, Uint8Array.of(4, 5));
        const whole = createHash('sha1')
            .update(Uint8Array.of(1, 2, 3, 4, 5))
            .digest('hex');
        expect(await tracksSha1([a, b])).toBe(whole);
        expect(await tracksSha1([b, a])).not.toBe(whole);
    });

    it('refuses to hash what isn’t a regular file (a .gdi can name a device or a FIFO)', async () => {
        await expect(tracksSha1([dir])).rejects.toThrow(/couldn't be hashed: not a regular file$/);
    });

    it("names a track it can't hash by its name alone", async () => {
        await expect(tracksSha1([path.join(dir, 'gone.bin')])).rejects.toThrow(
            /^gone\.bin couldn't be hashed: ENOENT$/,
        );
    });
});
