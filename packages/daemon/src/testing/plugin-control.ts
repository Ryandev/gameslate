import { PluginManifestSchema } from '@gameslate/sdk';
import type { PinnedSource } from '../build-pins.js';
import { FileGrants } from '../file-grants.js';
import type { LoadedPlugins } from '../plugin-loader.js';

/* A plugin with asset code, for tests of builds (plugin-control.test.ts, pairing.test.ts). */

const source = (gameId: string): PinnedSource => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: [],
    createSession: () => null,
    pins: new Map(),
});

export const ASSET_CODE = {
    pluginId: 'demo',
    name: 'Demo plugin',
    version: '1.0.0',
    sha256: 'a'.repeat(64),
};

export const PIN_CATEGORIES = [{ id: 'keys', label: 'Keys', shownByDefault: true }];

/** One plugin, `demo`, whose asset code builds game `g` from `~/Games/g` (among others). */
export function loaded(
    downloads: unknown[] = [],
    extra: Record<string, unknown> = {},
): LoadedPlugins {
    const manifest = PluginManifestSchema.parse({
        ...extra,
        id: 'demo',
        name: 'Demo plugin',
        version: '1.0.0',
        sdkApi: 3,
        testedWith: ['1.0.0'],
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        assets: { file: 'assets.js', sha256: 'a'.repeat(64) },
        games: [
            {
                id: 'g',
                title: 'Game',
                inputs: [
                    { label: 'Steam copy', folders: ['~/roms/missing', '~/ROMs/g', '~/Games/g'] },
                ],
                downloads,
            },
        ],
    });
    return {
        plugins: [{ manifest, dir: '/nowhere' }],
        packs: [],
        sources: [source('g')],
        assets: new Map([
            [
                'g',
                {
                    pluginId: 'demo',
                    code: '',
                    assetCode: ASSET_CODE,
                    wasm: [],
                    pinCategories: PIN_CATEGORIES,
                },
            ],
        ]),
        registry: new Map([['g', '/plugins/demo/registry']]),
        registryManifests: new Map(),
        hidden: [],
        refused: [{ name: 'other', version: '1.0.0', reason: 'demo already provides g' }],
        sandboxes: new Map(),
    };
}

/* the player has said yes to every loaded plugin's files: tests of builds start from there */
export function grantsFor(configDir: string, l: LoadedPlugins): FileGrants {
    const grants = new FileGrants(configDir, () => {});
    for (const p of l.plugins) grants.acceptAll(p.manifest);
    return grants;
}
