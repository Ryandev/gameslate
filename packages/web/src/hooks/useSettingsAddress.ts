import { useCallback, useEffect } from 'react';
import {
    hashOfPlace,
    isSettingsHash,
    settingsChangeOf,
    type SettingsPageId,
} from '../settings/settings-route.js';

/**
 * What the shell does with the address bar for Settings (SETTINGS-158); the place inside Settings
 * is useSettingsPlace's. Returns `openSettings`.
 */
export function useSettingsAddress(shown: boolean, setShown: (shown: boolean) => void) {
    /* Back or Forward: a Settings address opens Settings (at its page: SettingsPage reads the
     * address); an empty one is Back out of Settings, so it closes. Any other hash (a `#pair=`
     * link) is not ours: Settings stays as it is and the hash is left for its own reader. */
    useEffect(() => {
        const onHash = (ev: HashChangeEvent) => {
            /* by what the event says, not by what the address is now: another listener (the
             * pairing link's) may have taken its own hash off it already, which is not Back */
            const change = settingsChangeOf(ev);
            if (change === 'opens') setShown(true);
            else if (change === 'leaves' && window.location.hash === '') setShown(false);
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, [setShown]);
    /* leaving Settings takes its address off this entry only: no step is added or removed, and
     * Back then walks the earlier Settings steps. Here, not in the page's cleanup: StrictMode's
     * trial unmount would strip it right after a link opened it. */
    useEffect(() => {
        if (!shown && isSettingsHash(window.location.hash)) {
            history.replaceState(null, '', window.location.pathname + window.location.search);
        }
    }, [shown]);
    /** Opens Settings, at `page` when one is named (from the closed list: no free text). */
    return useCallback(
        (page?: SettingsPageId) => {
            if (page !== undefined) window.location.hash = hashOfPlace(page);
            setShown(true);
        },
        [setShown],
    );
}
