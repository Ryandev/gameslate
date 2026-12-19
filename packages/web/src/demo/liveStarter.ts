import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { engineBridge } from './engineBridge.js';
import { engineMemoryOf } from './engineAccess.js';
import { startLiveRun, type LiveRun } from './liveRunner.js';

export interface LiveStarterOptions {
    fetchFn: typeof fetch;
    /** loads QuickJS (its wasm from the page's own origin) */
    loadQuickJs: () => Promise<QuickJSWASMModule>;
    log: (line: string) => void;
}

/**
 * Gets the plugin reading the engine once both are up. Returns null when this build has no live
 * plugin code (the recording stays, as designed); otherwise a function asked each tick that
 * returns the run, or null while the engine is not up yet. A start that fails says why on the
 * page (the bridge's status) and is not retried: a quiet retry loop would hide a broken plugin.
 */
export async function createLiveStarter(
    opts: LiveStarterOptions,
): Promise<(() => LiveRun | null) | null> {
    const response = await opts.fetchFn('plugin/live.js');
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`plugin/live.js: HTTP ${response.status}`);
    const code = await response.text();
    const quickJs = await opts.loadQuickJs();
    let run: LiveRun | null = null;
    let failed = false;
    return () => {
        if (run || failed) return run;
        const engine = engineBridge.current();
        const memory = engine ? engineMemoryOf(engine) : null;
        if (!memory) return null;
        try {
            run = startLiveRun({ quickJs, code, memory, log: opts.log });
            engineBridge.setStatus({ state: 'running' });
        } catch (e) {
            failed = true;
            const message = e instanceof Error ? e.message : String(e);
            opts.log(`live reading failed: ${message}`);
            engineBridge.setStatus({ state: 'failed', message });
        }
        return run;
    };
}
