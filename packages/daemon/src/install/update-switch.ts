import {
    savedPluginUpdateChecksAt,
    savePluginUpdateChecks,
    type PluginUpdateSwitch,
} from '../config/daemon-config.js';
import { updatesStartOn } from '../config/updates-start.js';
import type { MabelDaemon } from '../server.js';
import type { PluginUpdates } from '../updates/update-routes.js';
import type { PluginInstaller } from './installer.js';
import type { InstallRoutes } from './install-routes.js';
import {
    readUpdateState,
    rememberingRecord,
    writeUpdateState,
    type UpdateState,
} from './update-state.js';
import {
    dailyPluginCheck,
    pluginCheckNow,
    schedulePluginUpdates,
    type UpdateTimerDeps,
} from './update-timers.js';

/*
 * The one Updates switch, plugins' side (PLUGINS-100, UPDATES-08): the switch a player saved wins;
 * with none saved, the updater's saved answer stands in for it (a tester who turned Mabel's updates
 * off has not chosen to keep the plugins' on); with neither, on unless the install said updates start off
 * (LINUXINSTALL-73). The route saves both answers each time, so after the first press nothing is left to
 * fall back on. An install that said so after an earlier one's yes was left behind goes first.
 */
export function pluginSwitchOn(
    from: PluginUpdateSwitch,
    updaterOn: () => boolean | null,
): () => boolean {
    return () => {
        const mabelOn = updaterOn();
        const startsOn = updatesStartOn(from.updatesStartOffFile);
        /* every press saves both, so a Mabel that is still off where the install said "off" was never turned
         * on since: a yes in config.json is then an earlier install's, and the newer no wins */
        if (!startsOn && mabelOn === false) return false;
        return savedPluginUpdateChecksAt(from.configDir) ?? mabelOn ?? startsOn;
    };
}

/** The plugins' part of Settings → Updates: its switch, Check now, and the last check's record. */
export function pluginUpdatesPart(o: {
    from: PluginUpdateSwitch;
    updaterOn: () => boolean | null;
    checkNow: () => Promise<void>;
    record: { read: () => UpdateState };
}): PluginUpdates {
    return {
        on: pluginSwitchOn(o.from, o.updaterOn),
        setOn: on => savePluginUpdateChecks(o.from.configDir, on),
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
    paths: PluginUpdateSwitch & { installerFolders: { root: string } };
    daemon: Pick<MabelDaemon, 'updates'>;
    install: { installer: PluginInstaller; routes: Pick<InstallRoutes, 'checkIfDue'> };
}): NodeJS.Timeout[] {
    const { paths, daemon, install } = o;
    const updaterOn = () => daemon.updates.updaterOn();
    const timerDeps: UpdateTimerDeps = {
        installer: install.installer,
        checksOn: pluginSwitchOn(paths, updaterOn),
        record: rememberingRecord({
            read: () => readUpdateState(paths.installerFolders.root),
            write: state => writeUpdateState(paths.installerFolders.root, state),
        }),
    };
    const dailyCheck = dailyPluginCheck(timerDeps);
    daemon.updates.plugins = pluginUpdatesPart({
        from: paths,
        updaterOn,
        checkNow: pluginCheckNow(timerDeps),
        record: timerDeps.record,
    });
    install.routes.checkIfDue = dailyCheck;
    return schedulePluginUpdates(timerDeps, dailyCheck);
}
