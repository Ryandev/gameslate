import { describe, expect, it } from 'vitest';
import { PluginManifestSchema } from './plugin-manifest.js';
import { addedPermissions, compareVersions, pluginPermissions } from './plugin-permissions.js';

const sha = 'a'.repeat(64);
const manifest = (over: Record<string, unknown> = {}) =>
    PluginManifestSchema.parse({
        id: 'p',
        name: 'P',
        version: '1.0.0',
        sdkApi: 3,
        code: { file: 'live.js', sha256: sha },
        games: [{ id: 'a', title: 'Game A', inputs: [{ label: 'Steam', folders: ['~/Games/A'] }] }],
        ...over,
    });

describe('pluginPermissions', () => {
    it('names the memory of each game', () => {
        expect(pluginPermissions(manifest()).map(p => p.key)).toEqual(['memory:a']);
    });

    it('names the offered folders only when the plugin has asset code', () => {
        const keys = pluginPermissions(manifest({ assets: { file: 'assets.js', sha256: sha } }));
        expect(keys.map(p => p.key)).toEqual(['memory:a', 'files:~/Games/A']);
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

    it('names only the game for a manifest from before builds were declared', () => {
        expect(pluginPermissions(manifest())[0]).toEqual({
            key: 'memory:a',
            label: "Read Game A's memory while it runs, when you launch it through GameSlate",
        });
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

    it('asks once when a plugin first declares its builds', () => {
        const before = pluginPermissions(manifest());
        expect(addedPermissions(before, withBuilds([pal])).map(p => p.key)).toEqual([
            'memory:a:0925a5f6c1d2e3f4#pd.pal.x86_64',
        ]);
    });
});

describe('addedPermissions', () => {
    const before = pluginPermissions(manifest());
    it('is empty for the same or fewer permissions', () => {
        expect(addedPermissions(before, before)).toEqual([]);
        expect(addedPermissions(before, [])).toEqual([]);
    });
    it('lists what a new version adds', () => {
        const games = [
            { id: 'a', title: 'Game A' },
            { id: 'b', title: 'Game B' },
        ];
        const after = pluginPermissions(manifest({ games }));
        expect(addedPermissions(before, after).map(p => p.key)).toEqual(['memory:b']);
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
