import { describedModule, byGameOf, loadQuickJs, type InspectedPlugin } from '@mabelguide/sdk/host';
import { minSdkProblem } from '@mabelguide/sdk';
import { monotonicMs } from '@mabelguide/sources';
import { withWarnings } from './load-warnings.js';
import { reasonOf, SLOW_LOAD_MS, type Candidate, type LoadOptions } from './loader.js';
import { openOnThread, type Opened } from './open-plugin-worker.js';
import type { PluginWorker } from './plugin-worker.js';
import { ThreadFailure } from './thread-failure.js';

/*
 * The reload's open of a plugin on a thread (PLUGINLOAD-45): what the thread answers is made into the plugin as
 * the loader keeps it. A plugin of one file is its packs and sources from what `describe` said, with no sandbox
 * behind them (`describedModule`): its code runs through the opener, which opens its own engine for each session
 * and for each view, so nothing the load's own engine held is missed. A plugin by game gets its games and sources
 * on the daemon's thread, which runs none of its code (GAMECODE-07).
 */

export interface ThreadOpener {
    /** the thread the daemon's checks and opens share */
    worker: PluginWorker;
    /** a test gives a short one */
    limitMs?: number;
    /** the ids whose last open failed as a thread did (PLUGINLOAD-46): added to here, and taken out at the next open of the id */
    threadFailed?: Set<string>;
}

async function inspectedFrom(
    { manifest, dir }: Candidate,
    opened: Opened,
    opts: LoadOptions,
): Promise<InspectedPlugin> {
    const { described, ...rest } = opened;
    if (described !== null)
        return { manifest, ...rest, live: describedModule(described), dispose: () => undefined };
    const made = byGameOf(
        await loadQuickJs(),
        { dir, manifest },
        { log: opts.log, ...(opts.onProblem ? { onProblem: opts.onProblem } : {}) },
    );
    return { manifest, ...rest, live: made.live, byGame: made.byGame, dispose: made.dispose };
}

/** `LoadOptions.openPlugin`, opening each plugin on a thread of the daemon's entry file, with the checks and words a
 * load in the daemon's own thread has: a plugin the core is too old for, a failure told as a load that threw is. */
export const threadOpener =
    ({ worker, limitMs, threadFailed }: ThreadOpener): NonNullable<LoadOptions['openPlugin']> =>
    async (candidate, opts) => {
        threadFailed?.delete(candidate.manifest.id);
        const tooNew = minSdkProblem(candidate.manifest, opts.sdkVersion);
        if (tooNew) return tooNew;
        const started = monotonicMs();
        try {
            const opened = await openOnThread(candidate.dir, candidate.manifest, {
                worker,
                coreVersion: opts.coreVersion,
                log: opts.log,
                ...(opts.onProblem ? { onProblem: opts.onProblem } : {}),
                ...(limitMs === undefined ? {} : { limitMs }),
            });
            if (typeof opened === 'string') return opened;
            return withWarnings(await inspectedFrom(candidate, opened, opts), candidate, opts);
        } catch (fault) {
            /* Recovered: a plugin whose open failed is refused with a reason shown to the player, and others still load.
             * A thread that failed is told apart from the plugin's own fault: it says nothing of the zip (PLUGINLOAD-46) */
            if (fault instanceof ThreadFailure) threadFailed?.add(candidate.manifest.id);
            return `failed to load (${reasonOf(fault)})`;
        } finally {
            const tookMs = monotonicMs() - started;
            if (tookMs > SLOW_LOAD_MS)
                opts.log(
                    `[plugins] ${candidate.manifest.id}: loading took ${(tookMs / 1000).toFixed(1)} s`,
                );
        }
    };
