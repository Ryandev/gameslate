import { isMainThread, workerData } from 'node:worker_threads';
import { isAssetBuilderWorker, runAssetBuilderWorker } from '../assets/builder-worker.js';
import { isAssetJobWorker, runAssetJobWorker } from '../assets/job-worker.js';
import { recordCrash } from '../problems/crash-record.js';
import { DAEMON_BUNDLE, daemonProblems } from '../problems/daemon-problems.js';
import { isListingLookWorker, runListingLookWorker } from '../plugins/listing-thread.js';
import { isTrayWorker, runTrayWorker } from '../tray/worker.js';
import type { Os } from '@mabelguide/sources';
import { main } from './cli.js';
import { nodeTooOldMessage } from './node-floor.js';
import type { DevWindows } from './dev-windows.js';

/* the entry's file runs extraction jobs and their builder threads too; `os` is the demo's own (OSPROC-14) */
export function runCli(os?: Os, dev?: DevWindows): void {
    const job: unknown = isMainThread ? undefined : workerData;
    if (isAssetJobWorker(job)) {
        void runAssetJobWorker(job);
    } else if (isAssetBuilderWorker(job)) {
        void runAssetBuilderWorker(job);
    } else if (isListingLookWorker(job)) {
        runListingLookWorker();
    } else if (isTrayWorker(job)) {
        runTrayWorker(job);
    } else {
        const tooOld = nodeTooOldMessage(process.version);
        if (tooOld !== undefined) {
            console.error(tooOld);
            process.exit(1);
        }
        main(os, dev).catch(err => {
            if (daemonProblems.log)
                recordCrash(daemonProblems.log, err, 'uncaught-exception', DAEMON_BUNDLE);
            console.error('Fatal Mabel error:', err);
            process.exit(1);
        });
    }
}
