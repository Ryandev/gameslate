import type { SandboxWasmHostApi } from '../index.js';
import { guard } from '../guard.js';

/*
 * A plugin's own WebAssembly module, from its sandboxed code (docs/plugin-architecture.md,
 * "Closing the sandbox" item 3). The core runs the module in the host's engine, far faster than
 * the interpreter, and passes only numbers and byte ranges across: copy input in with `write`,
 * `call` an export, copy the result out with `read`. Asset code's modules can also read the
 * player's files straight into their memory (`gameslate.input_read`), so big inputs never pass
 * through the interpreter. Each call into the core costs about 0.2 ms: call once per buffer,
 * never per pixel.
 */

declare global {
    var __gsWasm: SandboxWasmHostApi | undefined;
}

export interface WasmModule {
    /** calls an export with numbers (i32, f32, f64; i64 results come back as numbers) */
    call(fn: string, ...args: number[]): number | undefined;
    /** a copy of `length` bytes of the module's memory from `ptr` */
    read(ptr: number, length: number): Uint8Array;
    /** copies `bytes` into the module's memory at `ptr` */
    write(ptr: number, bytes: Uint8Array): void;
    /** the module's memory size now, in bytes */
    memoryBytes(): number;
}

/** The module the manifest lists as `file` (`palette.wasm`), as `gameslate-plugin build` copied
 * it from the plugin's `wasm/` folder. */
export function wasmModule(file: string): WasmModule {
    const host = (): SandboxWasmHostApi => {
        const bridge = globalThis.__gsWasm;
        guard(bridge, 'the core gave no WebAssembly capability');
        return bridge;
    };
    /* spread-ok: a WebAssembly export's parameters, a handful of numbers */
    const call: WasmModule['call'] = (fn, ...args) => host().call(file, fn, ...args);
    return {
        call,
        read: (ptr, length) => new Uint8Array(host().read(file, ptr, length)),
        /* an exact-size copy, so only these bytes cross */
        write: (ptr, bytes) => host().write(file, ptr, bytes.slice().buffer),
        memoryBytes: () => host().memoryBytes(file),
    };
}
