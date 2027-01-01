import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { isWasmTimeout, runWatched } from './wasm-core.js';

/*
 * A plugin's load (PLUGINLOAD-26, PLUGINLOAD-34) or live call (PLUGINLOAD-32), ended from outside its
 * engine once it is past its time on the wall's clock. An engine ended this way was stopped halfway:
 * nothing may run in it or free it again, so whoever made it drops it, and its memory goes with the last
 * reference.
 */

const STOPPED_ENGINES = new WeakSet<QuickJSWASMModule>();

/* How long past its budget the host's watchdog waits: the engine's own interrupt comes first
 * wherever it can, since it leaves the engine usable and says where the code was. */
const WATCHDOG_GRACE_MS = 500;

/** Whether `quickJs` was stopped halfway through a plugin's code, so no plugin can use it again. */
export const engineStopped = (quickJs: QuickJSWASMModule): boolean => STOPPED_ENGINES.has(quickJs);

/** `run`, a load or a call in `quickJs` that has `wallMs`. Stopped from outside, it throws what `stopped`
 * makes. */
export function watched<T>(
    quickJs: QuickJSWASMModule,
    wallMs: number,
    run: () => T,
    stopped: () => Error,
): T {
    try {
        return runWatched(wallMs + WATCHDOG_GRACE_MS, run, 'a call');
    } catch (e) {
        if (!isWasmTimeout(e)) throw e;
        STOPPED_ENGINES.add(quickJs);
        throw stopped();
    }
}
