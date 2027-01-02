import { useState } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { IconClose } from '../icons.js';
import { rebuildDismissedKey } from '../settings/appConfig.js';

/** Whether the player dismissed the strip for this game at this plugin version, on this device. */
export function rebuildDismissed(gameId: string, version: string, store: Storage): boolean {
    try {
        return store.getItem(rebuildDismissedKey(gameId)) === version;
    } catch {
        /* Recovered: storage is unreadable (private mode), so the strip shows until dismissed. */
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
 * (MAP-17, MAP-101), said in a strip in the page flow, among the shell's banners, on every tab, in the core's own words: the
 * game's title as the pack declares it, never a version or other plugin text. It never builds;
 * Rebuild opens the game's page in Settings, where its build button is (MAP-80).
 */
export function RebuildStrip({
    gameId,
    title,
    version,
    mayChange,
    onOpen,
    hidden = false,
    store = localStorage,
}: {
    gameId: string;
    /** the game's title as its pack declares it, or null */
    title: string | null;
    /** that plugin's installed version: a dismissal holds for it alone (SHELL-55) */
    version: string;
    /** whether this page may change plugins (PAIRING-17) */
    mayChange: boolean;
    /** opens the game's own page in Settings, where its build button is (SETTINGS-374) */
    onOpen: (gameId: string) => void;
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
        <div className="unsupported-game rebuild-strip" role="status">
            <p>
                {title ?? 'This game'} has an update.{' '}
                {mayChange
                    ? "Rebuild its maps to see what's new."
                    : "Its maps need rebuilding to see what's new: the primary device can do it."}
            </p>
            <div className="rebuild-strip-actions">
                {mayChange && (
                    <button
                        type="button"
                        className="text-link-btn rebuild-strip-btn"
                        onClick={() => onOpen(gameId)}
                    >
                        Rebuild
                    </button>
                )}
                <button
                    type="button"
                    className="host-switch-close rebuild-strip-btn"
                    aria-label="Dismiss"
                    onClick={dismiss}
                >
                    <IconClose size={18} />
                </button>
            </div>
        </div>
    );
}

/** The strip over the app's model: nothing when the maps are current, none were built or the
 * plugin has no code to rebuild with (`mapsOlderBy` is null). */
export function RebuildStripSlot({
    m,
    mayChange,
}: {
    m: Pick<AppModel, 'gameId' | 'pack' | 'mapsOlderBy' | 'mapsOlderVersion' | 'shell'>;
    mayChange: boolean;
}) {
    if (!m.gameId || !m.mapsOlderBy || !m.mapsOlderVersion) return null;
    return (
        <RebuildStrip
            gameId={m.gameId}
            title={m.pack?.title ?? null}
            version={m.mapsOlderVersion}
            mayChange={mayChange}
            onOpen={m.shell.openGame}
            hidden={m.shell.showGlobalSettings}
        />
    );
}
