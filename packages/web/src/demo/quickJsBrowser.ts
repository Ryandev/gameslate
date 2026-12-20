import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import {
    newQuickJSWASMModuleFromVariant,
    newVariant,
    type QuickJSWASMModule,
} from 'quickjs-emscripten-core';

/** QuickJS for the sandbox, from its WebAssembly as the page downloaded it (DEMO-34). */
export function loadQuickJsFromBytes(wasm: ArrayBuffer): Promise<QuickJSWASMModule> {
    return newQuickJSWASMModuleFromVariant(newVariant(releaseSync, { wasmBinary: wasm }));
}
