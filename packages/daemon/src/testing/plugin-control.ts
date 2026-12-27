import path from 'node:path';
import { PluginManifestSchema } from '@gameslate/sdk';
import type { PinnedSource } from '../config/build-pins.js';
import { FileGrants } from '../plugins/file-grants.js';
import { posixHost } from '../game-folders/folder-host.js';
import { PluginControl } from '../plugins/control.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import { PluginSettings } from '../plugins/settings.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ConsentDesk } from '../attach/consent-desk.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { BuildQuestion } from '../plugins/build-question.js';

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
        testedWith: ['1.0.0'],
        ...extra,
        id: 'demo',
        name: 'Demo plugin',
        version: '1.0.0',
        sdkApi: 3,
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

/** A plugin control with no plugin loaded, keeping its files in `dir`; with `install`, the routes
 * for plugins added by URL too (http-routes.test.ts, route-levels.test.ts). */
export function emptyPluginControl(
    dir: string,
    install?: ConstructorParameters<typeof PluginControl>[0]['install'],
    consent?: ConsentDesk,
): PluginControl {
    return new PluginControl({
        install,
        gameFolders: () => ({
            home: dir,
            folders: [],
            steamLibraries: [],
            never: [],
            dropped: [],
            homePath: dir,
            host: posixHost,
            buildFoldersProblem: null,
        }),
        refreshFolders: () => Promise.resolve(),
        loaded: {
            plugins: [],
            packs: [],
            sources: [],
            assets: new Map(),
            registry: new Map(),
            registryManifests: new Map(),
            hidden: [],
            refused: [],
            sandboxes: new Map(),
        },
        settings: new PluginSettings(dir),
        buildQuestion: new BuildQuestion(dir, () => {}),
        blocks: new ReadingBlocks(dir, () => {}),
        consent:
            consent ??
            new ConsentDesk({
                consents: new ReadingConsents(dir, () => {}),
                blocks: new ReadingBlocks(dir, () => {}),
                plugins: () => [],
                pc: () => null,
                exePathOf: () => null,
                log: () => {},
                say: () => {},
                readable: () => {},
                unreadable: () => {},
            }),
        reading: () => ({ records: [], activeGame: null }),
        fileGrants: new FileGrants(dir, () => {}),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(dir, 'local'),
        downloads: { fileFor: () => Promise.reject(new Error('no downloads here')) },
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: () => {},
        startAssetJob: () => ({ done: new Promise(() => {}), cancel: () => {} }),
    });
}
