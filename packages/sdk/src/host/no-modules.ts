import type { HostFunction } from './quickjs-guest-core.js';

/* Live code runs on the daemon's own thread, where a module can't always be stopped at its time: no watch
 * ends one in the middle of a long run of its memory instructions (PLUGINLOAD-36). */
const noModule: HostFunction = () => {
    throw new Error(
        'live code runs no WebAssembly module: call it in the asset code, or do this work in the live code itself',
    );
};
/** What live code finds where asset code finds its modules. */
export const NO_MODULES: Record<string, HostFunction> = {
    call: noModule,
    read: noModule,
    write: noModule,
    memoryBytes: noModule,
};
