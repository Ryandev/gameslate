import { useState } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { rebuildDismissedKey } from '../settings/appConfig.js';

/** Whether the player dismissed the toast for this game at this plugin version, on this device. */
export function rebuildDismissed(gameId: string, version: string, store: Storage): boolean {
    try {
        return store.getItem(rebuildDismissedKey(gameId)) === version;
    } catch {
        /* Recovered: storage is unreadable (private mode), so the toast shows until dismissed. */
        return false;
    }
}

function rememberDismissed(gameId: string, version: string, store: Storage) {
    try {
        store.setItem(rebuildDismissedKey(gameId), version);
    } catch {
        /* Recovered: storage is full or refused, so it is dismissed for this session through state. */
    }
}

/**
 * SHELL-53: the game shown has maps built by older asset code than its installed plugin's
 * (MAP-17, MAP-101), said in the notification area on every tab, in the core's own words: the
 * game's title as the pack declares it, never a version or other plugin text. It never builds;
 * Rebuild opens the cog on the plugin's card, where the game's build button is (MAP-80).
 */
export function RebuildToast({
    gameId,
    title,
    pluginId,
    version,
    mayChange,
    onOpen,
    hidden = false,
    store = localStorage,
}: {
    gameId: string;
    /** the game's title as its pack declares it, or null */
    title: string | null;
    /** the plugin whose newer code the maps lack (`mapsOlderBy`) */
    pluginId: string;
    /** that plugin's installed version: a dismissal holds for it alone (SHELL-55) */
    version: string;
    /** whether this page may change plugins (PAIRING-17) */
    mayChange: boolean;
    onOpen: (pluginId: string) => void;
    /** Settings is open (SHELL-56): not shown, and not dismissed either */
    hidden?: boolean;
    store?: Storage;
}) {
    const [gone, setGone] = useState<string | null>(null);
    const key = `${gameId}\n${version}`;
    if (hidden || gone === key || rebuildDismissed(gameId, version, store)) return null;
    const dismiss = () => {
        rememberDismissed(gameId, version, store);
        setGone(key);
    };
    return (
        <div className="maps-build-toast rebuild-toast" role="status">
            <p>
                {title ?? 'This game'} has an update.{' '}
                {mayChange
                    ? "Rebuild its maps to see what's new."
                    : "Its maps need rebuilding to see what's new: the main device can do it."}
            </p>
            <div className="rebuild-toast-actions">
                {mayChange && (
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => onOpen(pluginId)}
                    >
                        Rebuild
                    </button>
                )}
                <button
                    type="button"
                    className="host-switch-close"
                    aria-label="Dismiss"
                    onClick={dismiss}
                >
                    ×
                </button>
            </div>
        </div>
    );
}

/** The toast over the app's model: nothing when the maps are current, none were built or the
 * plugin has no code to rebuild with (`mapsOlderBy` is null). */
export function RebuildToastSlot({
    m,
    mayChange,
}: {
    m: Pick<AppModel, 'gameId' | 'pack' | 'mapsOlderBy' | 'mapsOlderVersion' | 'shell'>;
    mayChange: boolean;
}) {
    if (!m.gameId || !m.mapsOlderBy || !m.mapsOlderVersion) return null;
    return (
        <RebuildToast
            gameId={m.gameId}
            title={m.pack?.title ?? null}
            pluginId={m.mapsOlderBy}
            version={m.mapsOlderVersion}
            mayChange={mayChange}
            onOpen={m.shell.openPlugin}
            hidden={m.shell.showGlobalSettings}
        />
    );
}
