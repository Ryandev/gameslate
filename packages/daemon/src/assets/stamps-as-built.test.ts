import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { runAssetJob, type AssetBuilder, type AssetJob } from './job.js';

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const IDS = ['a', 'b', 'c', 'd'];
const GUEST = `globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ${JSON.stringify(IDS)}.map(id => ({ id, label: id })), notes: [] }),
    buildAsset: () => '[]',
};`;

/* MAP-323: a run cut short (the process killed) leaves the parts it stored as up to date */
describe('stamps are saved as the parts are stored', () => {
    it('MAP-323: a run killed as its third part starts leaves two parts up to date, and the next run builds the rest', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-stamps-'));
        try {
            const input = path.join(dir, 'input.bin');
            fs.writeFileSync(input, 'x');
            const job: AssetJob = {
                coreVersion: 'test',
                pluginId: 'p',
                assetCode: { pluginId: 'p', name: 'P', version: '1', sha256: 'c'.repeat(64) },
                pinCategories: [],
                gameId: 'g',
                code: GUEST,
                inputs: [input],
                pick: 'files',
                outDir: path.join(dir, 'out'),
            };
            const killedAt = path.join(dir, 'killed');
            /* the folder as it is when the third part starts is all a killed process leaves */
            const spawn = (): AssetBuilder => ({
                build: id => {
                    if (id === 'c') fs.cpSync(job.outDir, killedAt, { recursive: true });
                    return Promise.resolve({
                        outputs: [
                            { kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } },
                        ],
                        binaries: [],
                    });
                },
                isAlive: () => true,
                close: () => undefined,
            });
            const hooks = {
                onEvent: () => undefined,
                isCancelled: () => false,
                log: () => undefined,
            };
            await runAssetJob(quickJs, job, hooks, { parallel: { count: 1, spawn } });
            expect(fs.existsSync(killedAt)).toBe(true);
            const next = await runAssetJob(quickJs, { ...job, outDir: killedAt }, hooks, {
                parallel: { count: 1, spawn },
            });
            expect(next.upToDate).toBe(2);
            expect(next.built).toBe(2);
            /* replaced whole: no half-written temporary left beside it */
            expect(fs.readdirSync(killedAt).filter(f => f.endsWith('.tmp'))).toEqual([]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
