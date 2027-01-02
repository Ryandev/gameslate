import { Worker } from 'node:worker_threads';
import type { z } from 'zod';
import { reasonOf } from './loader.js';
import { ThreadFailure } from './thread-failure.js';

/*
 * One order to a thread of the daemon's own entry file and its one answer, for the checks and opens of a
 * plugin that run off the daemon's thread (PLUGINLOAD-43, 45). The answer is read with its schema; a thread
 * that throws, ends, answers unreadably or is silent past its limit is a `ThreadFailure`, and the thread is
 * stopped in every case. A failure of the thread is not a verdict about the plugin's bytes (PLUGINLOAD-46).
 */

/** The most of what a thread says of a failure that is kept: it can hold the plugin's words. */
export const THREAD_WORDS_CHARS = 500;

export interface ThreadCall<Reply> {
    /** the daemon's own entry file */
    entryFile: string;
    /** plain data: all of what the thread is given */
    order: object;
    reply: z.ZodType<Reply, z.ZodTypeDef, unknown>;
    /** the thread is stopped from outside after this long */
    limitMs: number;
    /** names the asker in the words of a failure: "the check of demo" */
    what: string;
    /** told when the thread is over, whatever it came to */
    over?: () => void;
}

export async function callThread<Reply>(call: ThreadCall<Reply>): Promise<Reply> {
    const { what } = call;
    const worker = new Worker(call.entryFile, { workerData: call.order });
    /* it never keeps the daemon running */
    worker.unref();
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
        return await new Promise<Reply>((resolve, reject) => {
            limit = setTimeout(
                () => reject(new ThreadFailure(`${what} did not end in time`)),
                call.limitMs,
            );
            limit.unref();
            worker.once('message', message => {
                const parsed = call.reply.safeParse(message);
                if (parsed.success) resolve(parsed.data);
                else reject(new ThreadFailure(`${what} gave an answer nobody can read`));
            });
            worker.once('error', fault =>
                reject(new ThreadFailure(`${what} failed: ${reasonOf(fault)}`)),
            );
            worker.once('exit', code =>
                reject(new ThreadFailure(`${what} stopped (exit ${code})`)),
            );
        });
    } finally {
        clearTimeout(limit);
        /* its exit is all it says now, and nobody waits for it */
        void worker.terminate();
        call.over?.();
    }
}
