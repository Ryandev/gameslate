import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlugin } from '../../build/build-plugin.mjs';
import { describeBuiltGames } from './describe-built-games.js';

/* TEMPLATE-35: `mabel-plugin build` says, for each live file, whether zod is in it and which import
 * brought it. A plugin by game of two games, one of them importing zod for a shape of its own. */
const BUILD_BUDGET_MS = 60_000;
const ROOT = path.resolve(__dirname, '../../../..');
const alias = {
    '@mabelguide/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@mabelguide/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
    zod: path.join(ROOT, 'node_modules/zod'),
};
const lines = (...l: string[]) => l.join('\n');

function gameCode(id: string, extraImport: string, describe: string) {
    return lines(
        "import { themeFromSeeds, evaluate, type GamePack } from '@mabelguide/sdk';",
        "import type { PluginModule } from '@mabelguide/sdk/plugin';",
        extraImport,
        `const pack: GamePack = { id: '${id}', title: '${id}', world: { unitsPerMeter: 1 },`,
        "    theme: themeFromSeeds({ base: '#101826', accent: '#f2b84b', page: ['#b4c4e0', '#7a8eb4'] }),",
        '    catalogue: { items: [], counters: [], flagSets: [], inventoryLayouts: [], missions: [],',
        '        collectibles: [], reference: [], chips: [], pinRules: [] },',
        `    describeState: () => [typeof evaluate, ${describe}] };`,
        'const source = {',
        `    gameId: '${id}', stateSchemaVersion: 2, capabilities: [],`,
        "    supportedBuildIds: new Map([['abc', { region: 'us' }]]), executableHints: ['x.exe'],",
        '    createSession: () => null };',
        `const plugin: PluginModule = { id: 'demo', packs: [pack], sources: [source] };`,
        'export default plugin;',
    );
}

const MANIFEST = {
    id: 'demo',
    name: 'Demo',
    version: '0.1.0',
    sdkApi: 5,
    minSdk: '0.63.0',
    games: ['a', 'b'].map(id => ({
        id,
        title: id,
        builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
    })),
};

describe('the build says whether zod is in each live file (TEMPLATE-35)', () => {
    it(
        'names the file that has none, and the import that brought it into the one that has',
        { timeout: BUILD_BUDGET_MS },
        async () => {
            const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-zod-report-'));
            const src = path.join(root, 'plugin');
            fs.mkdirSync(path.join(src, 'live'), { recursive: true });
            fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(MANIFEST));
            fs.writeFileSync(path.join(src, 'live/a.ts'), gameCode('a', '', "'a'"));
            fs.writeFileSync(
                path.join(src, 'live/b.ts'),
                gameCode('b', "import { z } from 'zod';", "z.string().parse('b')"),
            );
            const said: string[] = [];
            await buildPlugin({
                srcDir: src,
                outDir: path.join(root, 'dist'),
                testedWith: ['2.3.0'],
                alias,
                describeGames: describeBuiltGames,
                report: line => said.push(line),
            });
            expect(said).toHaveLength(2);
            expect(said[0]).toBe('zod is not in live-a.js');
            expect(said[1]).toMatch(/^zod is in live-b\.js: \d+ KB, brought by .*live\/b\.ts/);
        },
    );

    it('says nothing when it is given no report', { timeout: BUILD_BUDGET_MS }, async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-zod-report-'));
        const src = path.join(root, 'plugin');
        fs.mkdirSync(path.join(src, 'live'), { recursive: true });
        fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(MANIFEST));
        for (const id of ['a', 'b'])
            fs.writeFileSync(path.join(src, `live/${id}.ts`), gameCode(id, '', `'${id}'`));
        await expect(
            buildPlugin({
                srcDir: src,
                outDir: path.join(root, 'dist'),
                testedWith: ['2.3.0'],
                alias,
                describeGames: describeBuiltGames,
            }),
        ).resolves.toMatchObject({ id: 'demo' });
    });
});
