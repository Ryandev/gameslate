import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadQuickJs } from '@gameslate/sdk/host';
import { builderCount } from './builder-worker.js';
import { rest, restMs, runAssetJob, type AssetBuilder } from './job.js';

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});
/* every wait here is the fake clock's, so a loaded check cannot change what is asserted */
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
    vi.useRealTimers();
});

/* How a gentle build spares the game's frame rate (MAP-86) and ends its rests (MAP-104). */

describe('the rests of a gentle build', () => {
    it.each([
        { gentle: true, left: 3, took: 40, ms: 40 },
        { gentle: true, left: 1, took: 7, ms: 7 },
        { gentle: true, left: 0, took: 40, ms: 0 },
        { gentle: false, left: 3, took: 40, ms: 0 },
        { gentle: false, left: 0, took: 40, ms: 0 },
    ])('MAP-86, MAP-104: gentle $gentle, $left left, took $took: rests $ms ms', row => {
        expect(restMs(row.gentle, row.left, row.took)).toBe(row.ms);
    });

    it('MAP-86: a gentle build gets one builder thread, and an ordinary one is not held to it', () => {
        expect(builderCount(true)).toBe(1);
        expect(builderCount(false)).toBeGreaterThanOrEqual(1);
        expect(builderCount()).toBe(builderCount(false));
    });

    it('MAP-86: a rest lasts as long as asked when nothing cancels it', async () => {
        let over = false;
        void rest(250, () => false).then(() => (over = true));
        await vi.advanceTimersByTimeAsync(249);
        expect(over).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(over).toBe(true);
    });

    it('MAP-104: a cancel ends a long rest within a tenth of a second, not after the part’s whole time', async () => {
        let cancelled = false;
        let over = false;
        setTimeout(() => (cancelled = true), 50);
        void rest(60_000, () => cancelled).then(() => (over = true));
        await vi.advanceTimersByTimeAsync(50);
        expect(over).toBe(false);
        /* the slice it waits in: 0.1 s, so the cancel at 50 ms is seen by 100 ms */
        await vi.advanceTimersByTimeAsync(50);
        expect(over).toBe(true);
    });
});

/* runAssetJob with a builder that takes PART_MS of the fake clock for each part */
describe('the rests between the parts of a build (drain)', () => {
    const PART_MS = 40;
    const GUEST = `globalThis.__gsAssets = {
        games: () => ['g'],
        listAssets: () => JSON.stringify({ assets: ['a', 'b', 'c'].map(id => ({ id, label: id })), notes: [] }),
        buildAsset: () => '[]',
    };`;

    async function parts(gentle: boolean) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-rest-'));
        try {
            const input = path.join(dir, 'input.bin');
            fs.writeFileSync(input, 'x');
            const starts: number[] = [];
            const spawn = (): AssetBuilder => ({
                build: async id => {
                    starts.push(performance.now());
                    await new Promise(r => setTimeout(r, PART_MS));
                    return {
                        outputs: [
                            { kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } },
                        ],
                        binaries: [],
                    };
                },
                isAlive: () => true,
                close: () => undefined,
            });
            const job = runAssetJob(
                quickJs,
                {
                    coreVersion: 'test',
                    pluginId: 'p',
                    assetCode: { pluginId: 'p', name: 'P', version: '1', sha256: 'c'.repeat(64) },
                    pinCategories: [],
                    gameId: 'g',
                    code: GUEST,
                    inputs: [input],
                    pick: 'files',
                    outDir: path.join(dir, 'out'),
                    gentle,
                },
                { onEvent: () => undefined, isCancelled: () => false, log: () => undefined },
                { parallel: { count: 1, spawn } },
            );
            await vi.runAllTimersAsync();
            await job;
            return { starts, endedAt: performance.now() };
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    it('MAP-86, MAP-104: a gentle build rests as long as each part took, between the parts only', async () => {
        const { starts, endedAt } = await parts(true);
        const first = starts[0] ?? NaN;
        /* a part, then its rest, before the next; and nothing after the last */
        expect(starts.map(t => t - first)).toEqual([0, 2 * PART_MS, 4 * PART_MS]);
        expect(endedAt - first).toBe(5 * PART_MS);
    });

    it('MAP-86: an ordinary build does not rest', async () => {
        const { starts, endedAt } = await parts(false);
        const first = starts[0] ?? NaN;
        expect(starts.map(t => t - first)).toEqual([0, PART_MS, 2 * PART_MS]);
        expect(endedAt - first).toBe(3 * PART_MS);
    });
});
