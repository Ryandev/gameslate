import { PluginManifestSchema, type PluginManifest } from '@mabelguide/sdk';
import { INSTALL_CHECK_LIMIT_MS } from '@mabelguide/sdk/host';
import { z } from 'zod';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { inspectInOwnEngine } from './install-check.js';
import { reasonOf } from './loader.js';
import { THREAD_WORDS_CHARS, type PluginWorker } from './plugin-worker.js';

/*
 * The installer's check of a plugin, on a thread of its own (PLUGINLOAD-43): opening a plugin's code
 * is one synchronous stretch of up to two seconds, and on the daemon's own thread the pages and the
 * live game wait for it. The thread is the daemon's entry file started again, as the plugin list's
 * look at the disk is (listing-thread.ts), and the one thread all the checks and opens share
 * (plugin-worker.ts, PLUGINLOAD-48). It runs the very check the daemon's thread ran
 * (`inspectInOwnEngine`: the same sandboxes, limits and clock), so it reaches nothing more: the order
 * carries a folder, a manifest and a version in, and the reply carries text out.
 */

export const CHECK_KIND = 'mabel-install-check';

/** A check that hasn't answered this long after its own limit is stopped from outside: the limit
 * holds inside the thread (PLUGINLOAD-26), so this is for a thread that is stuck past it. */
export const INSTALL_THREAD_LIMIT_MS = INSTALL_CHECK_LIMIT_MS + 30_000;

/** What a check needs: all plain data, so it crosses as it is. */
export const CheckOrderSchema = z.object({
    kind: z.literal(CHECK_KIND),
    dir: z.string(),
    manifest: PluginManifestSchema,
    coreVersion: z.string(),
    /** the folder the game folders are found from, as the daemon's own check finds them */
    home: z.string(),
});
export type CheckOrder = z.infer<typeof CheckOrderSchema>;

const CheckReplySchema = z.object({
    lines: z.array(z.string()),
    answer: z.discriminatedUnion('kind', [
        z.object({
            kind: z.literal('done'),
            problem: z
                .string()
                .transform(words => words.slice(0, THREAD_WORDS_CHARS))
                .nullable(),
        }),
        z.object({
            kind: z.literal('failed'),
            why: z.string().transform(words => words.slice(0, THREAD_WORDS_CHARS)),
        }),
    ]),
});
export type CheckReply = z.infer<typeof CheckReplySchema>;

/** The thread's side: one check, and what it came to as the reply. */
export async function checkReplyOf(order: CheckOrder): Promise<CheckReply> {
    const lines: string[] = [];
    const log = (line: string) => {
        lines.push(line);
    };
    try {
        const problem = await inspectInOwnEngine(order.dir, order.manifest, {
            coreVersion: order.coreVersion,
            log,
            gameFolders: gameFolderRoots(order.home, log),
            engineDropped: () => undefined,
        });
        return { lines, answer: { kind: 'done', problem } };
    } catch (fault) {
        /* Reported: the daemon's side fails the install's check with these words */
        return { lines, answer: { kind: 'failed', why: reasonOf(fault) } };
    }
}

export interface InstallCheckThreadOptions {
    /** the thread the daemon's checks and opens share */
    worker: PluginWorker;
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
 * or doesn't answer in time is a check that failed, told in words (PLUGINLOAD-44) as a `ThreadFailure`,
 * which says nothing of the plugin's bytes (PLUGINLOAD-46); that thread is ended, and the next request starts another. What the
 * plugin's own code threw, which the thread reports, is an ordinary error, as it is in the daemon's thread.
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
    const reply = await opts.worker.request({
        order,
        reply: CheckReplySchema,
        limitMs: opts.limitMs ?? INSTALL_THREAD_LIMIT_MS,
        what: `the check of ${manifest.id}`,
        over: opts.engineDropped,
    });
    for (const line of reply.lines) opts.log(line);
    const { answer } = reply;
    switch (answer.kind) {
        case 'failed':
            throw new Error(answer.why);
        case 'done':
            return answer.problem;
    }
}
