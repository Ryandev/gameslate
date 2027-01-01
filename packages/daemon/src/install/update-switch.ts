import { savedPluginUpdateChecksAt, savePluginUpdateChecks } from '../config/daemon-config.js';
import type { MabelDaemon } from '../server.js';
import type { PluginUpdates } from '../updates/update-routes.js';
import type { PluginInstaller } from './installer.js';
import type { InstallRoutes } from './install-routes.js';
import { readUpdateState, writeUpdateState, type UpdateState } from './update-state.js';
import {
    dailyPluginCheck,
    pluginCheckNow,
    schedulePluginUpdates,
    type UpdateTimerDeps,
} from './update-timers.js';

/*
 * The one Updates switch, plugins' side (PLUGINS-100, UPDATES-08): the switch a player saved wins;
 * with none saved, the updater's saved answer stands in for it (a tester who turned Mabel's updates
 * off has not chosen to keep the plugins' on); with neither, on. The route saves both answers each
 * time, so after the first press nothing is left to fall back on.
 */
export function pluginSwitchOn(configDir: string, updaterOn: () => boolean | null): () => boolean {
    return () => savedPluginUpdateChecksAt(configDir) ?? updaterOn() ?? true;
}

/** The plugins' part of Settings → Updates: its switch, Check now, and the last check's record. */
export function pluginUpdatesPart(o: {
    configDir: string;
    updaterOn: () => boolean | null;
    checkNow: () => Promise<void>;
    record: { read: () => UpdateState };
}): PluginUpdates {
    return {
        on: pluginSwitchOn(o.configDir, o.updaterOn),
        setOn: on => savePluginUpdateChecks(o.configDir, on),
        checkNow: o.checkNow,
        record: () => {
            const state = o.record.read();
            return {
                lastCheckAt: state.lastCheckAt,
                lastSuccessAt: state.lastSuccessAt,
                failure: state.lastFailure,
            };
        },
    };
}

/** Starts the plugins' update timers and gives Settings → Updates and the Plugins page their
 * switch, Check now and last-check record; returns the timers to stop. */
export function wirePluginUpdates(o: {
    paths: { configDir: string; installerFolders: { root: string } };
    daemon: Pick<MabelDaemon, 'updates'>;
    install: { installer: PluginInstaller; routes: Pick<InstallRoutes, 'checkIfDue'> };
}): NodeJS.Timeout[] {
    const { paths, daemon, install } = o;
    const updaterOn = () => daemon.updates.updaterOn();
    const timerDeps: UpdateTimerDeps = {
        installer: install.installer,
        checksOn: pluginSwitchOn(paths.configDir, updaterOn),
        record: {
            read: () => readUpdateState(paths.installerFolders.root),
            write: state => writeUpdateState(paths.installerFolders.root, state),
        },
    };
    const dailyCheck = dailyPluginCheck(timerDeps);
    daemon.updates.plugins = pluginUpdatesPart({
        configDir: paths.configDir,
        updaterOn,
        checkNow: pluginCheckNow(timerDeps),
        record: timerDeps.record,
    });
    install.routes.checkIfDue = dailyCheck;
    return schedulePluginUpdates(timerDeps, dailyCheck);
}
