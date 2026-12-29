import { describe, expect, it } from 'vitest';
import { PluginManifestSchema, SHA1S_SDK } from './manifest.js';
import { addedPermissions, compareVersions, pluginPermissions } from './permissions.js';

const sha = 'a'.repeat(64);
const manifest = (over: Record<string, unknown> = {}) =>
    PluginManifestSchema.parse({
        id: 'p',
        name: 'P',
        version: '1.0.0',
        sdkApi: 4,
        code: { file: 'live.js', sha256: sha },
        games: [
            {
                id: 'a',
                title: 'Game A',
                inputs: [{ label: 'Steam', folders: ['~/Games/A'] }],
                builds: [{ id: 'abc', name: 'a.elf' }],
            },
        ],
        ...over,
    });

describe('pluginPermissions', () => {
    it('names the memory of each game', () => {
        expect(pluginPermissions(manifest()).map(p => p.key)).toEqual(['memory:a:abc#a.elf']);
    });

    /* decided 2026-12-17 (#38): the files a plugin reads are the player's own record, one
     * line per folder and grant, not a folder-wide permission kept with an install */
    it('FILES-07: names no folder: the files it reads are listed apart', () => {
        const keys = pluginPermissions(manifest({ assets: { file: 'assets.js', sha256: sha } }));
        expect(keys.map(p => p.key)).toEqual(['memory:a:abc#a.elf']);
    });

    it('names each download by its host and path, once', () => {
        const download = { id: 'src', url: 'https://example.com/a/b.tar.gz', sha256: sha };
        const perms = pluginPermissions(
            manifest({
                assets: { file: 'assets.js', sha256: sha },
                games: [
                    { id: 'a', title: 'Game A', downloads: [download] },
                    { id: 'b', title: 'Game B', downloads: [download] },
                ],
            }),
        );
        expect(perms.filter(p => p.key.startsWith('download:'))).toEqual([
            {
                key: `download:https://example.com/a/b.tar.gz#${sha}`,
                label: 'Downloads example.com/a/b.tar.gz to build maps',
            },
        ]);
    });

    it('keeps the query in a download label, so two links read differently', () => {
        const url = 'https://example.com/a/b.tar.gz?ref=abc';
        const perms = pluginPermissions(
            manifest({
                assets: { file: 'assets.js', sha256: sha },
                games: [{ id: 'a', title: 'A', downloads: [{ id: 'src', url, sha256: sha }] }],
            }),
        );
        expect(perms.find(p => p.key.startsWith('download:'))?.label).toBe(
            'Downloads example.com/a/b.tar.gz?ref=abc to build maps',
        );
    });

    /* "Closing the sandbox" item 2: a changed download is a new permission, so an update asks */
    it('makes a changed download URL or hash a new permission', () => {
        const withDownload = (url: string, hash: string) =>
            pluginPermissions(
                manifest({
                    assets: { file: 'assets.js', sha256: sha },
                    games: [{ id: 'a', title: 'A', downloads: [{ id: 'src', url, sha256: hash }] }],
                }),
            );
        const before = withDownload('https://example.com/a.tgz', sha);
        expect(addedPermissions(before, withDownload('https://example.com/a.tgz', sha))).toEqual(
            [],
        );
        expect(
            addedPermissions(before, withDownload('https://example.com/b.tgz', sha)),
        ).toHaveLength(1);
        expect(
            addedPermissions(before, withDownload('https://example.com/a.tgz', 'b'.repeat(64))),
        ).toHaveLength(1);
    });
});

/* "Closing the sandbox" item 4: the permission names what is read, and other match data asks again */
describe('memory permissions', () => {
    const withBuilds = (builds: Array<{ id: string; name: string }>) =>
        pluginPermissions(manifest({ games: [{ id: 'a', title: 'Game A', builds }] })).filter(p =>
            p.key.startsWith('memory:'),
        );
    const pal = { id: '0925a5f6c1d2e3f4', name: 'pd.pal.x86_64' };

    it('names each build by its executable or ROM, and says it must be launched through GameSlate', () => {
        expect(withBuilds([pal, { id: 'CZLE.2', name: 'THE LEGEND OF ZELDA' }])).toEqual([
            {
                key: 'memory:a:0925a5f6c1d2e3f4#pd.pal.x86_64',
                label: 'Read the memory of pd.pal.x86_64 (Game A, build 0925a5f6…), when you launch it through GameSlate',
            },
            {
                key: 'memory:a:CZLE.2#THE LEGEND OF ZELDA',
                label: 'Read the memory of THE LEGEND OF ZELDA (Game A, build CZLE.2), when you launch it through GameSlate',
            },
        ]);
    });

    /* the line's tail, for a PC that is Windows or not (the daemon says which: SETTINGS-173) */
    const tails = (
        windows: boolean,
        builds: Array<{ id: string; name: string; kind?: string; sha1?: string }>,
        sdkApi = 4,
    ) =>
        pluginPermissions(manifest({ sdkApi, games: [{ id: 'a', title: 'Game A', builds }] }), {
            readByHeader: id => id.startsWith('CZ'),
            windows: () => windows,
        })
            .filter(p => p.key.startsWith('memory:'))
            .map(p => p.label.slice(p.label.indexOf('), ') + 3));
    const exe = { id: 'a'.repeat(32), name: 'soh.exe' };
    const image = { id: 'b'.repeat(32), name: 'game.exe', kind: 'image', sha1: 'c'.repeat(40) };

    it('SETTINGS-173: on a Windows PC a program named *.exe is found running: start it, and GameSlate asks', () => {
        expect(tails(true, [exe, { ...exe, id: 'd'.repeat(32), name: 'SOH.EXE' }])).toEqual([
            'when you start it, and GameSlate asks',
            'when you start it, and GameSlate asks',
        ]);
    });

    it('SETTINGS-173: on any other PC the same program is launched through GameSlate (Proton runs a .exe there)', () => {
        expect(tails(false, [exe])).toEqual(['when you launch it through GameSlate']);
        expect(
            pluginPermissions(manifest({ games: [{ id: 'a', title: 'A', builds: [exe] }] })).map(
                p => p.label.slice(p.label.indexOf('), ') + 3),
            ),
        ).toEqual(['when you launch it through GameSlate']);
    });

    it('SETTINGS-173: an emulator image, even one named *.exe, is never launched through GameSlate on Windows, and keeps the launch words elsewhere', () => {
        const header = { id: 'CZLE.2', name: 'THE LEGEND OF ZELDA' };
        const sh = { id: 'e'.repeat(32), name: 'soh.exe.sh', kind: 'program' };
        expect(tails(true, [image, sh], 5)).toEqual([
            'when it runs in an emulator',
            'when you launch it through GameSlate',
        ]);
        expect(tails(true, [header])).toEqual(['when it runs in an emulator']);
        expect(tails(false, [image], 5)).toEqual(['when you launch it through GameSlate']);
        expect(tails(false, [header])).toEqual(['when you launch it through GameSlate']);
    });

    it('SETTINGS-47: asks to read no memory of a game that lists no builds, which no code may read', () => {
        expect(withBuilds([])).toEqual([]);
    });

    it('SETTINGS-48: says whether a contract-5 build is a program or a game image in an emulator', () => {
        const perms = pluginPermissions(
            manifest({
                sdkApi: 5,
                games: [
                    {
                        id: 'oot',
                        title: 'Ocarina of Time',
                        builds: [
                            { ...pal, kind: 'program' },
                            {
                                id: 'CZLE.2',
                                name: 'THE LEGEND OF ZELDA',
                                kind: 'image',
                                sha1: '1a2b3c4d'.padEnd(40, '0'),
                            },
                        ],
                    },
                ],
            }),
        );
        expect(perms.map(p => p.label)).toEqual([
            'Read the memory of pd.pal.x86_64 (Ocarina of Time, build 0925a5f6…), when you launch it through GameSlate',
            'Read Ocarina of Time running in an emulator (THE LEGEND OF ZELDA, CZLE.2, sha1 1a2b3c4d…), when you launch it through GameSlate',
        ]);
        expect(perms.map(p => p.key)).toEqual([
            'memory:oot:0925a5f6c1d2e3f4#pd.pal.x86_64@program',
            `memory:oot:CZLE.2#THE LEGEND OF ZELDA@image:${'1a2b3c4d'.padEnd(40, '0')}`,
        ]);
    });

    describe('an image build with several sha1s', () => {
        const sha = (head: string) => head.padEnd(40, '0');
        const [a, b, c, d, e] = [
            sha('1a2b3c4d'),
            sha('5e6f7a8b'),
            sha('9c0d1e2f'),
            sha('3a4b5c6d'),
            sha('7e8f9a0b'),
        ] as const;
        const perms = (pin: object) =>
            pluginPermissions(
                manifest({
                    sdkApi: 5,
                    minSdk: SHA1S_SDK,
                    games: [
                        {
                            id: 'sh',
                            title: 'Silent Hill',
                            builds: [{ id: 'SLUS-00707', name: 'SH', kind: 'image', ...pin }],
                        },
                    ],
                }),
            );

        it('SETTINGS-829: names each sha1 cut short, up to three, then how many more, and one reads as SETTINGS-48 words it', () => {
            const head = 'Read Silent Hill running in an emulator (SH, SLUS-00707, sha1 ';
            const tail = '), when you launch it through GameSlate';
            expect(perms({ sha1s: [a, b, c] })[0]?.label).toBe(
                `${head}1a2b3c4d…, 5e6f7a8b…, 9c0d1e2f…${tail}`,
            );
            expect(perms({ sha1s: [a, b] })[0]?.label).toBe(`${head}1a2b3c4d…, 5e6f7a8b…${tail}`);
            expect(perms({ sha1s: [a, b, c, d] })[0]?.label).toBe(
                `${head}1a2b3c4d…, 5e6f7a8b…, 9c0d1e2f… and 1 more${tail}`,
            );
            expect(perms({ sha1s: [a, b, c, d, e] })[0]?.label).toContain('… and 2 more)');
            expect(perms({ sha1s: [a] })[0]?.label).toBe(perms({ sha1: a })[0]?.label);
            expect(perms({ sha1: a })[0]?.key).toBe(`memory:sh:SLUS-00707#SH@image:${a}`);
        });

        it('SETTINGS-829: an update swapping one listed sha1 for another does not read the same', () => {
            const label = (sha1s: string[]) => perms({ sha1s })[0]?.label;
            expect(label([a, b])).not.toBe(label([a, c]));
            expect(label([a, b, c])).not.toBe(label([a, b, d]));
        });

        it('SETTINGS-830: asks again when an update only adds a sha1, or drops one', () => {
            expect(addedPermissions(perms({ sha1: a }), perms({ sha1s: [a, b] }))).toHaveLength(1);
            expect(
                addedPermissions(perms({ sha1s: [a, b] }), perms({ sha1s: [a, b, c] })),
            ).toHaveLength(1);
            expect(addedPermissions(perms({ sha1s: [a, b] }), perms({ sha1s: [a] }))).toHaveLength(
                1,
            );
        });

        it('SETTINGS-830: asks nothing when the same images are listed, in another order or as the one `sha1`', () => {
            expect(addedPermissions(perms({ sha1s: [a, b] }), perms({ sha1s: [b, a] }))).toEqual(
                [],
            );
            expect(addedPermissions(perms({ sha1: a }), perms({ sha1s: [a] }))).toEqual([]);
        });
    });

    it("MONO-03: names a Unity build's game code, and asks again when it changes", () => {
        const perms = (gameCodeSha1?: string[]) =>
            pluginPermissions(
                manifest({
                    sdkApi: 5,
                    minSdk: '0.29.0',
                    games: [
                        {
                            id: 'a',
                            title: 'A',
                            builds: [
                                {
                                    ...pal,
                                    kind: 'program',
                                    ...(gameCodeSha1 ? { gameCodeSha1 } : {}),
                                },
                            ],
                        },
                    ],
                }),
            );
        const [one, two] = ['1a2b3c4d'.padEnd(40, '0'), '5e6f7a8b'.padEnd(40, '0')];
        expect(perms([one, two])[0]?.label).toBe(
            'Read the memory of pd.pal.x86_64 (A, build 0925a5f6…, game code 1a2b3c4d…, 5e6f7a8b…), when you launch it through GameSlate',
        );
        for (const next of [perms([two]), perms([one, two]), perms()])
            expect(addedPermissions(perms([one]), next)).toHaveLength(1);
        expect(addedPermissions(perms([one]), perms([one]))).toEqual([]);
    });

    /* review (security, 2026-12-13): the pin is what the player agreed to, so an update that
     * pins another image, changes a build's kind, or drops back to contract 4 asks again */
    it.each([
        ['another sha1', { kind: 'image', sha1: 'f'.repeat(40) }, 5],
        ['a program', { kind: 'program' }, 5],
        ['a contract-4 build, read by its header', {}, 4],
    ])('SETTINGS-48: asks again when an image build becomes %s', (_, next, sdkApi) => {
        const zelda = { id: 'CZLE.2', name: 'ZELDA' };
        const perms = (build: object, api: number) =>
            pluginPermissions(
                manifest({
                    sdkApi: api,
                    games: [{ id: 'a', title: 'A', builds: [{ ...zelda, ...build }] }],
                }),
            );
        const before = perms({ kind: 'image', sha1: 'e'.repeat(40) }, 5);
        expect(addedPermissions(before, perms(next, sdkApi))).toHaveLength(1);
        expect(addedPermissions(before, perms({ kind: 'image', sha1: 'e'.repeat(40) }, 5))).toEqual(
            [],
        );
    });

    it("SETTINGS-50: says a contract-4 build with a console's id form is read by its header only", () => {
        const perms = pluginPermissions(
            manifest({
                games: [
                    { id: 'a', title: 'Game A', builds: [pal, { id: 'CZLE.2', name: 'ZELDA' }] },
                ],
            }),
            { readByHeader: id => id === 'CZLE.2' },
        );
        expect(perms.map(p => p.label)).toEqual([
            'Read the memory of pd.pal.x86_64 (Game A, build 0925a5f6…), when you launch it through GameSlate',
            'Read Game A running in an emulator by its header only (any image with header CZLE.2, ZELDA), when you launch it through GameSlate',
        ]);
    });

    it.each([
        ['another build id', [{ ...pal, id: 'ffffffffffffffff' }]],
        ['another name for the same build', [{ ...pal, name: 'firefox' }]],
        ['an extra build', [pal, { id: 'CZLE.2', name: 'ZELDA' }]],
    ])('asks again for %s', (_, next) => {
        expect(addedPermissions(withBuilds([pal]), withBuilds(next))).toHaveLength(1);
    });

    it('asks nothing for the same builds, or fewer', () => {
        expect(addedPermissions(withBuilds([pal]), withBuilds([pal]))).toEqual([]);
        expect(addedPermissions(withBuilds([pal]), withBuilds([]))).toEqual([]);
    });
});

describe('addedPermissions', () => {
    const before = pluginPermissions(manifest());
    it('is empty for the same or fewer permissions', () => {
        expect(addedPermissions(before, before)).toEqual([]);
        expect(addedPermissions(before, [])).toEqual([]);
    });
    it('lists what a new version adds', () => {
        const builds = [{ id: 'abc', name: 'a.elf' }];
        const games = [
            { id: 'a', title: 'Game A', builds },
            { id: 'b', title: 'Game B', builds },
        ];
        const after = pluginPermissions(manifest({ games }));
        expect(addedPermissions(before, after).map(p => p.key)).toEqual(['memory:b:abc#a.elf']);
    });
});

describe('compareVersions', () => {
    it.each([
        ['1.0.0', '1.0.0', 0],
        ['1.0.1', '1.0.0', 1],
        ['1.2.0', '1.10.0', -1],
        ['2.0.0', '1.9.9', 1],
    ])('%s vs %s is %i', (a, b, want) => {
        expect(compareVersions(a, b)).toBe(want);
    });

    it.each([['1.x.0'], ['1.0'], ['v1.0.0'], ['']])('throws on %j rather than guess', bad => {
        expect(() => compareVersions(bad, '1.0.0')).toThrow(/major.minor.patch/);
        expect(() => compareVersions('1.0.0', bad)).toThrow(/major.minor.patch/);
    });
});
