import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ASSET_LIMITS } from '@mabelguide/sdk/host';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILD_DEADLINE_MS, spawnBuilder, type ThreadBuilder } from './builder-worker.js';
import { HeldUpError } from './held-up.js';
import type { AssetJob } from './job.js';

/* Stand-in builder threads: the real entry is the daemon's bundle, so each test writes its own. */
function entry(body: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-builder-'));
    const file = path.join(dir, 'entry.mjs');
    fs.writeFileSync(file, `import { parentPort } from 'node:worker_threads';\n${body}\n`);
    return file;
}

const HANGS = entry(`parentPort.on('message', () => {}); setInterval(() => {}, 1000);`);
/* holds every id it's sent and answers them all once it's sent 'release' */
const ANSWERS_ON_RELEASE = entry(`const held = [];
parentPort.on('message', id => {
    held.push(id);
    if (id === 'release') held.splice(0).forEach(i => parentPort.postMessage({ type: 'built', id: i, outputs: [], binaries: [] }));
});`);
const job = { gameId: 'g' } as unknown as AssetJob;
const NOTHING_BUILT = { outputs: [], binaries: [] };

/* Watches a promise without awaiting it, so a test can ask whether it has settled yet. */
function track(p: Promise<unknown>): { settled: () => boolean } {
    let settled = false;
    p.then(
        () => (settled = true),
        () => (settled = true),
    );
    return { settled: () => settled };
}

/*
 * The deadline's clock is faked, so machine load can't move it: until a test advances it, no
 * deadline fires however slowly a thread starts or answers. The threads themselves run in real
 * time. (A real 1.5 s deadline failed under a loaded full check: backlog item 46.)
 */
describe('builder thread deadline', () => {
    const deadlineMs = 10_000;
    /* real time for a real thread to start and answer, on a loaded machine too */
    const THREAD_TIMEOUT_MS = 30_000;
    const started: ThreadBuilder[] = [];
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => {
        started.splice(0).forEach(b => b.close());
        vi.useRealTimers();
    });
    const spawn = (file: string) => {
        const b = spawnBuilder(file, job, () => {}, deadlineMs);
        started.push(b);
        return b;
    };

    it(
        'stops a thread whose asset never finishes, at the deadline and not before',
        async () => {
            const b = spawn(HANGS);
            const built = b.build('map.e1m1');
            const watched = track(built);
            await vi.advanceTimersByTimeAsync(deadlineMs - 1);
            expect(watched.settled()).toBe(false);
            expect(b.isAlive()).toBe(true);
            await vi.advanceTimersByTimeAsync(1);
            await expect(built).rejects.toThrow(
                /asset map\.e1m1 didn't finish within 10 s: its builder thread was stopped/,
            );
            expect(b.isAlive()).toBe(false);
            /* HANGS never ends by itself: the thread ending means it was terminated, so a hung
             * sandbox lets go of its memory and CPU (the test times out if it isn't) */
            await b.exited;
            await expect(b.build('map.e1m2')).rejects.toThrow(/didn't finish/);
        },
        THREAD_TIMEOUT_MS,
    );

    it(
        'leaves a thread that answers in time alone, after the deadline too',
        async () => {
            const b = spawn(ANSWERS_ON_RELEASE);
            const built = b.build('a');
            track(built);
            await vi.advanceTimersByTimeAsync(deadlineMs - 1);
            expect(b.isAlive()).toBe(true);
            await expect(b.build('release')).resolves.toEqual(NOTHING_BUILT);
            await expect(built).resolves.toEqual(NOTHING_BUILT);
            await vi.advanceTimersByTimeAsync(deadlineMs * 2);
            expect(b.isAlive()).toBe(true);
            await expect(b.build('release')).resolves.toEqual(NOTHING_BUILT);
        },
        THREAD_TIMEOUT_MS,
    );

    it(
        'hands on that a part was only held up by a busy PC (ASSETS-75)',
        async () => {
            const answers = (heldUp: string) =>
                entry(`parentPort.on('message', id =>
    parentPort.postMessage({ type: 'failed', id, error: 'interrupted'${heldUp} }));`);
            await expect(spawn(answers(', heldUp: true')).build('a')).rejects.toBeInstanceOf(
                HeldUpError,
            );
            await expect(spawn(answers(', heldUp: false')).build('a')).rejects.not.toBeInstanceOf(
                HeldUpError,
            );
        },
        THREAD_TIMEOUT_MS,
    );

    it("gives the sandbox's own budget the first say", () => {
        expect(BUILD_DEADLINE_MS).toBeGreaterThan(ASSET_LIMITS.loadWallMs + ASSET_LIMITS.callMs);
    });
});
