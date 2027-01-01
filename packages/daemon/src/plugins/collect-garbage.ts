import v8 from 'node:v8';
import vm from 'node:vm';

/* Asks V8 for a full collection in the daemon as it ships, which has no `--expose-gc` on its command
 * line: the flag is set on the running engine, and the `gc` it then offers is called from a context
 * of its own. An idle Node never gives a closed engine's memory back by itself, and a full collection
 * does (PLUGINLOAD-13). Called only when no game is attached: a full collection stops the daemon's
 * thread for a moment.
 *
 * It runs in the next turn of the event loop, not in the job that closed the engine: V8 keeps a
 * `WeakRef`'s target alive to the end of the job that touched it, so a collection in that job leaves
 * the engines just closed (measured 2026-12-31: two of six stayed, and a second collection freed one). */
export function collectGarbage(): void {
    v8.setFlagsFromString('--expose-gc');
    const collect = () => {
        vm.runInNewContext('gc()');
    };
    /* a timer must never keep the daemon from stopping */
    setTimeout(collect, 0).unref();
}
