import { parentPort, Worker, workerData } from 'node:worker_threads';
import { guard, PluginManifestSchema, type PluginManifest } from '@mabelguide/sdk';
import { INSTALL_CHECK_LIMIT_MS } from '@mabelguide/sdk/host';
import { z } from 'zod';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { inspectInOwnEngine } from './install-check.js';
import { reasonOf } from './loader.js';

/*
 * The installer's check of a plugin, on a thread of its own (PLUGINLOAD-43): opening a plugin's code
 * is one synchronous stretch of up to two seconds, and on the daemon's own thread the pages and the
 * live game wait for it. The thread is the daemon's entry file started again, as the plugin list's
 * look at the disk is (listing-thread.ts). It runs the very check the daemon's thread ran
 * (`inspectInOwnEngine`: the same sandboxes, limits and clock), so it reaches nothing more: the order
 * carries a folder, a manifest and a version in, and the reply carries text out.
 */

const CHECK_KIND = 'mabel-install-check';

/** A check that hasn't answered this long after its own limit is stopped from outside: the limit
 * holds inside the thread (PLUGINLOAD-26), so this is for a thread that is stuck past it. */
export const INSTALL_THREAD_LIMIT_MS = INSTALL_CHECK_LIMIT_MS + 30_000;

/** What a check needs: all plain data, so it crosses as it is. */
const CheckOrderSchema = z.object({
    kind: z.literal(CHECK_KIND),
    dir: z.string(),
    manifest: PluginManifestSchema,
    coreVersion: z.string(),
    /** the folder the game folders are found from, as the daemon's own check finds them */
    home: z.string(),
});
type CheckOrder = z.infer<typeof CheckOrderSchema>;

const CheckReplySchema = z.object({
    lines: z.array(z.string()),
    answer: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('done'), problem: z.string().nullable() }),
        z.object({ kind: z.literal('failed'), why: z.string() }),
    ]),
});
type CheckReply = z.infer<typeof CheckReplySchema>;

export const isInstallCheckWorker = (data: unknown): boolean =>
    typeof data === 'object' && data !== null && Reflect.get(data, 'kind') === CHECK_KIND;

/** The thread's side: one check, its answer posted, and the thread ends with it. */
export async function runInstallCheckWorker(): Promise<void> {
    const port = parentPort;
    guard(port, 'not in a worker');
    const order = CheckOrderSchema.parse(workerData);
    const lines: string[] = [];
    const log = (line: string) => {
        lines.push(line);
    };
    let reply: CheckReply;
    try {
        const problem = await inspectInOwnEngine(order.dir, order.manifest, {
            coreVersion: order.coreVersion,
            log,
            gameFolders: gameFolderRoots(order.home, log),
            engineDropped: () => undefined,
        });
        reply = { lines, answer: { kind: 'done', problem } };
    } catch (fault) {
        /* Reported: the daemon's side fails the install's check with these words */
        reply = { lines, answer: { kind: 'failed', why: reasonOf(fault) } };
    }
    port.postMessage(reply);
}

export interface InstallCheckThreadOptions {
    /** the daemon's own entry file */
    entryFile: string;
    home: string;
    coreVersion: string;
    log: (line: string) => void;
    /** told when the check is over, as `inspectInOwnEngine`'s is (PLUGINLOAD-16) */
    engineDropped: () => void;
    /** a test gives a short one */
    limitMs?: number;
}

/**
 * The installer's check on a thread: why the plugin can't run, or null. A thread that throws, ends
 * or doesn't answer in time is a check that failed, told in words (PLUGINLOAD-44), and the thread
 * is stopped in every case.
 */
export async function inspectOnThread(
    dir: string,
    manifest: PluginManifest,
    opts: InstallCheckThreadOptions,
): Promise<string | null> {
    const order: CheckOrder = {
        kind: CHECK_KIND,
        dir,
        manifest,
        coreVersion: opts.coreVersion,
        home: opts.home,
    };
    const worker = new Worker(opts.entryFile, { workerData: order });
    /* it never keeps the daemon running */
    worker.unref();
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
        const reply = await new Promise<{ lines: string[]; problem: string | null }>(
            (resolve, reject) => {
                const limitMs = opts.limitMs ?? INSTALL_THREAD_LIMIT_MS;
                limit = setTimeout(
                    () => reject(new Error(`the check of ${manifest.id} did not end in time`)),
                    limitMs,
                );
                limit.unref();
                worker.once('message', message => {
                    const parsed = CheckReplySchema.safeParse(message);
                    if (!parsed.success) {
                        reject(
                            new Error(`the check of ${manifest.id} gave an answer nobody can read`),
                        );
                        return;
                    }
                    const { lines, answer } = parsed.data;
                    if (answer.kind === 'failed') reject(new Error(answer.why));
                    else resolve({ lines, problem: answer.problem });
                });
                worker.once('error', fault =>
                    reject(new Error(`the check of ${manifest.id} failed: ${reasonOf(fault)}`)),
                );
                worker.once('exit', code =>
                    reject(new Error(`the check of ${manifest.id} stopped (exit ${code})`)),
                );
            },
        );
        for (const line of reply.lines) opts.log(line);
        return reply.problem;
    } finally {
        clearTimeout(limit);
        /* its exit is all it says now, and nobody waits for it */
        void worker.terminate();
        opts.engineDropped();
    }
}
