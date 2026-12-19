import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { InputPick } from '@gameslate/sdk';
import { AssetSandbox, errorText, type AssetInputs } from '@gameslate/sdk/host';
import type { AssetStore } from './store.js';
import { AssetWriter } from './writer.js';

/*
 * A whole extraction with no disk and no threads (the browser demo's, DEMO-07): the plugin's
 * asset code in its sandbox over inputs held as bytes, each asset built in turn and written by the
 * same writer the daemon's job uses, into any store. The daemon's job (job.ts) adds what a long
 * run on a PC needs and a demo doesn't: stamps, builder threads, cancelling, held atlases.
 */

export interface ExtractRequest {
    quickJs: QuickJSWASMModule;
    pluginId: string;
    /** the plugin's asset code (assets.js), already checked against its manifest */
    code: string;
    gameId: string;
    inputs: AssetInputs;
    pick: InputPick;
    store: AssetStore;
    log?: (line: string) => void;
}

export interface ExtractResult {
    built: number;
    /** an asset that failed, with why: the run carries on, as the job does */
    failed: Array<{ id: string; error: string }>;
    notes: string[];
}

export function extractToStore(req: ExtractRequest): ExtractResult {
    const sandbox = new AssetSandbox(req.quickJs, {
        name: req.pluginId,
        code: req.code,
        inputs: req.inputs,
        log: req.log ?? (() => undefined),
    });
    try {
        const writer = new AssetWriter(req.store, req.gameId);
        const { assets, notes } = sandbox.list(req.gameId, req.pick);
        const result: ExtractResult = { built: 0, failed: [], notes };
        for (const asset of assets) {
            try {
                const built = sandbox.build(req.gameId, asset.id);
                writer.write(built.outputs, built.binaries);
                result.built += 1;
            } catch (e) {
                result.failed.push({ id: asset.id, error: errorText(e) });
            }
        }
        /* complete only when nothing failed: a failed asset must not drop what an earlier run had */
        writer.finish({ complete: result.failed.length === 0 });
        return result;
    } finally {
        sandbox.dispose();
        req.inputs.close();
    }
}
