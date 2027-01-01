import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { isWasmTimeout, runWatched, workedMs } from './wasm-core.js';

/*
 * A plugin's load (PLUGINLOAD-26, PLUGINLOAD-34) or live call (PLUGINLOAD-32), ended from outside its
 * engine once it is past its time on the wall's clock. An engine ended this way was stopped halfway:
 * nothing may run in it or free it again, so whoever made it drops it, and its memory goes with the last
 * reference.
 *
 * The `finally` blocks of the core's own code inside the call are skipped too, so nothing that outlives the
 * engine may be changed in there and put right in one: that is done round `watched`, never within `run`.
 */

/* the engines stopped halfway, and whether their code had really run on past its time */
const STOPPED_ENGINES = new WeakMap<QuickJSWASMModule, { hung: boolean }>();

/* How long past its budget the host's watchdog waits: the engine's own interrupt comes first
 * wherever it can, since it leaves the engine usable and says where the code was. */
const WATCHDOG_GRACE_MS = 500;

/** Whether `quickJs` was stopped halfway through a plugin's code, so no plugin can use it again. */
export const engineStopped = (quickJs: QuickJSWASMModule): boolean => STOPPED_ENGINES.has(quickJs);

/** Whether the stopped `quickJs` had worked through all the time its code was allowed. One that hadn't was held
 * up by a busy PC, as far as anyone can tell, and its code may be good (PLUGINLOAD-32). */
export const engineHung = (quickJs: QuickJSWASMModule): boolean =>
    STOPPED_ENGINES.get(quickJs)?.hung ?? false;

/** What a load or a call has: `wallMs` on the wall's clock, and `workMs` of the thread's own work. */
export interface CallTime {
    wallMs: number;
    workMs: number;
}

/** `run`, a load or a call in `quickJs` that has `wallMs`, and may work for `workMs` of them. Stopped from
 * outside, it throws what `stopped` makes. */
export function watched<T>(
    quickJs: QuickJSWASMModule,
    { wallMs, workMs }: CallTime,
    run: () => T,
    stopped: () => Error,
): T {
    const before = workedMs();
    try {
        return runWatched(wallMs + WATCHDOG_GRACE_MS, run, 'a call');
    } catch (e) {
        if (!isWasmTimeout(e)) throw e;
        /* marked before anything else is asked: nothing that fails here may leave it looking usable */
        const stop = { hung: false };
        STOPPED_ENGINES.set(quickJs, stop);
        stop.hung = workedMs() - before >= workMs;
        throw stopped();
    }
}
