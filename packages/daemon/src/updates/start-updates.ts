import fs from 'node:fs';
import { PluginVersionSchema } from '@mabelguide/sdk';
import { monotonicMs, wallClockMs } from '@mabelguide/sources';
import type { DaemonPaths } from '../config/daemon-paths.js';
import { mabelUpdatesStartOn } from '../config/daemon-config.js';
import { readStartOff } from '../config/updates-start.js';
import type { FetchFn } from '../install/fetch-plugin.js';
import type { MabelDaemon } from '../server.js';
import type { KeptNotes } from './kept-notes.js';
import { LinuxUpdates } from './linux-updates.js';
import type { SeenStatement } from './signed-files.js';
import { BUILT_IN_STATEMENT_FLOOR } from './statement-floor.js';
import type { StatementRecord } from './statement-record.js';
import {
    SMALL_FETCH_TIMEOUT_MS,
    startTesterUpdates,
    UPDATE_ROOT_KEY,
    UPDATE_TICK_MS,
} from './tester-updater.js';
import { UpdateRoutes } from './update-routes.js';

/*
 * Which updater this Mabel has: the tester build's where Mabel.cmd named its folder (docs/specs/updates.md),
 * Linux' on an install that has the updater's unit (docs/specs/linux-install.md, LINUXINSTALL-74), else
 * none, and then Settings says so.
 */

/** What both kinds are made from; the key and the floor are the bundle's unless a test names its own. */
export interface UpdatesBuild {
    appDir: string | undefined;
    installed: string;
    rootKey?: string | null;
    floor?: SeenStatement | null;
    record: StatementRecord;
    /** the notes of the last release found, beside that record */
    notes: KeptNotes;
}

type UpdatesPaths = Pick<DaemonPaths, 'configDir' | 'ownUpdater' | 'updatesStartOffFile'>;

/** Starts it, and gives the timers to stop with the daemon. */
export function startUpdates(
    { build, paths }: { build: UpdatesBuild; paths: UpdatesPaths },
    daemon: MabelDaemon,
    fetchFor: (timeoutMs: number) => FetchFn,
    shutdown: (code: number) => Promise<void>,
): NodeJS.Timeout[] {
    if (build.appDir !== undefined) {
        const startsOn = mabelUpdatesStartOn(paths);
        return startTesterUpdates({ ...build, startsOn }, daemon, fetchFor, shutdown);
    }
    return startLinuxUpdates(build, paths, { daemon, fetchFor });
}

function startLinuxUpdates(
    build: UpdatesBuild,
    paths: UpdatesPaths,
    { daemon, fetchFor }: { daemon: MabelDaemon; fetchFor: (timeoutMs: number) => FetchFn },
): NodeJS.Timeout[] {
    const { versionFile, unitFile, updateDir, requestDir } = paths.ownUpdater;
    if (requestDir === null || !fs.existsSync(versionFile) || !fs.existsSync(unitFile)) return [];
    const installed = PluginVersionSchema.safeParse(build.installed);
    if (!installed.success) {
        console.error(`[updates] "${build.installed}" is no release's version: no updates here`);
        return [];
    }
    const { rootKey = UPDATE_ROOT_KEY, floor = BUILT_IN_STATEMENT_FLOOR, record, notes } = build;
    const updates = new LinuxUpdates({
        configDir: paths.configDir,
        updateDir,
        requestDir,
        installed: installed.data,
        startsOn: () => mabelUpdatesStartOn(paths),
        rootKey,
        floor,
        record,
        notes,
        fetch: fetchFor(SMALL_FETCH_TIMEOUT_MS),
        now: wallClockMs,
        monotonicNow: monotonicMs,
        isGameRead: () => daemon.activeGame() !== null,
    });
    /* the plugins' side of the one switch was wired before this updater: keep it */
    const routes = new UpdateRoutes(updates);
    routes.plugins = daemon.updates.plugins;
    daemon.updates = routes;
    const turnPluginsOff = () => routes.plugins?.setOn(false);
    updates.obeyStartOff(readStartOff(paths.updatesStartOffFile), turnPluginsOff);
    const report = (e: unknown) => console.error('[updates]', e);
    const timer = setInterval(() => {
        /* dropped: how a look ended is in its record, and anything else is said in the journal */
        void updates.tick().catch(report);
    }, UPDATE_TICK_MS);
    return [timer.unref()];
}
