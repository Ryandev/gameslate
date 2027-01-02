import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { newRigRoot, writeRigPlugin } from '../testing/open-rig.js';
import { bundledWorkerEntry, closeWorkers, workerOn } from '../testing/worker-entry.js';
import { inspectOnThread } from './install-check-worker.js';
import { openOnThread } from './open-plugin-worker.js';
import { PLUGIN_WORKER_ENV, type PluginWorker } from './plugin-worker.js';
import { ThreadFailure } from './thread-failure.js';

/* The one thread all the checks and opens of a start share (PLUGINLOAD-48 to 50). The stub threads below speak the
 * thread's protocol in a few lines; the real bundle is run at the end. */

let home = '';
let root = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-worker-')));
    root = newRigRoot();
});
afterEach(() => {
    vi.useRealTimers();
    closeWorkers();
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
});

const log = () => path.join(home, 'log.txt');
const lines = () => fs.readFileSync(log(), 'utf8').trim().split('\n');

/* a thread's file that answers `{ n }` with `{ n }` after a moment, and notes what it saw in the log; an order can
 * say `stuck` (no answer), `exit` (the thread ends), or `odd` (an answer that is no answer) */
function stub(): string {
    const file = path.join(home, 'stub.mjs');
    fs.writeFileSync(
        file,
        `import fs from 'node:fs';
import { parentPort, threadId } from 'node:worker_threads';
parentPort.on('message', ({ request, order }) => {
    fs.appendFileSync(${JSON.stringify(log())}, 'in ' + order.n + ' on ' + threadId + '\\n');
    if (order.exit) process.exit(3);
    if (order.stuck) return;
    setTimeout(() => {
        fs.appendFileSync(${JSON.stringify(log())}, 'out ' + order.n + '\\n');
        parentPort.postMessage({
            request,
            reply: order.odd ? { n: 'odd' } : { n: order.n, env: order.env ? Object.keys(process.env) : [] },
        });
    }, 20);
});`,
    );
    return file;
}

const ask = (worker: PluginWorker, order: object, limitMs = 10_000) =>
    worker.request({
        order,
        reply: z.object({ n: z.number() }),
        limitMs,
        what: 'the test',
    });

describe('PLUGINLOAD-48: one thread serves every request', () => {
    it('PLUGINLOAD-48: requests made together are answered one after another by one thread, each in its turn', async () => {
        const worker = workerOn(stub());
        expect(worker.started).toBe(0);
        const answers = await Promise.all([1, 2, 3].map(n => ask(worker, { n })));
        expect(answers).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
        /* the thread is started once, and a request is sent only when the one before it is answered */
        expect(worker.started).toBe(1);
        expect(lines().map(line => line.replace(/ on \d+/, ''))).toEqual([
            'in 1',
            'out 1',
            'in 2',
            'out 2',
            'in 3',
            'out 3',
        ]);
        expect(new Set(lines().flatMap(line => line.match(/ on (\d+)/)?.slice(1) ?? [])).size).toBe(
            1,
        );
        /* a request later on is served by it too */
        expect(await ask(worker, { n: 4 })).toEqual({ n: 4 });
        expect(worker.started).toBe(1);
    });

    it('PLUGINLOAD-48: a check and an open of real plugins, on the daemon’s real entry, share one thread', async () => {
        const dir = writeRigPlugin(root, { id: 'good', game: 'good-game' });
        const read = readPluginManifest(dir);
        if ('problem' in read) throw new Error(read.problem);
        const worker = workerOn(await bundledWorkerEntry(home));
        const checked = await inspectOnThread(dir, read.manifest, {
            worker,
            home,
            coreVersion: '9.9.9',
            log: () => undefined,
            engineDropped: () => undefined,
        });
        expect(checked).toBeNull();
        const opened = await openOnThread(dir, read.manifest, {
            worker,
            coreVersion: '9.9.9',
            log: () => undefined,
        });
        expect(typeof opened).toBe('object');
        const again = await inspectOnThread(dir, read.manifest, {
            worker,
            home,
            coreVersion: '9.9.9',
            log: () => undefined,
            engineDropped: () => undefined,
        });
        expect(again).toBeNull();
        expect(worker.started).toBe(1);
    }, 60_000);

    it('PLUGINLOAD-48: each request says when it is over, whatever it came to', async () => {
        const worker = workerOn(stub());
        let over = 0;
        const counted = (order: object) =>
            worker.request({
                order,
                reply: z.object({ n: z.number() }),
                limitMs: 10_000,
                what: 'the test',
                over: () => {
                    over += 1;
                },
            });
        await counted({ n: 1 });
        await expect(counted({ n: 2, odd: true })).rejects.toBeInstanceOf(ThreadFailure);
        expect(over).toBe(2);
    });
});

describe('PLUGINLOAD-52: the thread is started with only the environment it uses', () => {
    const UNRELATED = 'MABEL_TEST_1634E_UNRELATED';

    it('PLUGINLOAD-52: a variable of the daemon that the thread has no use for is not in its environment, and one it reads is', async () => {
        vi.stubEnv(UNRELATED, 'something the daemon holds');
        vi.stubEnv('DEBUG', 'mabel:*');
        const worker = workerOn(stub());
        const said = await worker.request({
            order: { n: 1, env: true },
            reply: z.object({ n: z.number(), env: z.array(z.string()) }),
            limitMs: 10_000,
            what: 'the test',
        });
        vi.unstubAllEnvs();
        expect(said.env).not.toContain(UNRELATED);
        expect(said.env).toContain('DEBUG');
        expect(said.env.every(key => PLUGIN_WORKER_ENV.includes(key))).toBe(true);
    });
});

describe('PLUGINLOAD-49: a thread that fails ends, and the next request starts another', () => {
    it('PLUGINLOAD-49: one that never answers is stopped at its limit, and the request behind it is answered by a new thread', async () => {
        const worker = workerOn(stub());
        const stuck = ask(worker, { n: 1, stuck: true }, 200);
        const behind = ask(worker, { n: 2 });
        await expect(stuck).rejects.toThrow(/the test did not end in time/);
        expect(await behind).toEqual({ n: 2 });
        expect(worker.started).toBe(2);
    });

    it('PLUGINLOAD-49: one that ends, and one whose answer can’t be read, each fail their request with words', async () => {
        const worker = workerOn(stub());
        expect(await ask(worker, { n: 1 })).toEqual({ n: 1 });
        await expect(ask(worker, { n: 2, exit: true })).rejects.toThrow(
            /the test stopped \(exit 3\)/,
        );
        expect(worker.running).toBe(false);
        expect(await ask(worker, { n: 3 })).toEqual({ n: 3 });
        await expect(ask(worker, { n: 4, odd: true })).rejects.toThrow(
            /the test gave an answer nobody can read/,
        );
        /* it is ended, for what it did say is no use: the next is served by a new one */
        expect(worker.running).toBe(false);
        expect(await ask(worker, { n: 5 })).toEqual({ n: 5 });
        expect(worker.started).toBe(3);
    });

    it('PLUGINLOAD-49: a failure is a `ThreadFailure`, which says nothing of the plugin’s bytes (PLUGINLOAD-46)', async () => {
        const worker = workerOn(stub());
        await expect(ask(worker, { n: 1, exit: true })).rejects.toBeInstanceOf(ThreadFailure);
    });
});

describe('PLUGINLOAD-50: the thread ends after a minute with nothing to do', () => {
    it('PLUGINLOAD-50: it stays while requests keep coming, and ends once the idle time has passed', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const worker = workerOn(stub(), 60_000);
        expect(await ask(worker, { n: 1 })).toEqual({ n: 1 });
        vi.advanceTimersByTime(59_999);
        expect(worker.running).toBe(true);
        /* a request then starts the time over, and is served by the same thread */
        expect(await ask(worker, { n: 2 })).toEqual({ n: 2 });
        vi.advanceTimersByTime(59_999);
        expect(worker.running).toBe(true);
        expect(worker.started).toBe(1);
        vi.advanceTimersByTime(1);
        expect(worker.running).toBe(false);
        /* nothing is lost: the next request starts one */
        expect(await ask(worker, { n: 3 })).toEqual({ n: 3 });
        expect(worker.started).toBe(2);
    });

    it('PLUGINLOAD-50: it is not ended while a request is still waiting for it', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const worker = workerOn(stub(), 100);
        const first = ask(worker, { n: 1 });
        const second = ask(worker, { n: 2 });
        expect(await first).toEqual({ n: 1 });
        vi.advanceTimersByTime(1_000);
        expect(await second).toEqual({ n: 2 });
        expect(worker.started).toBe(1);
    });
});
