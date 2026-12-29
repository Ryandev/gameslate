import { useState } from 'react';
import type { PluginView, StorageResponse } from '@gameslate/sdk';
import { useStorage } from '../hooks/useStorage.js';
import { PLUGIN_GONE } from '../settings/delete-maps-words.js';
import { storageRows } from '../settings/storage-view.js';
import { MapsDeletePopup } from './MapsDeletePopup.js';
import { SettingsButton } from './SettingsButton.js';
import { formatBytes } from './UninstallSection.js';

/* Settings → Storage (docs/specs/settings.md, SETTINGS-410 to 414): the disk space GameSlate
 * uses on the PC, and each game's built maps from largest to smallest. A row whose plugin isn't
 * installed offers Delete (SETTINGS-698). */

export const NO_PLUGIN = "Its plugin isn't installed or is hidden";
/* While the plugin list hasn't arrived (or failed), nothing is known about a game's plugin. */
export const NO_TITLE_YET = 'Title unavailable';

export function StorageBody(props: {
    data: StorageResponse | null;
    error: string | null;
    /** null until the PC's plugin list is known */
    plugins: readonly Pick<PluginView, 'games'>[] | null;
    /** given only to a device that may change settings: asks to delete a leftover's maps */
    onDelete?: (gameId: string) => void;
}) {
    const { data, error } = props;
    if (data === null)
        return error === null ? null : <p className="settings-plate update-warning">{error}</p>;
    const rows = storageRows(data.maps, props.plugins);
    return (
        <div className="storage-page">
            {error !== null && (
                <p className="settings-plate update-warning" role="alert">
                    {error} The sizes below are from before.
                </p>
            )}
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
                                {props.onDelete !== undefined &&
                                    row.title === null &&
                                    props.plugins !== null && (
                                        <SettingsButton
                                            kind="danger"
                                            onClick={() => props.onDelete?.(row.gameId)}
                                        >
                                            Delete
                                        </SettingsButton>
                                    )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

/** The page: asks the PC when it opens, and again after a delete. */
export function StoragePage(props: {
    plugins: readonly Pick<PluginView, 'games'>[] | null;
    /** whether this device may change settings (SETTINGS-698) */
    mayChange?: boolean;
}) {
    const { data, error, reload } = useStorage();
    const [deleting, setDeleting] = useState<string | null>(null);
    return (
        <>
            <StorageBody
                data={data}
                error={error}
                plugins={props.plugins}
                onDelete={props.mayChange === true ? setDeleting : undefined}
            />
            {deleting !== null && (
                <MapsDeletePopup
                    gameId={deleting}
                    title="Delete these maps?"
                    cannotRebuild={PLUGIN_GONE}
                    onClose={() => setDeleting(null)}
                    onDeleted={reload}
                />
            )}
        </>
    );
}
