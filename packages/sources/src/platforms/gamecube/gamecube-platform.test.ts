import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGameCubePlatform } from './gamecube-platform.js';
import { fakeGameCubeDisc } from './testing/gamecube-fakes.js';

const ISO = '/home/user/roms/gc/Test Game.iso';

const platformWith = (files: ReadonlyMap<string, Uint8Array>) =>
    createGameCubePlatform({ readHead: (p, n) => files.get(p)?.slice(0, n) ?? null });

describe('the GameCube platform', () => {
    const platform = platformWith(new Map([[ISO, fakeGameCubeDisc('TEST01', 2)]]));

    it("SETTINGS-57: identifies the disc on RetroArch's command line by its game id and revision", () => {
        const image = platform.identify([
            '/usr/bin/retroarch',
            '-L',
            '/usr/lib/libretro/dolphin_libretro.so',
            ISO,
        ]);
        expect(image?.buildId).toBe('TEST01.02');
        expect(image?.disc).toEqual({ gameId: 'TEST01', discNumber: 0, revision: 2 });
        expect(image?.path).toBe(ISO);
    });

    it.each([
        ['a .gcm image, in capitals', '/home/user/roms/gc/GAME.GCM'],
        ['the second argument that is an image', '/home/user/roms/gc/b.iso'],
    ])('reads %s', (_, file) => {
        const files = new Map([
            ['/home/user/roms/gc/a.iso', new Uint8Array(0x440)],
            [file, fakeGameCubeDisc('TEST02', 0)],
        ]);
        const image = platformWith(files).identify(['retroarch', '/home/user/roms/gc/a.iso', file]);
        expect(image?.buildId).toBe('TEST02.00');
    });

    it.each([
        ['an image of another kind', '/home/user/roms/gc/Test Game.rvz'],
        ['an image that is not there', '/home/user/roms/gc/gone.iso'],
    ])('takes %s for no game', (_, file) => {
        const files = new Map([['/home/user/roms/gc/Test Game.rvz', fakeGameCubeDisc()]]);
        expect(platformWith(files).identify(['retroarch', file])).toBeNull();
    });

    it('says a GameCube disc it can’t name, rather than take it for no game', () => {
        const files = new Map([[ISO, fakeGameCubeDisc('te st1')]]);
        expect(() => platformWith(files).identify(['retroarch', ISO])).toThrow(
            /a GameCube disc on the command line couldn't be read: .*game id.*\(Test Game\.iso\)$/,
        );
    });

    it("names a disc it can't read by its file's name and the error's code, not its folders", () => {
        const denied = Object.assign(new Error(`EACCES: permission denied, open '${ISO}'`), {
            code: 'EACCES',
        });
        const error = (() => {
            try {
                createGameCubePlatform({
                    readHead: () => {
                        throw denied;
                    },
                }).identify(['retroarch', ISO]);
            } catch (e) {
                return e instanceof Error ? e.message : String(e);
            }
            return 'no error';
        })();
        expect(error).toBe(
            "a GameCube disc on the command line couldn't be read: EACCES (Test Game.iso)",
        );
    });

    it('says a revision of a game a plugin knows is not verified, and stays quiet otherwise', () => {
        const image = platform.identify(['retroarch', ISO]);
        expect(image?.unverifiedRevision(['TEST01.00', 'OTHR01.02'])).toBe(
            'TEST01 (buildId TEST01.02 not in verified offset table)',
        );
        expect(image?.unverifiedRevision(['OTHR01.02', 'TEST0.02'])).toBeNull();
    });

    it("refuses a RAM anchor, naming the image by its file's name alone: Dolphin's memory is found by its name", () => {
        const image = platform.identify(['retroarch', ISO]);
        expect(() => image?.withRamAnchor({ romOffset: 0, ramAddress: 0x80000000 })).toThrow(
            /^Test Game\.iso: a GameCube game's memory is found by Dolphin's name/,
        );
    });

    it('says which disc of a set a plugin has no build of, and a revision of one it has', () => {
        const disc2 = platformWith(new Map([[ISO, fakeGameCubeDisc('TEST01', 2, 1)]])).identify([
            'retroarch',
            ISO,
        ]);
        expect(disc2?.unverifiedRevision(['TEST01.02'])).toBe(
            'TEST01 disc 2 (buildId TEST01.02.d2 not in verified offset table: its plugin verified other discs)',
        );
        expect(disc2?.unverifiedRevision(['TEST01.00.d2'])).toBe(
            'TEST01 (buildId TEST01.02.d2 not in verified offset table)',
        );
    });
});

describe('the GameCube platform file', () => {
    it("SETTINGS-446: its note on Dolphin's Flatpak does not say it isn't handled (it is read through the wrapper, #193)", () => {
        const source = fs.readFileSync(new URL('./gamecube-platform.ts', import.meta.url), 'utf8');
        expect(source).toContain('Flatpak');
        expect(source).not.toMatch(/isn't handled yet/);
    });
});
