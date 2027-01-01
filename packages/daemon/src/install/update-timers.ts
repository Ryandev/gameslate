import { wallClockMs } from '@mabelguide/sources';
import { listCheckDue, LIST_CHECK_EVERY_MS } from '../plugin-list/check-due.js';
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

/** The plugins' update checks (PLUGINS-100): a minute after the start, then every 24 hours, for
 * every plugin added by link or from the index; pending automatic updates every minute. The check
 * at the start waits when the last one ended less than a day ago, so restarts don't ask again.
 * None in the tester's build (UPDATES-17). The switch stops the checks, not the pending updates
 * a plugin's own switch lets install. */
export function schedulePluginUpdates(deps: UpdateTimerDeps): NodeJS.Timeout[] {
    const { installer, testerBuild, checksOn, record, now = wallClockMs } = deps;
    if (testerBuild) return [];
    const report = (e: unknown) =>
        console.error(`[plugins] updates: ${e instanceof Error ? e.message : String(e)}`);
    const check = async (onlyWhenDue: boolean) => {
        if (!checksOn()) return;
        const before = record.read();
        if (onlyWhenDue && !listCheckDue(before.lastCheckAt, now())) return;
        const { checked, failure } = await installer.checkForUpdates();
        /* nothing was asked about: there is no success or failure to say */
        if (checked === 0) return;
        const at = now();
        record.write({
            lastCheckAt: at,
            lastSuccessAt: failure === null ? at : before.lastSuccessAt,
            lastFailure: failure,
        });
    };
    const run = (onlyWhenDue: boolean) => () => {
        /* nothing waits on a timer; a failure is reported by `report` */
        void check(onlyWhenDue).catch(report);
    };
    const applyWaiting = () => {
        /* the same: reported, and the next minute tries again */
        void installer.applyWaitingUpdates().catch(report);
    };
    return [
        setTimeout(run(true), FIRST_UPDATE_CHECK_MS),
        setInterval(run(false), LIST_CHECK_EVERY_MS),
        setInterval(applyWaiting, WAITING_UPDATES_MS),
    ].map(t => t.unref());
}
