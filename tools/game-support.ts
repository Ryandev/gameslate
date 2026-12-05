import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupportCodeContext } from '@gameslate/sdk';
import {
    inspectPlugin,
    loadQuickJs,
    readPluginManifest,
    supportContextsFromPlugin,
    verifyOrWriteSupportDocs,
} from '@gameslate/sdk/host';
import { packs } from '../games/index.js';
import pdLive from '../games/plugins/perfect-dark/live.js';
import sohAssets from '../games/plugins/shipofharkinian/assets.js';
import sohLive from '../games/plugins/shipofharkinian/live.js';
import ts2Live from '../games/plugins/timesplitters-2/live.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const write = process.argv.includes('--write');
const checkExternal = process.argv.includes('--all');

async function main(): Promise<void> {
    const allProblems: string[] = [];

    const allSources = [...sohLive.sources, ...pdLive.sources, ...ts2Live.sources];
    const codeByGame = new Map<string, SupportCodeContext>(
        packs.map(pack => [
            pack.id,
            {
                pack,
                sources: allSources.filter(s => s.gameId === pack.id),
                hasAssetExtractor: sohAssets.extractors.has(pack.id),
                hasTimelines: Boolean(pack.ui?.timelines),
            },
        ]),
    );
    const localRes = verifyOrWriteSupportDocs({
        gamesDir: path.join(rootDir, 'games'),
        topReadmePath: path.join(rootDir, 'games', 'README.md'),
        expectedGameIds: packs.map(p => p.id),
        codeByGame,
        write,
    });
    for (const p of localRes.problems) allProblems.push(`games/: ${p}`);
    if (localRes.problems.length === 0) {
        console.info(`games/ support docs OK (${localRes.entries.length} games)`);
    }

    if (checkExternal) {
        const qjs = await loadQuickJs();
        const externals = [
            {
                label: 'gameslate-n64',
                gamesDir: path.resolve(rootDir, '../gameslate-n64/plugin'),
                builtDir: path.resolve(rootDir, '../gameslate-n64/dist/n64'),
                topReadmePath: path.resolve(rootDir, '../gameslate-n64/README.md'),
            },
            {
                label: 'gameslate-idtech1',
                gamesDir: path.resolve(rootDir, '../gameslate-idtech1/src'),
                builtDir: path.resolve(rootDir, '../gameslate-idtech1/dist/idtech1'),
                topReadmePath: path.resolve(rootDir, '../gameslate-idtech1/README.md'),
            },
        ];
        for (const ext of externals) {
            if (!fs.existsSync(ext.builtDir)) continue;
            const read = readPluginManifest(ext.builtDir);
            if ('problem' in read) {
                allProblems.push(`${ext.label}: ${read.problem}`);
                continue;
            }
            const inspected = inspectPlugin(qjs, ext.builtDir, read.manifest, {
                coreVersion: '2.3.0',
                log: () => undefined,
            });
            if (typeof inspected === 'string') {
                allProblems.push(`${ext.label}: ${inspected}`);
                continue;
            }
            const res = verifyOrWriteSupportDocs({
                gamesDir: ext.gamesDir,
                topReadmePath: ext.topReadmePath,
                expectedGameIds: read.manifest.games.map(g => g.id),
                codeByGame: supportContextsFromPlugin(inspected),
                write,
            });
            for (const p of res.problems) allProblems.push(`${ext.label}: ${p}`);
            if (res.problems.length === 0) {
                console.info(`${ext.label} support docs OK (${res.entries.length} games)`);
            }
        }
    }

    for (const p of allProblems) console.error(`refused: ${p}`);
    if (allProblems.length > 0) process.exit(1);
}

await main();
