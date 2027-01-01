import path from 'node:path';
import { wallClockMs } from '@mabelguide/sources';
import { type PluginUpdateSwitch } from '../config/daemon-config.js';
import type { FetchFn } from '../install/fetch-plugin.js';
import type { InstallRoutes } from '../install/install-routes.js';
import type { PluginInstaller } from '../install/installer.js';
import { KNOWN_PLUGINS } from '../install/known-plugins.js';
import { BUILT_IN_STATEMENT_FLOOR } from '../updates/statement-floor.js';
import { updateStatementRecord, type StatementRecord } from '../updates/statement-record.js';
import { UPDATE_ROOT_KEY } from '../updates/tester-updater.js';
import { PluginListChecker } from './list-checker.js';

/*
 * The signed list's two readers made once (PLUGINS-21): the checker, and the statement record the
 * tester build's updater must be given too, so a statement either road verifies is the floor of
 * the other (PLUGINS-16, 17). `dir` is the install folder holding the list's files and
 * `statement.json`; the updater's own `update/` folder is where an older build left `state.json`.
 */

export interface ListWiringOptions {
    dir: string;
    /** the tester build's `<appDir>/update`; null where there is no updater */
    updateDir: string | null;
    fetch: FetchFn;
    rootKey: string | null;
    installer: Pick<PluginInstaller, 'indexInstalled' | 'wanted'>;
    /** the settings file's "Check for plugin updates" */
    switchOn: () => boolean;
    testerBuild: boolean;
    now: () => number;
}

/** The daemon's wiring (cli.ts): this build's root key and clock, the switch read from the settings
 * file at each ask, and the tester build's `update/` folder when Mabel.cmd named the app folder.
 * Gives the install routes their checker and returns the record the tester's updater must be
 * given too. */
export function wireListChecks(o: {
    installer: ListWiringOptions['installer'];
    routes: Pick<InstallRoutes, 'listChecker'>;
    paths: { installedRoot: string } & PluginUpdateSwitch;
    tester: { appDir: string | undefined };
    fetch: () => FetchFn;
    /** the one Updates switch the plugins follow (update-switch.ts) */
    switchOn: () => boolean;
}): StatementRecord {
    const { appDir } = o.tester;
    const { checker, record } = pluginListWiring({
        dir: o.paths.installedRoot,
        updateDir: appDir === undefined ? null : path.join(appDir, 'update'),
        fetch: o.fetch(),
        rootKey: UPDATE_ROOT_KEY,
        installer: o.installer,
        switchOn: o.switchOn,
        testerBuild: appDir !== undefined,
        now: wallClockMs,
    });
    o.routes.listChecker = checker;
    return record;
}

export function pluginListWiring(o: ListWiringOptions): {
    checker: PluginListChecker;
    record: StatementRecord;
} {
    const record = updateStatementRecord(o.dir, o.updateDir ?? path.join(o.dir, 'update'));
    const checker = new PluginListChecker({
        read: {
            fetch: o.fetch,
            rootKey: o.rootKey,
            dir: o.dir,
            record,
            /* the statement this build was made with is the lowest it accepts (UPDATES-35) */
            floor: BUILT_IN_STATEMENT_FLOOR,
            index: KNOWN_PLUGINS,
            now: o.now,
        },
        switchOn: o.switchOn,
        installedFromIndex: () => o.installer.indexInstalled(),
        firstStartWanted: () => Object.keys(o.installer.wanted()).length > 0,
        testerBuild: o.testerBuild,
    });
    return { checker, record };
}
