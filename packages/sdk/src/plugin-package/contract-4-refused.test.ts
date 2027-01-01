import { describe, expect, it } from 'vitest';
import { PluginManifestSchema } from './manifest-schema.js';
import { addedPermissions, pluginPermissions } from './permissions.js';

const sha = 'a'.repeat(64);
const sha1A = 'a'.repeat(40);
const manifest = (sdkApi: number, build: Record<string, unknown>) => ({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    sdkApi,
    code: { file: 'live.js', sha256: sha },
    games: [{ id: 'n64', title: 'Game', builds: [{ id: 'CZLE.2', ...build }] }],
});

describe('SETTINGS-832: a contract-4 manifest is no update path for a contract-5 one (#1067)', () => {
    const five = PluginManifestSchema.parse(
        manifest(5, { name: 'SH', kind: 'image', sha1: sha1A }),
    );
    const four = manifest(4, { name: `SH@image:${sha1A}` });

    it('the contract-5 build keys as before', () => {
        expect(pluginPermissions(five).map(p => p.key)).toEqual([
            `memory:n64:CZLE.2#SH@image:${sha1A}`,
        ]);
    });

    it('a build that says no kind is not a manifest, so it has no key to share', () => {
        const parsed = PluginManifestSchema.safeParse(four);
        expect(parsed.success).toBe(false);
        expect(JSON.stringify(parsed.error?.issues)).toContain(
            `built for plugin contract 4, this core speaks 5`,
        );
    });

    it('no contract-5 build can take the contract-5 key by its name: the pin is in the key', () => {
        /* a name that spells the image's key, as a contract-4 build named `SH@image:A` did */
        const spelled = `SH@image:${sha1A}`;
        const keys = (build: Record<string, unknown>) =>
            pluginPermissions(PluginManifestSchema.parse(manifest(5, build))).map(p => p.key);
        const original = keys({ name: 'SH', kind: 'image', sha1: sha1A });
        expect(keys({ name: spelled, kind: 'program' })).not.toEqual(original);
        expect(keys({ name: spelled, kind: 'image', sha1: sha1A })).not.toEqual(original);
        /* so the imitation is a permission the player is asked for, never an update to the original */
        expect(
            addedPermissions(
                pluginPermissions(five),
                pluginPermissions(
                    PluginManifestSchema.parse(manifest(5, { name: spelled, kind: 'program' })),
                ),
            ),
        ).toHaveLength(1);
    });
});
