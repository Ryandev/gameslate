import createDebug from 'debug';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { AssetSandbox, InputSet } from '@gameslate/sdk/host';
import type { AssetJob } from './job.js';

const debug = createDebug('gameslate:assets');

/** What a job fails with when the plugin's listing step threw (a file it couldn't read as the
 * game's). The plugin's own words stay in the log: they are its text, and the player is told
 * by the core in its own (SETTINGS-149). */
export const LISTING_FAILED = 'the plugin could not list its assets';

/** The player's files opened for a job and the plugin's asset code loaded to read them. */
export function openSandbox(quickJs: QuickJSWASMModule, job: AssetJob, log: (l: string) => void) {
    const inputs = new InputSet(job.inputs, job.inputRoot, job.namedInputs, job.checkedDirs);
    try {
        return {
            inputs,
            sandbox: new AssetSandbox(quickJs, {
                name: job.pluginId,
                code: job.code,
                wasm: job.wasm,
                inputs,
                log,
            }),
        };
    } catch (e) {
        inputs.close();
        throw e;
    }
}

/** The plugin's listing: a throw is the plugin saying it can't read what it was given, so the
 * job fails with a fixed sentence and the plugin's own text goes to the log only (SETTINGS-149). */
export function listAssets(sandbox: AssetSandbox, job: AssetJob) {
    try {
        return sandbox.list(job.gameId, job.pick);
    } catch (e) {
        /* Reported: the job fails with LISTING_FAILED, which the cog words for the player */
        debug('%s: listing failed: %s', job.gameId, e instanceof Error ? e.message : String(e));
        throw new Error(LISTING_FAILED, { cause: e });
    }
}
