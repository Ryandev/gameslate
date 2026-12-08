import { describe, expect, it } from 'vitest';
import { deflatedZip } from '../testing/zip.js';
import { readZipEntries, readZipEntry } from './bk2.js';
import { movieForBizhawk, moviePak, movieSyncSettings } from './bk2-settings.js';
import { storedZip } from './m64-bk2.js';

/* the shape of 5014S's SyncSettings.json, trimmed */
const settings = (video: number, core = 2) =>
    Buffer.from(
        `{"o":{"$type":"BizHawk.Emulation.Cores.Nintendo.N64.N64SyncSettings, BizHawk.Emulation.Cores","Core":${core},"Rsp":0,"VideoPlugin":${video},"DisableExpansionSlot":false}}`,
    );
const movie = (sync?: Buffer) =>
    storedZip([
        ['Header.txt', Buffer.from('MovieVersion BizHawk v2.0\n')],
        ...(sync ? [['SyncSettings.json', sync] as const] : []),
        ['Input Log.txt', Buffer.from('[Input]\n')],
    ]);
const copyOf = (original: Buffer, asked: { video?: string; cpu?: string }) => {
    const copy = movieForBizhawk(original, asked);
    if (!copy) throw new Error('expected a copy');
    return copy;
};

describe("a movie's sync settings", () => {
    it('reads VideoPlugin and Core, or nothing when the movie keeps no sync settings', () => {
        expect(movieSyncSettings(movie(settings(3)))).toEqual({ VideoPlugin: 3, Core: 2 });
        expect(movieSyncSettings(movie())).toBeUndefined();
        expect(() => movieSyncSettings(movie(Buffer.from('{"o":{"Core":2}}')))).toThrow(
            /VideoPlugin 0 times/,
        );
        expect(() => movieSyncSettings(movie(Buffer.from('{"o":{"VideoPlugin":3}}')))).toThrow(
            /Core 0 times/,
        );
        /* pretty-printed JSON, as another BizHawk might write it */
        expect(
            movieSyncSettings(movie(Buffer.from('{ "o": { "Core" : 1, "VideoPlugin" : 3 } }'))),
        ).toEqual({ VideoPlugin: 3, Core: 1 });
        expect(() =>
            movieSyncSettings(movie(Buffer.from('{"o":{"Core":2,"VideoPlugin":"3"}}'))),
        ).toThrow(/VideoPlugin 0 times/);
        /* each named once, but not where BizHawk keeps them: the schema refuses it */
        expect(() =>
            movieSyncSettings(movie(Buffer.from('{"o":{"Core":2},"p":{"VideoPlugin":3}}'))),
        ).toThrow(/VideoPlugin/);
    });

    it('refuses a Jabo movie without --video, naming the fix, even when --cpu is given', () => {
        expect(() => movieForBizhawk(movie(settings(3)), {})).toThrow(/Jabo.*--video gliden64/);
        expect(() => movieForBizhawk(movie(settings(3)), { cpu: 'interpreter' })).toThrow(/Jabo/);
    });

    it('plays any other movie as it is', () => {
        expect(movieForBizhawk(movie(settings(4)), {})).toBeUndefined();
        expect(movieForBizhawk(movie(), {})).toBeUndefined();
        expect(
            movieForBizhawk(movie(settings(4, 1)), { video: 'gliden64', cpu: 'interpreter' }),
        ).toBeUndefined();
    });

    it.each([
        [{ video: 'gliden64' }, { VideoPlugin: 4, Core: 2 }],
        [{ video: 'angrylion' }, { VideoPlugin: 5, Core: 2 }],
        [
            { video: 'gliden64', cpu: 'interpreter' },
            { VideoPlugin: 4, Core: 1 },
        ],
        [
            { video: 'angrylion', cpu: 'dynarec' },
            { VideoPlugin: 5, Core: 2 },
        ],
    ])('copies the movie with %o, changing nothing else', (asked, expected) => {
        const original = movie(settings(3));
        const copy = copyOf(original, asked);
        expect(movieSyncSettings(copy)).toEqual(expected);
        expect(readZipEntry(copy, 'SyncSettings.json').toString()).toBe(
            settings(expected.VideoPlugin, expected.Core).toString(),
        );
        const before = readZipEntries(original);
        const after = readZipEntries(copy);
        expect([...after.keys()]).toEqual([...before.keys()]);
        expect(after.get('Input Log.txt')).toEqual(before.get('Input Log.txt'));
        expect(after.get('Header.txt')).toEqual(before.get('Header.txt'));
    });

    it('moves a GLideN64 movie onto the interpreter alone', () => {
        expect(movieSyncSettings(copyOf(movie(settings(4)), { cpu: 'interpreter' }))).toEqual({
            VideoPlugin: 4,
            Core: 1,
        });
    });

    it('makes the same copy every time, so a resumed run finds the snapshots it kept', () => {
        const asked = { video: 'gliden64', cpu: 'interpreter' };
        expect(copyOf(movie(settings(3)), asked)).toEqual(copyOf(movie(settings(3)), asked));
    });

    it('copies a deflated movie, as BizHawk writes them, and pretty-printed settings', () => {
        const log = '[Input]\n|..|    0,    0,..................|\n[/Input]\n';
        const original = deflatedZip([
            ['Header.txt', 'MovieVersion BizHawk v2.0\n'],
            ['SyncSettings.json', '{ "o": { "Core": 2, "VideoPlugin": 3 } }'],
            ['Input Log.txt', log],
        ]);
        const copy = copyOf(original, { video: 'gliden64', cpu: 'interpreter' });
        expect(movieSyncSettings(copy)).toEqual({ VideoPlugin: 4, Core: 1 });
        expect(readZipEntry(copy, 'Input Log.txt').toString()).toBe(log);
    });

    it('refuses a --video or --cpu it has no number for, or a movie with nothing to change', () => {
        expect(() => movieForBizhawk(movie(settings(3)), { video: 'jabo' })).toThrow(
            /--video jabo: gliden64 or angrylion/,
        );
        expect(() => movieForBizhawk(movie(settings(4)), { cpu: 'pure' })).toThrow(
            /--cpu pure: interpreter or dynarec/,
        );
        expect(() => movieForBizhawk(movie(), { video: 'gliden64' })).toThrow(
            /has no SyncSettings.json for --video to change/,
        );
        expect(() => movieForBizhawk(movie(), { cpu: 'interpreter' })).toThrow(
            /has no SyncSettings.json for --cpu to change/,
        );
        expect(() => movieForBizhawk(movie(), { video: 'gliden64', cpu: 'interpreter' })).toThrow(
            /for --video and --cpu to change/,
        );
        /* a misspelt flag is named before the movie's Jabo is */
        expect(() => movieForBizhawk(movie(settings(3)), { cpu: 'pure' })).toThrow(/--cpu pure/);
    });
});

describe("a movie's player 1 pak", () => {
    const paks = (...types: number[]) =>
        movie(
            Buffer.from(
                JSON.stringify({
                    o: {
                        Core: 1,
                        VideoPlugin: 4,
                        Controllers: types.map(PakType => ({ PakType })),
                    },
                }),
            ),
        );

    it.each([
        [1, 'none'],
        [2, 'memory'],
        [3, 'rumble'],
    ])('reads PakType %i as %s, from player 1 alone', (type, pak) => {
        expect(moviePak(paks(type, 3, 3, 3))).toBe(pak);
    });

    it('is unknown when the movie records no pak: no sync settings, or none for controllers', () => {
        expect(moviePak(movie())).toBeUndefined();
        expect(moviePak(movie(settings(4)))).toBeUndefined();
    });

    it("refuses a pak the RetroArch replay can't give, and settings it can't read", () => {
        expect(() => moviePak(paks(4))).toThrow(/PakType 4/);
        expect(() => moviePak(paks())).toThrow();
        expect(() =>
            moviePak(movie(Buffer.from('{"o":{"Controllers":[{"PakType":"2"}]}}'))),
        ).toThrow();
    });
});
