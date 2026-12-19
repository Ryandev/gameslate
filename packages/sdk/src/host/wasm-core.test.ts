import { describe, expect, it } from 'vitest';
import { WasmInstances } from './wasm-core.js';

/* This file imports only the node-free core, never wasm-host.ts, so no watchdog is installed: the
 * state of a page that imports `@gameslate/sdk/assets-core`. */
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
