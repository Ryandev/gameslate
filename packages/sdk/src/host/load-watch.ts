import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { isWasmTimeout, runWatched } from './wasm-core.js';

/*
 * A plugin's load, ended from outside its engine once it is past its time (PLUGINLOAD-26). An engine
 * ended this way was stopped halfway: nothing may run in it or free it again, so whoever made it
 * drops it, and its memory goes with the last reference.
 */

const STOPPED_ENGINES = new WeakSet<QuickJSWASMModule>();

/* How long past a load's budget the host's watchdog waits: the engine's own interrupt comes first
 * wherever it can, since it leaves the engine usable and says where the code was. */
const WATCHDOG_GRACE_MS = 500;

/** Whether `quickJs` was stopped halfway through a plugin's code, so no plugin can use it again. */
export const engineStopped = (quickJs: QuickJSWASMModule): boolean => STOPPED_ENGINES.has(quickJs);

/** `run`, a part of a load in `quickJs` that has `loadMs`. Stopped from outside, it throws what
 * `stopped` makes. */
export function watchLoad<T>(
    quickJs: QuickJSWASMModule,
    loadMs: number,
    run: () => T,
    stopped: () => Error,
): T {
    try {
        return runWatched(loadMs + WATCHDOG_GRACE_MS, run, 'loading');
    } catch (e) {
        if (!isWasmTimeout(e)) throw e;
        STOPPED_ENGINES.add(quickJs);
        throw stopped();
    }
}
