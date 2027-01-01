import { describe, expect, it } from 'vitest';
import { setWasmWatchdog, WasmInstances, type WasmWatchdog } from './wasm-core.js';

/* (module (func (export "add") (param i32 i32) (result i32) (i32.add (local.get 0) (local.get 1)))) */
const ADD_WASM = Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100,
    100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11,
]);

/* This file imports only the node-free core, never wasm-host.ts, so no watchdog is installed: the
 * state of a page that imports `@mabelguide/sdk/assets-core`. */
describe('plugin WebAssembly in a host with no watchdog', () => {
    it('DEMO-20: is refused with a reason, never run without a way to stop it', () => {
        const instances = new WasmInstances(
            { modules: [], functions: () => ({}), maxMemoryBytes: 65536, maxReadBytes: 1024 },
            () => undefined,
        );
        expect(() => instances.call('m.wasm', 'f', [], 1000)).toThrow(
            /no way to stop a WebAssembly module that never returns/,
        );
    });
});

/* the order matters: the test above runs while no watchdog is installed */
describe('the watchdog a host installs', () => {
    /* a timeout as another copy of the sdk would raise it: no shared class, only the code */
    const otherCopy: WasmWatchdog = {
        run() {
            throw Object.assign(new Error('stopped'), { code: 'MABEL_WASM_TIMEOUT' });
        },
        workedMs: () => 0,
    };

    it('DEMO-20: a timeout raised by another copy of the sdk still switches the module off', () => {
        setWasmWatchdog(otherCopy);
        const stopped: string[] = [];
        const instances = new WasmInstances(
            {
                modules: [{ file: 'add.wasm', bytes: ADD_WASM }],
                functions: () => ({}),
                maxMemoryBytes: 65536,
                maxReadBytes: 1024,
            },
            why => stopped.push(why),
        );
        expect(() => instances.call('add.wasm', 'add', [1, 2], 1000)).toThrow(
            /ran past its 1000 ms budget and was stopped/,
        );
        expect(stopped).toHaveLength(1);
        expect(() => instances.call('add.wasm', 'add', [1, 2], 1000)).toThrow(/switched off/);
    });

    it('DEMO-20: a second, different watchdog is refused, the same one is not', () => {
        setWasmWatchdog(otherCopy);
        expect(() => setWasmWatchdog({ run: (_ms, fn) => fn(), workedMs: () => 0 })).toThrow(
            /already installed/,
        );
    });
});
