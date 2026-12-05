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

    it('flags after-assets steps as running outside the sandbox', () => {
        const perms = pluginPermissions(
            manifest({ extract: { file: 'extract.mjs', sha256: sha } }),
        );
        expect(perms.find(p => p.key === 'unsandboxed')?.danger).toBe(true);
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
});
