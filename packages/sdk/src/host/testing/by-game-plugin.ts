import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SDK_API } from '../../plugin-package/manifest.js';
import { LIVE_FILES_SDK } from '../../plugin-package/live-file-problems.js';
import { PluginManifestSchema } from '../../plugin-package/manifest-schema.js';

/*
 * A plugin by game written to a temporary folder, for tests of opening games on demand. Each game
 * has a file of its own that describes it as its manifest says, unless `code` replaces the text.
 */

export const pack = (id: string) => ({
    id,
    title: id,
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
});

export const source = (gameId: string) => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: [['abc', { region: 'us' }]],
    executableHints: ['abc.exe'],
});

/** The text of a game's file that describes it as its manifest does. */
export const describing = (pluginId: string, gameId: string): string =>
    `globalThis.__gs = { describe: () => ${JSON.stringify(
        JSON.stringify({ id: pluginId, packs: [pack(gameId)], sources: [source(gameId)] }),
    )} };\n`;

export interface GameFile {
    /** the file's text; the manifest's hash is of this */
    code?: string;
}

export function byGamePlugin(games: Record<string, GameFile>, pluginId = 'p') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-by-game-'));
    const manifestGames = Object.entries(games).map(([id, file]) => {
        const text = file.code ?? describing(pluginId, id);
        fs.writeFileSync(path.join(dir, `${id}.js`), text);
        return {
            id,
            title: id,
            builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
            live: {
                file: `${id}.js`,
                sha256: createHash('sha256').update(text).digest('hex'),
                sources: [source(id)],
                pinCategories: [],
            },
        };
    });
    const manifest = PluginManifestSchema.parse({
        id: pluginId,
        name: 'P',
        version: '1.0.0',
        sdkApi: SDK_API,
        minSdk: LIVE_FILES_SDK,
        games: manifestGames,
    });
    return { dir, manifest };
}
