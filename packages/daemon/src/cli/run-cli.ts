/* first, before anything that an old Node could fail on */
import './stop-on-old-node.js';
import { isMainThread, workerData } from 'node:worker_threads';
import { isAssetBuilderWorker, runAssetBuilderWorker } from '../assets/builder-worker.js';
import { isAssetJobWorker, runAssetJobWorker } from '../assets/job-worker.js';
import { recordCrash } from '../problems/crash-record.js';
import { DAEMON_BUNDLE, daemonProblems } from '../problems/daemon-problems.js';
import { isInstallCheckWorker, runInstallCheckWorker } from '../plugins/install-check-worker.js';
import { isOpenPluginWorker, runOpenPluginWorker } from '../plugins/open-plugin-worker.js';
import { isListingLookWorker, runListingLookWorker } from '../plugins/listing-thread.js';
import { isTrayWorker, runTrayWorker } from '../tray/worker.js';
import type { Os } from '@mabelguide/sources';
import { main } from './cli.js';
import type { DevWindows } from './dev-windows.js';
import { runAfterFailure } from './unread-run.js';

/* a player's game always starts, whatever of Mabel failed (PLUGINLOAD-42); any other command ends with it */
async function endAfter(err: unknown): Promise<void> {
    const game = await runAfterFailure(process.argv.slice(2), err);
    if (game === null) {
        if (daemonProblems.log)
            recordCrash(daemonProblems.log, err, 'uncaught-exception', DAEMON_BUNDLE);
        console.error('Fatal Mabel error:', err);
    }
    process.exit(game ?? 1);
}

/* the entry's file runs extraction jobs and their builder threads too; `os` is the demo's own (OSPROC-14) */
export function runCli(os?: Os, dev?: DevWindows): void {
    const job: unknown = isMainThread ? undefined : workerData;
    if (isAssetJobWorker(job)) {
        void runAssetJobWorker(job);
    } else if (isAssetBuilderWorker(job)) {
        void runAssetBuilderWorker(job);
    } else if (isOpenPluginWorker(job)) {
        /* as the install check's: its faults are in its reply, and a fault before that ends the thread */
        void runOpenPluginWorker();
    } else if (isListingLookWorker(job)) {
        runListingLookWorker();
    } else if (isInstallCheckWorker(job)) {
        /* it answers its faults in its reply; a fault before that ends the thread, which the daemon sees as a failed check */
        void runInstallCheckWorker();
    } else if (isTrayWorker(job)) {
        runTrayWorker(job);
    } else {
        /* a fault in a timer or an event would end the command, and Steam would take the game for over; only for
         * `run`: the daemon notes its own down (crash-record.ts) */
        if (process.argv[2] === 'run') process.on('uncaughtException', err => void endAfter(err));
        main(os, dev).catch(endAfter);
    }
}
