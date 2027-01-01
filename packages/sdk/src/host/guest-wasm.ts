import type { QuickJSContext, QuickJSHandle } from 'quickjs-emscripten-core';
import { guard } from '../guard.js';
import type { SandboxWasmHostApi } from '../sandbox-protocol.js';
import type { HostFunction } from './quickjs-guest-core.js';
import type { WasmInstances } from './wasm-core.js';

/**
 * A guest's way into its WebAssembly: numbers and byte ranges, each call within what is left of the
 * guest call's budget. A module that overruns it switches the guest off, even if the guest catches the error.
 * `leftMs` says what is left, or throws where no module may run: each asks it first, since even reaching
 * a module's memory starts the module.
 */
export function guestWasm(
    vm: QuickJSContext,
    wasm: WasmInstances,
    leftMs: () => number,
): Record<string, HostFunction> {
    const text = (h: QuickJSHandle) => {
        guard(vm.typeof(h) === 'string', 'a WebAssembly file is named by a string');
        return vm.getString(h);
    };
    /* quickjs-emscripten reports anything but an ArrayBuffer as out of memory */
    const arrayBuffer = (h: QuickJSHandle) => {
        try {
            return vm.getArrayBuffer(h);
        } catch {
            throw new Error('WebAssembly write takes an ArrayBuffer');
        }
    };
    const num = (h: QuickJSHandle) => {
        guard(vm.typeof(h) === 'number', 'WebAssembly takes only numbers');
        return vm.getNumber(h);
    };
    return {
        call: (file, fn, ...args) => {
            const result = wasm.call(text(file), text(fn), args.map(num), leftMs());
            return result === undefined ? undefined : vm.newNumber(result);
        },
        read: (file, ptr, length) =>
            vm.newArrayBuffer(wasm.read(text(file), num(ptr), num(length), leftMs()).buffer),
        write: (file, ptr, data) => {
            const bytes = arrayBuffer(data);
            try {
                wasm.write(text(file), num(ptr), bytes.value, leftMs());
            } finally {
                bytes.dispose();
            }
        },
        memoryBytes: file => vm.newNumber(wasm.memoryBytes(text(file), leftMs())),
    } satisfies { [K in keyof SandboxWasmHostApi]: HostFunction };
}
