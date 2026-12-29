import type { AppModel } from '../hooks/useAppModel.js';

/*
 * MAP-101: the one line Inventory, Ref and the Map's no-map message share when the game's maps
 * and pictures were built by older asset code than the installed plugin's. The Map itself says it
 * in its own words (MAP-17), so it draws no second line.
 */

/** The line, or nothing when the build is current, none was built or no plugin can rebuild. */
export function RebuildNotice({
    pluginId,
    gameId,
    onOpen,
}: {
    /** the plugin whose newer code the maps lack (`mapsOlderBy`): none, no line */
    pluginId: string | null;
    gameId: string | null;
    /** opens the game's own page in Settings, where its build button is (SETTINGS-374) */
    onOpen: (gameId: string) => void;
}) {
    if (!pluginId || !gameId) return null;
    return (
        <p className="plugin-job-note" role="status">
            This game&apos;s maps and pictures were built with an older version.{' '}
            <button type="button" className="text-link-btn" onClick={() => onOpen(gameId)}>
                Rebuild in the cog (⚙)
            </button>
        </p>
    );
}

/** The line for the game shown, as the panels place it. */
export function rebuildNoticeFor(m: Pick<AppModel, 'mapsOlderBy' | 'gameId' | 'shell'>) {
    return <RebuildNotice pluginId={m.mapsOlderBy} gameId={m.gameId} onOpen={m.shell.openGame} />;
}
