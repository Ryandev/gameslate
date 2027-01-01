import vm from 'node:vm';
import { setWasmWatchdog, WasmTimeout, type WasmWatchdog } from './wasm-core.js';
import { guard } from '../guard.js';

/* everything the core exports but the watchdog's own setter and error: no one outside installs
 * or raises them */
export {
    WASM_HOST_MODULES,
    WASM_MAX_MODULE_BYTES,
    WASM_PAGE_BYTES,
    WasmInstances,
    wasmImportNames,
    wasmModuleProblem,
    type WasmFile,
    type WasmHostFunctions,
    type WasmSetup,
} from './wasm-core.js';

/*
 * Node's watchdog for plugin WebAssembly (the core is wasm-core.ts) and for a plugin's load
 * (quickjs-guest-core.ts): every call runs in a `vm`
 * script with a timeout, whose watchdog stops V8 mid-loop. Importing this file installs it, so
 * every Node entry point (the daemon, the CLI, the tests) has it and nothing else needs wiring.
 */
const TIMED_CALL = new vm.Script('__gsRun()');
const TIMEOUT_CODE = 'ERR_SCRIPT_EXECUTION_TIMEOUT';
/* The timed script's global object: createContext makes this object the context. One context for
 * the whole process, not one per `WasmInstances` as before: no watched call runs inside another
 * (`runWatched`), since two timeouts can be used up by the one stop. */
const global: { __gsRun?: () => void } = {};
const context = vm.createContext(global);

const nodeWatchdog: WasmWatchdog = {
    workedMs() {
        const { user, system } = process.threadCpuUsage();
        return (user + system) / 1000;
    },
    run<T>(ms: number, fn: () => T, what: string): T {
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
        guard(result, `${what} returned nothing`);
        return result.value;
    },
};

setWasmWatchdog(nodeWatchdog);
