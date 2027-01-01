import { wallClockMs } from '@mabelguide/sources';
import { listCheckDue } from '../plugin-list/check-due.js';
import type { PluginInstaller } from './installer.js';
import type { UpdateState } from './update-state.js';

const FIRST_UPDATE_CHECK_MS = 60 * 1000;
const WAITING_UPDATES_MS = 60 * 1000;

export interface UpdateTimerDeps {
    installer: Pick<PluginInstaller, 'checkForUpdates' | 'applyWaitingUpdates'>;
    /** the tester's build updates only through the core's signed releases (UPDATES-17) */
    testerBuild: boolean;
    /** Settings → Plugins' "Check for plugin updates" (PLUGINS-21, 100), read at each tick */
    checksOn: () => boolean;
    /** the saved record of the last check (update-state.ts) */
    record: { read: () => UpdateState; write: (state: UpdateState) => void };
    /** a time of day, for the record */
    now?: () => number;
}

const UPDATE_CHECK_MS = 60 * 60 * 1000;

/** One daily check (PLUGINS-100), the same function for the timer and for Settings → Plugins
 * opening: it asks only when the switch is on and the last check ended over a day ago, and records
 * the outcome. In the tester's build an index plugin is not asked at its link until PLUGINS-102
 * says how its updates go there, and the tester's link plugins are asked as the cog always did. */
export function dailyPluginCheck(deps: UpdateTimerDeps): () => Promise<void> {
    const { installer, testerBuild, checksOn, record, now = wallClockMs } = deps;
    return async () => {
        if (!checksOn()) return;
        const before = record.read();
        if (!listCheckDue(before.lastCheckAt, now())) return;
        const { checked, failure } = await installer.checkForUpdates({
            indexPlugins: !testerBuild,
        });
        /* nothing was asked about: there is no success or failure to say */
        if (checked === 0) return;
        const at = now();
        record.write({
            lastCheckAt: at,
            lastSuccessAt: failure === null ? at : before.lastSuccessAt,
            lastFailure: failure,
        });
    };
}

/** The plugins' update timers (PLUGINS-100): the first check a minute after the start, then a
 * look every hour that asks only when a check is due (a PC switched on at the same time each
 * evening is just under a day from the last one, and is asked the same evening); pending
 * automatic updates every minute. None in the tester's build (UPDATES-17). The switch stops the
 * checks, not the pending updates a plugin's own switch lets install. */
export function schedulePluginUpdates(
    deps: UpdateTimerDeps,
    check: () => Promise<void> = dailyPluginCheck(deps),
): NodeJS.Timeout[] {
    if (deps.testerBuild) return [];
    const { installer } = deps;
    const report = (e: unknown) =>
        console.error(`[plugins] updates: ${e instanceof Error ? e.message : String(e)}`);
    const run = () => {
        /* nothing waits on a timer; a failure is reported by `report` */
        void check().catch(report);
    };
    const applyWaiting = () => {
        /* the same: reported, and the next minute tries again */
        void installer.applyWaitingUpdates().catch(report);
    };
    return [
        setTimeout(run, FIRST_UPDATE_CHECK_MS),
        setInterval(run, UPDATE_CHECK_MS),
        setInterval(applyWaiting, WAITING_UPDATES_MS),
    ].map(timer => timer.unref());
}
