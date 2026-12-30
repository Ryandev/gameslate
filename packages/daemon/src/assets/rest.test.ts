import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { builderCount } from './builder-worker.js';
import { rest, restMs, runAssetJob, type AssetBuilder } from './job.js';
import { restPacer } from './job-rest.js';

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

/* MAP-322: the rest a part owes is paid in short rests, the rest owed carried on */
describe('the pacing of a gentle build’s rests', () => {
    const CAP_MS = 5_000;

    it('MAP-322: after a part of three minutes the rest is the cap, not three minutes', () => {
        expect(restPacer(true)(5, 180_000)).toBe(CAP_MS);
    });

    it('MAP-322: the rests of a run add up to what its parts took, none past the cap, none after the last', () => {
        const tooks = [180_000, ...Array.from({ length: 200 }, () => 40)];
        const next = restPacer(true);
        const rests = tooks.map((took, i) => next(tooks.length - 1 - i, took));
        expect(Math.max(...rests)).toBeLessThanOrEqual(CAP_MS);
        expect(rests.at(-1)).toBe(0);
        const worked = tooks.slice(0, -1).reduce((a, b) => a + b, 0);
        expect(rests.reduce((a, b) => a + b, 0)).toBe(worked);
    });

    it('MAP-322: an ordinary build rests not at all, a gentle one with parts under the cap as before', () => {
        expect(restPacer(false)(3, 40)).toBe(0);
        const next = restPacer(true);
        expect([next(2, 40), next(1, 7), next(0, 40)]).toEqual([40, 7, 0]);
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

    const parts = (gentle: boolean) => partsTaking([PART_MS, PART_MS, PART_MS], gentle);

    /* one part per entry, each taking that long of the fake clock */
    async function partsTaking(tooks: number[], gentle = true, isHurried?: () => boolean) {
        const events: Array<{ kind: string; at: number }> = [];
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-rest-'));
        try {
            const input = path.join(dir, 'input.bin');
            fs.writeFileSync(input, 'x');
            const starts: number[] = [];
            const ids = tooks.map((_t, i) => `p${i}`);
            const guest = GUEST.replace("['a', 'b', 'c']", JSON.stringify(ids));
            const spawn = (): AssetBuilder => ({
                build: async id => {
                    starts.push(performance.now());
                    await new Promise(r => setTimeout(r, tooks[ids.indexOf(id)] ?? PART_MS));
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
                    code: guest,
                    inputs: [input],
                    pick: 'files',
                    outDir: path.join(dir, 'out'),
                    gentle,
                },
                {
                    onEvent: e => events.push({ kind: e.kind, at: performance.now() }),
                    isCancelled: () => false,
                    isHurried,
                    log: () => undefined,
                },
                { parallel: { count: 1, spawn } },
            );
            await vi.runAllTimersAsync();
            await job;
            return { starts, events, endedAt: performance.now() };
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

    it('MAP-322: after one part of three minutes the next starts a rest of the cap later, not three minutes', async () => {
        const { starts } = await partsTaking([180_000, 40, 40]);
        const first = starts[0] ?? NaN;
        expect(starts.map(t => t - first)).toEqual([
            0,
            180_000 + 5_000,
            180_000 + 5_000 + 40 + 5_000,
        ]);
    });

    it('MAP-480: a rest under way ends within a slice of the game quitting, and no later part rests', async () => {
        const quitAt = 180_000 + 2_000;
        let quit = false;
        setTimeout(() => (quit = true), quitAt);
        const { starts, events } = await partsTaking([180_000, 40, 40], true, () => quit);
        const first = starts[0] ?? NaN;
        const rel = starts.map(t => t - first);
        /* nothing says it is resting after the quit: the bar reads as an ordinary build */
        expect(events.filter(e => e.kind === 'resting' && e.at - first > quitAt)).toEqual([]);
        expect(events.some(e => e.kind === 'resting')).toBe(true);
        expect(rel[1]).toBeGreaterThanOrEqual(quitAt);
        expect(rel[1]).toBeLessThanOrEqual(quitAt + 100);
        /* the owed rests are dropped: the third part follows the second at once */
        expect((rel[2] ?? NaN) - (rel[1] ?? NaN)).toBe(40);
    });

    it('MAP-480: a build never hurried keeps resting', async () => {
        const { starts } = await partsTaking([180_000, 40, 40], true, () => false);
        const first = starts[0] ?? NaN;
        expect(starts[1] === undefined ? NaN : starts[1] - first).toBe(185_000);
    });

    it('MAP-86: an ordinary build does not rest', async () => {
        const { starts, endedAt } = await parts(false);
        const first = starts[0] ?? NaN;
        expect(starts.map(t => t - first)).toEqual([0, PART_MS, 2 * PART_MS]);
        expect(endedAt - first).toBe(3 * PART_MS);
    });
});
