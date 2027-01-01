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

/** What ends a wait: the run's cancel, or the game it was gentle for quitting (MAP-480). */
export interface WaitEnds {
    isCancelled: () => boolean;
    isHurried?: () => boolean;
}

/** Waits `ms` for the PC to be less busy; the game quitting meanwhile ends this wait, and no later one. */
export function waitOut(
    ms: number,
    { isCancelled, isHurried = () => false }: WaitEnds,
): Promise<void> {
    const hadQuit = isHurried();
    return rest(ms, () => isCancelled() || (!hadQuit && isHurried()));
}

/** What `open` gives, tried again after each of `waitsMs` while the PC is too busy for it; null when the run
 * was cancelled meanwhile. */
export async function patiently<T>(
    open: () => Promise<T>,
    ends: WaitEnds,
    waitsMs: readonly number[],
): Promise<T | null> {
    for (let tries = 0; ; tries++) {
        try {
            return await open();
        } catch (e) {
            if (!(e instanceof HeldUpError)) throw e;
            if (ends.isCancelled()) return null;
            const waitMs = waitsMs[tries];
            if (waitMs === undefined) throw e;
            /* Recovered: tried again after the wait */
            debug('the PC was too busy to start a build: %s', e.message);
            await waitOut(waitMs, ends);
            if (ends.isCancelled()) return null;
        }
    }
}

/** A part the PC was too busy for, back in the queue: in front the first time, for it may be the place the
 * player is in, and from then on at the end, so it holds up no other (ASSETS-75). */
export function putBack<T extends { readonly id: string }>(
    queue: T[],
    part: T,
    putOffIds: Set<string>,
): void {
    if (putOffIds.has(part.id)) queue.push(part);
    else queue.unshift(part);
    putOffIds.add(part.id);
}
