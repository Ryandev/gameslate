import { parentPort, Worker } from 'node:worker_threads';
import { guard } from '@mabelguide/sdk';
import { gameFolderRoots, hostFolders } from '../game-folders/game-folders.js';
import { RunningFolders, type RunningFoldersSeed } from '../game-folders/running-folders.js';
import {
    thisPcKnownFolders,
    type KnownFoldersState,
} from '../game-folders/windows-known-folders.js';
import { lookForListing, type LookAsk, type LookFound } from './listing-look.js';
import type { ListingDisk } from './listing-looks.js';

/*
 * The plugin list's look at the disk, on a thread of its own (SETTINGS-851): the folder rule asks
 * the disk thousands of things in one go, and a busy disk may keep each waiting, which on the
 * daemon's own thread stopped the live game and every page. The thread is the daemon's entry file
 * started again, as a map build's is (assets/job-worker.ts). It holds nothing between looks: all it
 * needs comes with each.
 */

const LOOK_KIND = 'mabel-listing-look';

/** The thread is let go when no list was asked for this long: Settings was closed. */
export const LOOK_THREAD_IDLE_MS = 60_000;

/** A look that takes longer than this is given up: a folder on a drive that stopped answering. */
export const LOOK_LIMIT_MS = 120_000;

/** What a look needs besides the question: what the daemon's own thread holds in memory. */
interface LookOrder {
    ask: LookAsk;
    home: string;
    running: RunningFoldersSeed;
    /** Windows' answer on the player's own folders, asked by the daemon (FILES-19) */
    known: KnownFoldersState;
}

type LookReply = ({ kind: 'found'; found: LookFound } | { kind: 'failed'; why: string }) & {
    lines: string[];
};

export const isListingLookWorker = (data: unknown): boolean =>
    typeof data === 'object' && data !== null && Reflect.get(data, 'kind') === LOOK_KIND;

/** The thread's side of one look. */
export function answerOrder({ ask, home, running, known }: LookOrder): LookReply {
    const lines: string[] = [];
    const log = (line: string) => {
        lines.push(line);
    };
    try {
        const host = hostFolders(undefined, undefined, () => known);
        const pc = gameFolderRoots(home, log, host, RunningFolders.from(running, log));
        return { kind: 'found', found: lookForListing(pc, ask, log), lines };
    } catch (e) {
        /* Reported: the daemon's thread fails the request with it */
        return { kind: 'failed', why: e instanceof Error ? e.message : String(e), lines };
    }
}

/** The thread: one answer for each order, until the daemon lets it go. */
export function runListingLookWorker(): void {
    const port = parentPort;
    guard(port, 'not in a worker');
    port.on('message', (order: LookOrder) => port.postMessage(answerOrder(order)));
}

/** The daemon's `ListingDisk`: each look is made on the thread, started when first needed. */
export function listingThread(opts: {
    /** the daemon's own entry file */
    entryFile: string;
    home: string;
    running: RunningFolders;
    log: (line: string) => void;
}): ListingDisk {
    let worker: Worker | null = null;
    let waiting: { resolve: (r: LookReply) => void; reject: (e: Error) => void } | null = null;
    let idle: ReturnType<typeof setTimeout> | undefined;
    /* a thread given up on, until it ends: held in the disk's call it can't, and no other is started
     * to be held beside it */
    let stuck: Worker | null = null;
    /* what the last look had to say: each line is logged when it is new, not at every look */
    let said = new Set<string>();
    const host = hostFolders();

    const start = (): Worker => {
        const started = new Worker(opts.entryFile, { workerData: { kind: LOOK_KIND } });
        const ended = (e: Error) => {
            if (stuck === started) stuck = null;
            if (worker !== started) return;
            worker = null;
            waiting?.reject(e);
            waiting = null;
        };
        started.on('message', (reply: LookReply) => {
            waiting?.resolve(reply);
            waiting = null;
        });
        started.on('error', ended);
        started.on('exit', code => ended(new Error(`the look at the disk stopped (exit ${code})`)));
        /* it never keeps the daemon running */
        started.unref();
        return started;
    };
    const letGo = () => {
        const old = worker;
        worker = null;
        /* its exit is all it says, and nobody waits for a look on it */
        void old?.terminate();
    };
    const giveUp = () => {
        stuck = worker;
        waiting?.reject(new Error('a folder of a game did not answer: the look was given up'));
        letGo();
    };

    return {
        live: () => ({ host, running: opts.running }),
        held: () => waiting !== null || stuck !== null,
        look: async ask => {
            guard(waiting === null, 'a look at the disk is already running');
            guard(stuck === null, 'a folder of a game still does not answer');
            clearTimeout(idle);
            const at = (worker ??= start());
            const order: LookOrder = {
                ask,
                home: opts.home,
                running: opts.running.seed(),
                known: thisPcKnownFolders.current(),
            };
            const limit = setTimeout(giveUp, LOOK_LIMIT_MS);
            limit.unref();
            const reply = await new Promise<LookReply>((resolve, reject) => {
                waiting = { resolve, reject };
                at.postMessage(order);
            }).finally(() => {
                waiting = null;
                clearTimeout(limit);
                idle = setTimeout(letGo, LOOK_THREAD_IDLE_MS);
                idle.unref();
            });
            for (const line of reply.lines) if (!said.has(line)) opts.log(line);
            said = new Set(reply.lines);
            if (reply.kind === 'failed')
                return Promise.reject(new Error(`can't look at the disk: ${reply.why}`));
            return reply.found;
        },
    };
}
