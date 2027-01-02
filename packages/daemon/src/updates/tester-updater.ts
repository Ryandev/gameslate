import path from 'node:path';
import { PluginVersionSchema, guard } from '@mabelguide/sdk';
import { currentOs, wallClockMs, type OsDesktop } from '@mabelguide/sources';
import type { FetchFn } from '../install/fetch-plugin.js';
import type { MabelDaemon } from '../server.js';
import type { KeptNotes } from './kept-notes.js';
import { askHealth, confirmStart, type ConfirmStartOptions } from './put-back.js';
import { rootKeyOf, type SeenStatement } from './signed-files.js';
import { BUILT_IN_STATEMENT_FLOOR } from './statement-floor.js';
import { UpdateRoutes } from './update-routes.js';
import type { StatementRecord } from './statement-record.js';
import { Updater } from './updater.js';

declare const __MABEL_UPDATE_ROOT_KEY__: string | null | undefined;
/* the root public key the bundle was built with (docs/specs/updates.md, UPDATES-07); none in an
 * unbundled run, or before the maintainer made one */
export const UPDATE_ROOT_KEY = rootKeyOf(
    typeof __MABEL_UPDATE_ROOT_KEY__ === 'string' ? __MABEL_UPDATE_ROOT_KEY__ : null,
);
/** The exit code that asks Mabel.cmd to swap in the staged build and start again. */
export const RESTART_TO_UPDATE = 75;
export const UPDATE_TICK_MS = 60 * 1000;
/* the route that asked for the restart answers first */
const RESTART_DELAY_MS = 500;
/** the signed files are kilobytes; the zip tens of megabytes, which a slow link takes minutes for */
export const SMALL_FETCH_TIMEOUT_MS = 60 * 1000;
export const ZIP_FETCH_TIMEOUT_MS = 30 * 60 * 1000;

/** The tester build's updater over `<appDir>/update`, its tick every minute, and its routes
 * (docs/specs/updates.md). `restart` stops the daemon for the launcher, a moment after it's asked. */
export function testerUpdater(opts: {
    appDir: string;
    installed: string;
    daemon: MabelDaemon;
    fetch: (timeoutMs: number) => FetchFn;
    restart: () => void;
    rootKey: string | null;
    floor: SeenStatement | null;
    /** the record of the newest key statement the updater verified (PLUGINS-107): never left out */
    record: StatementRecord;
    notes?: KeptNotes;
    startsOn?: boolean;
}): { updater: Updater; timer: NodeJS.Timeout } {
    const { appDir, daemon } = opts;
    const updater = new Updater({
        updateDir: path.join(appDir, 'update'),
        installed: opts.installed,
        rootKey: opts.rootKey,
        floor: opts.floor,
        record: opts.record,
        notes: opts.notes,
        startsOn: opts.startsOn,
        fetch: opts.fetch(SMALL_FETCH_TIMEOUT_MS),
        fetchZip: opts.fetch(ZIP_FETCH_TIMEOUT_MS),
        now: wallClockMs,
        isGameRead: () => daemon.activeGame() !== null,
        restart: () => void setTimeout(opts.restart, RESTART_DELAY_MS),
    });
    /* the plugins' side of the one switch was wired before this build's updater: keep it */
    const routes = new UpdateRoutes(updater);
    routes.plugins = daemon.updates.plugins;
    daemon.updates = routes;
    const report = (e: unknown) =>
        console.error(`[updates] ${e instanceof Error ? e.message : String(e)}`);
    const timer = setInterval(() => void updater.tick().catch(report), UPDATE_TICK_MS);
    return { updater, timer: timer.unref() };
}

/** An update's first start, confirmed (UPDATES-24); then the Apps list says the version that runs
 * (UPDATES-37): a build that doesn't start is put back and never gets here (UPDATES-38). A write
 * that fails is logged, never fatal: nothing stops working for a wrong number. */
export async function confirmFirstStart(
    opts: ConfirmStartOptions & {
        desktop: Pick<OsDesktop, 'recordInstalledVersion'>;
        env: NodeJS.ProcessEnv;
        installFolder: string;
        version: string;
    },
): Promise<void> {
    const { desktop, env, installFolder, version } = opts;
    if ((await confirmStart(opts)) !== 'confirmed') return;
    try {
        const done = await desktop.recordInstalledVersion({ installFolder, version, env });
        if (done === 'written') opts.log(`[updates] the Apps list now says Mabel ${version}`);
    } catch (e) {
        /* Recovered: a wrong number in the Apps list stops nothing; it is logged and the next
         * confirmed update tries again */
        opts.log(`[updates] the Apps list's version couldn't be written: ${String(e)}`);
    }
}

/** The tester build's updater, when Mabel.cmd started the daemon and named `appDir`; its
 * restart exits with RESTART_TO_UPDATE for the launcher. */
export function startTesterUpdates(
    /* rootKey and floor: the bundle's unless a test names its own */
    build: {
        appDir: string | undefined;
        installed: string;
        rootKey?: string | null;
        floor?: SeenStatement | null;
        record: StatementRecord;
        notes?: KeptNotes;
        startsOn?: boolean;
        /* the OS's desktop and environment; a test names its own */
        desktop?: Pick<OsDesktop, 'recordInstalledVersion'>;
        env?: NodeJS.ProcessEnv;
    },
    daemon: MabelDaemon,
    fetch: (timeoutMs: number) => FetchFn,
    shutdown: (code: number) => Promise<void>,
): NodeJS.Timeout[] {
    const {
        appDir,
        record,
        notes,
        startsOn,
        rootKey = UPDATE_ROOT_KEY,
        floor = BUILT_IN_STATEMENT_FLOOR,
    } = build;
    if (appDir === undefined) return [];
    guard(
        path.isAbsolute(appDir),
        `MABEL_APP_DIR must be Mabel's folder, an absolute path: "${appDir}"`,
    );
    const { desktop = currentOs().desktop, env = process.env } = build;
    const installed = PluginVersionSchema.safeParse(build.installed);
    guard(installed.success, `a tester build needs a release version, not "${build.installed}"`);
    const restart = () => void shutdown(RESTART_TO_UPDATE);
    const opts = {
        appDir,
        installed: installed.data,
        daemon,
        fetch,
        restart,
        rootKey,
        floor,
        record,
        notes,
        startsOn,
    };
    const { timer } = testerUpdater(opts);
    /* the daemon listens by now: its answer confirms an update's first start (UPDATES-24) */
    void confirmFirstStart({
        desktop,
        env,
        installFolder: appDir,
        version: installed.data,
        updateDir: path.join(appDir, 'update'),
        ask: () => askHealth(daemon.port),
        wait: ms => new Promise(resolve => setTimeout(resolve, ms).unref()),
        log: line => console.error(line),
    }).catch((e: unknown) => console.error('[updates] confirming the start failed:', e));
    return [timer];
}
