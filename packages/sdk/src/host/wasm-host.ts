import vm from 'node:vm';
import { setWasmWatchdog, WasmTimeout, type WasmWatchdog } from './wasm-core.js';

export * from './wasm-core.js';

/*
 * Node's watchdog for plugin WebAssembly (the core is wasm-core.ts): every call runs in a `vm`
 * script with a timeout, whose watchdog stops V8 mid-loop. Importing this file installs it, so
 * every Node entry point (the daemon, the CLI, the tests) has it and nothing else needs wiring.
 */
const TIMED_CALL = new vm.Script('__gsRun()');
const TIMEOUT_CODE = 'ERR_SCRIPT_EXECUTION_TIMEOUT';
/* the timed script's global object: createContext makes this object the context */
const global: { __gsRun?: () => void } = {};
const context = vm.createContext(global);

const nodeWatchdog: WasmWatchdog = {
    run<T>(ms: number, fn: () => T): T {
        const results: Array<{ value: T }> = [];
        global.__gsRun = () => {
            results.push({ value: fn() });
        };
        try {
            TIMED_CALL.runInContext(context, { timeout: ms });
        } catch (e) {
            /* Node marks its watchdog's error by this code (checked by shape: the error can come
             * from another realm) */
            if (typeof e === 'object' && e !== null && 'code' in e && e.code === TIMEOUT_CODE) {
                throw new WasmTimeout();
            }
            throw e;
        } finally {
            global.__gsRun = undefined;
        }
        const [result] = results;
        if (!result) throw new Error('the call returned nothing');
        return result.value;
    },
};

setWasmWatchdog(nodeWatchdog);
