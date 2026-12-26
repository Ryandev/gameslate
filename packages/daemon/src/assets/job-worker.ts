import { parentPort, Worker } from 'node:worker_threads';
import { loadQuickJs } from '@gameslate/sdk/host';
import { runAssetJob, type AssetJob, type JobEvent, type JobResult } from './job.js';
import { builderCount, spawnBuilder } from './builder-worker.js';
import { errorFromWorker, errorToWorker, type WorkerFailure } from './job-listing.js';
import { placeMessage, readPlaceMessage } from './job-priority.js';
import { loadWebpEncoder } from './webp.js';
import { guard } from '@gameslate/sdk';

/*
 * Extraction runs in a worker thread, so a long build never blocks the daemon (or the live
 * sandboxes on its thread). The worker is the daemon's own entry file started with a job in its
 * workerData; cancelling sets a shared flag the job checks between assets.
 */

const JOB_KIND = 'gameslate-asset-job';

interface WorkerJob {
    kind: typeof JOB_KIND;
    job: AssetJob;
    cancelFlag: SharedArrayBuffer;
    /** set when the game a gentle build is for quits (MAP-480) */
    hurryFlag: SharedArrayBuffer;
    /** the daemon's entry file, which builder threads run too */
    entryFile: string;
}

type WorkerMessage =
    | { type: 'event'; event: JobEvent }
    | { type: 'log'; line: string }
    | { type: 'done'; result: JobResult }
    | ({ type: 'error' } & WorkerFailure);

export function isAssetJobWorker(data: unknown): data is WorkerJob {
    return typeof data === 'object' && data !== null && Reflect.get(data, 'kind') === JOB_KIND;
}

/** The two flags shared with the worker: stop after the asset being built, and the game quit. */
export function makeJobFlags() {
    const cancelFlag = new SharedArrayBuffer(4);
    const hurryFlag = new SharedArrayBuffer(4);
    return {
        cancelFlag,
        hurryFlag,
        cancel: () => Atomics.store(new Int32Array(cancelFlag), 0, 1),
        hurry: () => Atomics.store(new Int32Array(hurryFlag), 0, 1),
    };
}

/** What the worker reads of the flags `makeJobFlags` made. */
export function readJobFlags(data: Pick<WorkerJob, 'cancelFlag' | 'hurryFlag'>) {
    const cancelled = new Int32Array(data.cancelFlag);
    const hurried = new Int32Array(data.hurryFlag);
    return {
        isCancelled: () => Atomics.load(cancelled, 0) === 1,
        isHurried: () => Atomics.load(hurried, 0) === 1,
    };
}

/** The worker side: run the job and report back. */
export async function runAssetJobWorker(data: WorkerJob): Promise<void> {
    const port = parentPort;
    guard(port, 'not in a worker');
    const post = (m: WorkerMessage) => port.postMessage(m);
    const flags = readJobFlags(data);
    try {
        const [quickJs, webp] = await Promise.all([loadQuickJs(), loadWebpEncoder()]);
        const log = (line: string) => post({ type: 'log', line });
        const result = await runAssetJob(
            quickJs,
            data.job,
            {
                onEvent: event => post({ type: 'event', event }),
                isCancelled: flags.isCancelled,
                isHurried: flags.isHurried,
                log,
                watchPlace: move =>
                    port.on('message', m => {
                        const entered = readPlaceMessage(m);
                        if (entered) move(entered.place);
                    }),
            },
            {
                webp,
                parallel: {
                    count: builderCount(data.job.gentle === true),
                    spawn: () => spawnBuilder(data.entryFile, data.job, log),
                },
            },
        );
        post({ type: 'done', result });
    } catch (e) {
        /* Recovered: the job failure is posted to the parent as an 'error' message, which owns
         * reporting it */
        post({ type: 'error', ...errorToWorker(e) });
    }
}

export interface RunningJob {
    done: Promise<JobResult>;
    /** stop after the asset being built */
    cancel(): void;
    /** the game quit: a gentle build stops resting (MAP-480) */
    hurry?(): void;
    /** the player entered a place: the parts that build it go first (MAP-330) */
    enterPlace?(place: string | null): void;
}

/** Starts a job in a worker running `entryFile` (the daemon's own entry). */
export function startAssetJob(
    entryFile: string,
    job: AssetJob,
    hooks: { onEvent: (e: JobEvent) => void; log: (line: string) => void },
): RunningJob {
    const { cancelFlag, hurryFlag, cancel, hurry } = makeJobFlags();
    const workerData: WorkerJob = { kind: JOB_KIND, job, cancelFlag, hurryFlag, entryFile };
    const worker = new Worker(entryFile, { workerData });
    const done = new Promise<JobResult>((resolve, reject) => {
        worker.on('message', (m: WorkerMessage) => {
            if (m.type === 'event') hooks.onEvent(m.event);
            else if (m.type === 'log') hooks.log(m.line);
            else if (m.type === 'done') resolve(m.result);
            else reject(errorFromWorker(m));
        });
        worker.on('error', reject);
        /* after `done` this is a no-op; before it, a clean exit still means the job never finished */
        worker.on('exit', code => {
            reject(new Error(`the extraction worker stopped (exit ${code}) before finishing`));
        });
    }).finally(() => void worker.terminate());
    return {
        done,
        cancel,
        hurry,
        enterPlace: place => worker.postMessage(placeMessage(place)),
    };
}
