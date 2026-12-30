import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { engineBridge } from './engineBridge.js';
import { engineMemoryOf } from './engineAccess.js';
import { NotYetError, startLiveRun, type LiveRun } from './liveRunner.js';
import { guard } from '@mabelguide/sdk';
import { PluginFault } from '@mabelguide/sdk/assets-core';

export interface LiveStarterOptions {
    fetchFn: typeof fetch;
    /** loads QuickJS (its wasm from the page's own origin) */
    loadQuickJs: () => Promise<QuickJSWASMModule>;
    log: (line: string) => void;
    /** how long the plugin may keep finding the engine not set up yet before that is a failure */
    startPatienceMs?: number;
    now?: () => number;
}

const START_PATIENCE_MS = 20000;

/**
 * Gets the plugin reading the engine once both it and the sandbox are up. Returns null when this build has no live
 * plugin code (the recording stays, as designed); otherwise a function asked each tick that
 * returns the run, or null while the engine is not up yet. A start that fails says why on the
 * page (the bridge's status) and is not retried: a quiet retry loop would hide a broken plugin. The
 * one exception is a first start that ran out of time, which a busy computer alone can cause: it is
 * tried once more (DEMO-76). A run that breaks a limit later starts itself afresh (liveRunner.ts).
 */
export async function createLiveStarter(
    opts: LiveStarterOptions,
): Promise<(() => LiveRun | null) | null> {
    const response = await opts.fetchFn('plugin/live.js');
    if (response.status === 404) return null;
    guard(response.ok, `plugin/live.js: HTTP ${response.status}`);
    const code = await response.text();
    let run: LiveRun | null = null;
    let failed = false;
    let ranOut = false;
    /* QuickJS loads behind the app: the app goes on the line at once, and the run starts once
     * both the sandbox and the engine are up (DEMO-37) */
    let quickJs: QuickJSWASMModule | null = null;
    let firstTry: number | null = null;
    const now = opts.now ?? Date.now;
    const patience = opts.startPatienceMs ?? START_PATIENCE_MS;
    const fail = (e: unknown): void => {
        failed = true;
        const message = e instanceof Error ? e.message : String(e);
        opts.log(`live reading failed: ${message}`);
        engineBridge.setStatus({ state: 'failed', message });
    };
    opts.loadQuickJs().then(q => {
        quickJs = q;
    }, fail);
    return () => {
        if (run || failed || !quickJs) return run;
        const engine = engineBridge.current();
        if (!engine) return null;
        try {
            const memory = engineMemoryOf(engine);
            if (!memory) return null;
            firstTry ??= now();
            run = startLiveRun({
                quickJs,
                code,
                memory,
                log: opts.log,
                ...(opts.now ? { now: opts.now } : {}),
            });
            engineBridge.setStatus({ state: 'running', readings: 0 });
        } catch (e) {
            /* Recovered: the engine is up but has not set up what the plugin reads (a level is loading):
             * asked again, for a while, then said */
            if (e instanceof NotYetError && firstTry !== null && now() - firstTry < patience) {
                return null;
            }
            if (e instanceof PluginFault && e.kind === 'over-time' && !ranOut) {
                ranOut = true;
                opts.log(
                    `live reading ran out of time as it started, trying once more: ${e.message}`,
                );
                return null;
            }
            fail(e);
        }
        return run;
    };
}
