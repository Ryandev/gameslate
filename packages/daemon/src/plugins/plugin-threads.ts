import type { PluginManifest } from '@mabelguide/sdk';
import { inspectOnThread } from './install-check-worker.js';
import type { LoadOptions } from './loader.js';
import { threadOpener } from './open-on-thread.js';
import { PluginWorker } from './plugin-worker.js';

/*
 * The two things the daemon does with a plugin's code that run on a thread of its own (PLUGINLOAD-43, 45): the
 * installer's check, and the reload's open, which share the one thread (PLUGINLOAD-48). The daemon's entry calls this and nothing of the plugin's code in its
 * own thread (tests/plugin-threads-wired.test.ts holds that it does).
 */

export interface PluginThreads {
    /** the daemon's own entry file, started again as each thread */
    entryFile: string;
    home: string;
    coreVersion: string;
    log: (line: string) => void;
    /** told when a check is over, so the engine's memory is given back (PLUGINLOAD-16) */
    engineDropped: () => void;
}

export function pluginThreads(threads: PluginThreads): {
    /** the installer's check: why the plugin can't run, or null */
    inspect: (dir: string, manifest: PluginManifest) => Promise<string | null>;
    /** the reload's open of each plugin */
    openPlugin: NonNullable<LoadOptions['openPlugin']>;
    /** the one thread both go to */
    worker: PluginWorker;
} {
    const { entryFile, home, coreVersion, log, engineDropped } = threads;
    const worker = new PluginWorker({ entryFile });
    return {
        inspect: (dir, manifest) =>
            inspectOnThread(dir, manifest, { worker, home, coreVersion, log, engineDropped }),
        openPlugin: threadOpener({ worker }),
        worker,
    };
}
