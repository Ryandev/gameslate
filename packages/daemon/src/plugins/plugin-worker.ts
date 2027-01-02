import { Worker } from 'node:worker_threads';
import { z } from 'zod';
import { reasonOf } from './loader.js';
import { ThreadFailure } from './thread-failure.js';

/*
 * The one thread of the daemon's own entry file that runs a plugin's code off the daemon's thread: the installer's
 * checks and the reload's opens (PLUGINLOAD-43, 45) go to it one after another, so the start of the entry's bundle
 * (about 165 ms, paid for each thread) is paid once for all of them, not for each (PLUGINLOAD-48). It is asked with
 * plain data and answers with plain data, read with a schema. One that throws, ends, answers unreadably or is
 * silent past its limit is a `ThreadFailure` for the request it was on, and it ends: the next request starts a new
 * one (PLUGINLOAD-49). It ends on its own once nothing has asked it for a minute (PLUGINLOAD-50).
 */

/** The most of what a thread says of a failure that is kept: it can hold the plugin's words. */
export const THREAD_WORDS_CHARS = 500;

/** How long the thread is kept with nothing to do. */
export const WORKER_IDLE_MS = 60_000;

/** What the thread is started with: the kind of job the entry's dispatch finds (run-cli.ts). */
export const PLUGIN_WORKER_KIND = 'mabel-plugin-worker';

/** The variables of the daemon's environment the thread is given (PLUGINLOAD-52): the ones `debug` and its colour
 * check read when the bundle starts. The plugin code runs in a sandbox with no environment, and nothing on the
 * thread's path reads another (`process.env` is read by the daemon's attach, tray and folder code only). */
export const PLUGIN_WORKER_ENV: readonly string[] = [
    'DEBUG',
    'DEBUG_COLORS',
    'NODE_ENV',
    'TERM',
    'COLORTERM',
    'NO_COLOR',
    'FORCE_COLOR',
];

const workerEnv = (): Record<string, string> =>
    Object.fromEntries(
        PLUGIN_WORKER_ENV.flatMap(key => {
            const value = process.env[key];
            return value === undefined ? [] : [[key, value]];
        }),
    );

/** A request as it crosses to the thread, and the answer as it comes back: the number says which. */
export interface WorkerEnvelope {
    request: number;
    order: object;
}
const AnswerSchema = z.object({ request: z.number(), reply: z.unknown() });

export interface WorkerRequest<Reply> {
    /** plain data: all of what the thread is given */
    order: object;
    reply: z.ZodType<Reply, z.ZodTypeDef, unknown>;
    /** the thread is stopped from outside when this long after the request reached it it has not answered */
    limitMs: number;
    /** names the asker in the words of a failure: "the check of demo" */
    what: string;
    /** told when the request is over, whatever it came to */
    over?: () => void;
}

export interface PluginWorkerOptions {
    /** the daemon's own entry file */
    entryFile: string;
    /** a test gives a short one */
    idleMs?: number;
}

export class PluginWorker {
    /** the threads started so far (a test counts them) */
    started = 0;
    private thread: Worker | undefined;
    private nextRequest = 0;
    private waiting = 0;
    private idle: ReturnType<typeof setTimeout> | undefined;
    /* the requests in turn: each waits for the one before, and a failure of one never stops the rest */
    private tail: Promise<void> = Promise.resolve();

    constructor(private readonly options: PluginWorkerOptions) {}

    /** whether a thread is there now (it is not before the first request, and not after the idle minute) */
    get running(): boolean {
        return this.thread !== undefined;
    }

    /** The thread's answer to `call.order`, after the requests before it. */
    request<Reply>(call: WorkerRequest<Reply>): Promise<Reply> {
        clearTimeout(this.idle);
        this.waiting += 1;
        const answered = this.tail.then(() => this.ask(call));
        this.tail = answered.then(
            () => undefined,
            () => undefined,
        );
        return answered.finally(() => {
            this.waiting -= 1;
            if (this.waiting === 0) this.armIdle();
        });
    }

    /** Ends the thread now, and a request still on it is a failure. A later request starts a new one. */
    close(): void {
        clearTimeout(this.idle);
        const { thread } = this;
        this.thread = undefined;
        /* its exit is all it says now, and nobody waits for it */
        if (thread) void thread.terminate();
    }

    private armIdle(): void {
        if (!this.thread) return;
        this.idle = setTimeout(() => this.close(), this.options.idleMs ?? WORKER_IDLE_MS);
        this.idle.unref();
    }

    private start(): Worker {
        const thread = new Worker(this.options.entryFile, {
            workerData: { kind: PLUGIN_WORKER_KIND },
            env: workerEnv(),
        });
        /* it never keeps the daemon running */
        thread.unref();
        /* Recovered: a fault while a request is on it fails that request; one with none on it is no one's, and the next
         * request starts a thread again */
        thread.on('error', () => undefined);
        thread.once('exit', () => {
            if (this.thread === thread) this.thread = undefined;
        });
        this.thread = thread;
        this.started += 1;
        return thread;
    }

    private async ask<Reply>(call: WorkerRequest<Reply>): Promise<Reply> {
        const { what } = call;
        const thread = this.thread ?? this.start();
        const request = this.nextRequest++;
        let limit: ReturnType<typeof setTimeout> | undefined;
        let ended: (() => void) | undefined;
        try {
            return await new Promise<Reply>((resolve, reject) => {
                limit = setTimeout(
                    () => reject(new ThreadFailure(`${what} did not end in time`)),
                    call.limitMs,
                );
                limit.unref();
                const onMessage = (message: unknown) => {
                    const answer = AnswerSchema.safeParse(message);
                    const parsed =
                        answer.success && answer.data.request === request
                            ? call.reply.safeParse(answer.data.reply)
                            : undefined;
                    if (parsed?.success) resolve(parsed.data);
                    else reject(new ThreadFailure(`${what} gave an answer nobody can read`));
                };
                const onError = (fault: Error) =>
                    reject(new ThreadFailure(`${what} failed: ${reasonOf(fault)}`));
                const onExit = (code: number) =>
                    reject(new ThreadFailure(`${what} stopped (exit ${code})`));
                thread.on('message', onMessage);
                thread.on('error', onError);
                thread.on('exit', onExit);
                ended = () => {
                    thread.off('message', onMessage);
                    thread.off('error', onError);
                    thread.off('exit', onExit);
                };
                const envelope: WorkerEnvelope = { request, order: call.order };
                thread.postMessage(envelope);
            });
        } catch (fault) {
            /* Reported: the asker is told in words; a thread that failed is no use to the next request, which starts its own */
            if (this.thread === thread) this.close();
            throw fault;
        } finally {
            clearTimeout(limit);
            ended?.();
            call.over?.();
        }
    }
}
