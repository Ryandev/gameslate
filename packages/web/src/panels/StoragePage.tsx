import type { PluginView, StorageResponse } from '@gameslate/sdk';
import { useStorage } from '../hooks/useStorage.js';
import { storageRows } from '../settings/storage-view.js';
import { formatBytes } from './UninstallSection.js';

/* Settings → Storage (docs/specs/settings.md, SETTINGS-410 to 414): the disk space GameSlate
 * uses on the PC, and each game's built maps from largest to smallest. */

export const NO_PLUGIN = "Its plugin isn't installed or is hidden";
/* While the plugin list hasn't arrived (or failed), nothing is known about a game's plugin. */
export const NO_TITLE_YET = 'Title unavailable';

export function StorageBody(props: {
    data: StorageResponse | null;
    error: string | null;
    /** null until the PC's plugin list is known */
    plugins: readonly Pick<PluginView, 'games'>[] | null;
}) {
    const { data, error } = props;
    if (data === null)
        return error === null ? null : <p className="settings-plate update-warning">{error}</p>;
    const rows = storageRows(data.maps, props.plugins);
    return (
        <div className="storage-page">
            <p className="storage-total">
                GameSlate uses {formatBytes(data.totalBytes)} on your PC. Your own games aren’t
                counted.
            </p>
            <section aria-labelledby="storage-maps-title" className="settings-group">
                <h3 className="settings-group-title" id="storage-maps-title">
                    Built maps by game
                </h3>
                {rows.length === 0 ? (
                    <p className="settings-plate">No maps are built.</p>
                ) : (
                    <ul className="settings-list storage-list">
                        {rows.map(row => (
                            <li key={row.gameId} className="storage-row">
                                <span className="storage-name">
                                    {row.title ??
                                        (props.plugins === null ? NO_TITLE_YET : NO_PLUGIN)}
                                </span>
                                <span className="storage-size">{formatBytes(row.bytes)}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

/** The page: asks the PC when it opens. */
export function StoragePage(props: { plugins: readonly Pick<PluginView, 'games'>[] | null }) {
    const { data, error } = useStorage();
    return <StorageBody data={data} error={error} plugins={props.plugins} />;
}
