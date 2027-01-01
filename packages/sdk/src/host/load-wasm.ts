import type { PluginManifest } from '../plugin-package/manifest.js';
import { ASSET_LIMITS, assetWasmFunctions, InputSet } from './asset-sandbox.js';
import { SANDBOX_LIMITS } from './live-sandbox.js';
import { pinnedFile } from './pinned-file.js';
import { wasmImportNames, wasmModuleProblem, type WasmFile } from './wasm-host.js';

/* What the plugin's modules may import and how much memory they may start with: asset code's
 * allow-list when it has asset code (live code runs none, PLUGINLOAD-36), checked again per sandbox when a
 * module is instantiated. */
function wasmAllowance(manifest: PluginManifest) {
    if (!manifest.assets)
        return { allowed: new Set<string>(), maxMemoryBytes: SANDBOX_LIMITS.wasmMemoryBytes };
    const none = new InputSet([]);
    try {
        const allowed = wasmImportNames(assetWasmFunctions(none));
        return { allowed, maxMemoryBytes: ASSET_LIMITS.wasmMemoryBytes };
    } finally {
        none.close();
    }
}

/** The plugin's WebAssembly modules, each matching its hash and the allow-list, or why not. */
export function loadWasm(dir: string, manifest: PluginManifest): WasmFile[] | string {
    const { allowed, maxMemoryBytes } = wasmAllowance(manifest);
    const modules: WasmFile[] = [];
    for (const entry of manifest.wasm ?? []) {
        const bytes = pinnedFile(dir, entry);
        if (typeof bytes === 'string') return bytes;
        const problem = wasmModuleProblem(bytes, allowed, maxMemoryBytes);
        if (problem) return `${entry.file}: ${problem}`;
        modules.push({ file: entry.file, bytes });
    }
    return modules;
}
