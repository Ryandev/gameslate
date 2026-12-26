import { useCallback, useEffect } from 'react';
import { hashOfPlace, isSettingsHash, type SettingsPageId } from '../settings/settings-route.js';

/**
 * What the shell does with the address bar for Settings (SETTINGS-158); the place inside Settings
 * is useSettingsPlace's. Returns `openSettings`.
 */
export function useSettingsAddress(shown: boolean, setShown: (shown: boolean) => void) {
    /* Back or Forward: a Settings address opens Settings (at its page: SettingsPage reads the
     * address); an empty one is Back out of Settings, so it closes. Any other hash (a `#pair=`
     * link) is not ours: Settings stays as it is and the hash is left for its own reader. */
    useEffect(() => {
        const onHash = () => {
            const hash = window.location.hash;
            if (isSettingsHash(hash)) setShown(true);
            else if (hash === '') setShown(false);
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
