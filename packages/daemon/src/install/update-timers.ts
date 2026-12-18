import type { PluginInstaller } from './installer.js';

/* plugins added by URL: their manifests are re-read this often */
const UPDATE_CHECK_MS = 60 * 60 * 1000;
const FIRST_UPDATE_CHECK_MS = 60 * 1000;
const WAITING_UPDATES_MS = 60 * 1000;

/** The plugins' update checks: soon after start, then hourly; pending automatic updates every
 * minute. None in the tester's build, which updates only through the core's signed releases
 * (docs/specs/updates.md, UPDATES-17). */
export function schedulePluginUpdates(
    installer: Pick<PluginInstaller, 'checkForUpdates' | 'applyWaitingUpdates'>,
    testerBuild: boolean,
): NodeJS.Timeout[] {
    if (testerBuild) return [];
    const report = (e: unknown) =>
        console.error(`[plugins] updates: ${e instanceof Error ? e.message : String(e)}`);
    const check = () => void installer.checkForUpdates().catch(report);
    return [
        setTimeout(check, FIRST_UPDATE_CHECK_MS),
        setInterval(check, UPDATE_CHECK_MS),
        setInterval(() => void installer.applyWaitingUpdates().catch(report), WAITING_UPDATES_MS),
    ].map(t => t.unref());
}
