import type { AppModel } from '../hooks/useAppModel.js';

/*
 * MAP-101: the one line Inventory, Ref and the Map's no-map message share when the game's maps
 * and pictures were built by older asset code than the installed plugin's. The Map itself says it
 * in its own words (MAP-17), so it draws no second line.
 */

/** The line, or nothing when the build is current, none was built or no plugin can rebuild. */
export function RebuildNotice({
    pluginId,
    onOpen,
}: {
    /** the plugin whose newer code the maps lack (`mapsOlderBy`) */
    pluginId: string | null;
    /** opens the cog on this plugin's card, where its games' build buttons are */
    onOpen: (pluginId: string) => void;
}) {
    if (!pluginId) return null;
    return (
        <p className="plugin-job-note" role="status">
            This game&apos;s maps and pictures were built with an older version.{' '}
            <button type="button" className="text-link-btn" onClick={() => onOpen(pluginId)}>
                Rebuild in the cog (⚙)
            </button>
        </p>
    );
}

/** The line for the game shown, as the panels place it. */
export function rebuildNoticeFor(m: Pick<AppModel, 'mapsOlderBy' | 'shell'>) {
    return <RebuildNotice pluginId={m.mapsOlderBy} onOpen={m.shell.openPlugin} />;
}
