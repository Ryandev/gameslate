import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import {
    newQuickJSWASMModuleFromVariant,
    newVariant,
    type QuickJSWASMModule,
} from 'quickjs-emscripten-core';
import { guard } from '@gameslate/sdk';

/** QuickJS for the sandbox, its WebAssembly read from the page's own origin (`wasmUrl`). */
export async function loadQuickJsInBrowser(wasmUrl: string): Promise<QuickJSWASMModule> {
    const response = await fetch(wasmUrl);
    guard(response.ok, `QuickJS's WebAssembly: HTTP ${response.status}`);
    const wasmBinary = await response.arrayBuffer();
    return newQuickJSWASMModuleFromVariant(newVariant(releaseSync, { wasmBinary }));
}
