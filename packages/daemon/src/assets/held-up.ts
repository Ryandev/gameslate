import createDebug from 'debug';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { engineStopped, errorText, loadQuickJs, PluginFault } from '@mabelguide/sdk/host';
import { rest } from './job-rest.js';

const debug = createDebug('mabel:assets');

/** A plugin's code ran out of time while other programs had the PC: it may be good, and is worth another
 * try (ASSETS-75). */
export class HeldUpError extends Error {}

/* this thread's own work: what other programs take of the PC isn't in it */
function workedMs(): number {
    const { user, system } = process.threadCpuUsage();
    return (user + system) / 1000;
}

/** Runs the plugin's code, and says so with a `HeldUpError` when it ran out of time before this thread
 * had worked `workMs` on it. Code that used its time up fails as it did. */
export function orHeldUp<T>(workMs: number, run: () => T): T {
    const before = workedMs();
    try {
        return run();
    } catch (e) {
        const ranOut = e instanceof PluginFault && e.kind === 'over-time';
        if (ranOut && workedMs() - before < workMs)
            throw new HeldUpError(errorText(e), { cause: e });
        throw e;
    }
}

/** The thread's engine, and a new one once a load stopped from outside has left the old one unusable. */
export function engineKeeper(first: QuickJSWASMModule): () => Promise<QuickJSWASMModule> {
    let engine = first;
    return async () => {
        if (engineStopped(engine)) engine = await loadQuickJs();
        return engine;
    };
}

/** How long a build waits before each new try while the PC is too busy: five in a row, then it gives up
 * (ASSETS-76). A try that works starts the row again. */
export const TRY_AGAIN_MS: readonly number[] = [5_000, 15_000, 30_000, 60_000, 120_000];

/** What `open` gives, tried again after each of `waitsMs` while the PC is too busy for it; null when the run
 * was cancelled meanwhile. */
export async function patiently<T>(
    open: () => Promise<T>,
    isCancelled: () => boolean,
    waitsMs: readonly number[],
): Promise<T | null> {
    for (const waitMs of waitsMs) {
        try {
            return await open();
        } catch (e) {
            if (!(e instanceof HeldUpError)) throw e;
            /* Recovered: tried again after the wait, and the last try below throws */
            debug('the PC was too busy to start a build: %s', e.message);
        }
        await rest(waitMs, isCancelled);
        if (isCancelled()) return null;
    }
    return open();
}
