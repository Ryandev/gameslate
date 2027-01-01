import createDebug from 'debug';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { ASSET_LIMITS, AssetSandbox, InputSet, PluginFault } from '@mabelguide/sdk/host';
import { orHeldUp } from './held-up.js';
import type { AssetJob } from './job.js';

const debug = createDebug('mabel:assets');

/** The words of a job that failed because the plugin's listing step threw (a file it couldn't read
 * as the game's). The plugin's own words stay in the log: they are its text, and the player is told
 * by the core in its own (SETTINGS-149). */
export const LISTING_FAILED = 'the plugin could not list its assets';

/** What such a failure carries, which survives the worker's message where a class does not. */
export const LISTING_FAILED_CODE = 'listing-failed';

/** Whether a failure is a listing the plugin itself threw out of: by its code, never by its words. */
export const isListingFailed = (e: unknown): boolean =>
    e instanceof Error && Reflect.get(e, 'code') === LISTING_FAILED_CODE;

/** A failure as the worker posts it: its words, and its code when it has one. */
export interface WorkerFailure {
    message: string;
    code?: string;
}

export function errorToWorker(e: unknown): WorkerFailure {
    const message = e instanceof Error ? e.message : String(e);
    return isListingFailed(e) ? { message, code: LISTING_FAILED_CODE } : { message };
}

export function errorFromWorker(m: WorkerFailure): Error {
    const e = new Error(m.message);
    return m.code === undefined ? e : Object.assign(e, { code: m.code });
}

/** A line of text for the log: control characters (a newline would forge a line) become spaces, and
 * it is cut short. */
export const isControl = (c: string): boolean => {
    const n = c.charCodeAt(0);
    return n < 32 || (n >= 127 && n <= 159);
};

export function plainForLog(text: string): string {
    return [...text]
        .map(c => (isControl(c) ? ' ' : c))
        .join('')
        .replace(/ {2,}/g, ' ')
        .slice(0, 300);
}

/** The player's files opened for a job and the plugin's asset code loaded to read them; a
 * `HeldUpError` when the PC was too busy to load it. */
export function openSandbox(quickJs: QuickJSWASMModule, job: AssetJob, log: (l: string) => void) {
    const inputs = new InputSet(job.inputs, job.inputRoot, job.namedInputs, job.checkedDirs);
    try {
        return {
            inputs,
            sandbox: orHeldUp(
                ASSET_LIMITS.loadMs,
                () =>
                    new AssetSandbox(quickJs, {
                        name: job.pluginId,
                        code: job.code,
                        wasm: job.wasm,
                        inputs,
                        log,
                    }),
            ),
        };
    } catch (e) {
        inputs.close();
        throw e;
    }
}

/** The plugin's listing. A throw out of the plugin's own code is it saying it can't read what it
 * was given: the job fails with a fixed sentence and the plugin's text goes to the log only
 * (SETTINGS-149). What the host stopped (a limit, a refused file, a switched-off sandbox) is not the
 * plugin saying that, and keeps its own words. */
export function listAssets(sandbox: AssetSandbox, job: AssetJob) {
    try {
        return sandbox.list(job.gameId, job.pick);
    } catch (e) {
        if (!(e instanceof PluginFault && e.kind === 'threw')) throw e;
        /* Reported: the job fails with LISTING_FAILED, which the cog words for the player */
        debug('%s: listing failed: %s', plainForLog(job.gameId), plainForLog(e.message));
        throw Object.assign(new Error(LISTING_FAILED, { cause: e }), {
            code: LISTING_FAILED_CODE,
        });
    }
}
