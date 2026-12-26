import { useCallback, useEffect, useState } from 'react';
import {
    hashOfPlace,
    isSettingsHash,
    placeFromHash,
    type SettingsPlace,
} from '../settings/settings-route.js';

/**
 * Where Settings is, kept in the address bar's `#` so Back, a reload and a link all return to
 * it (SETTINGS-150). Going to a place adds a history step; leaving Settings takes its hash off
 * the address, so the next open starts at the home list.
 */
export function useSettingsPlace(initial: SettingsPlace) {
    const [place, setPlace] = useState<SettingsPlace>(() => {
        const fromHash = placeFromHash(window.location.hash);
        return fromHash ?? initial;
    });
    useEffect(() => {
        const onHash = () => setPlace(placeFromHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => {
            window.removeEventListener('hashchange', onHash);
            if (isSettingsHash(window.location.hash)) {
                history.replaceState(null, '', window.location.pathname + window.location.search);
            }
        };
    }, []);
    const go = useCallback((next: SettingsPlace) => {
        setPlace(next);
        window.location.hash = hashOfPlace(next);
    }, []);
    return { place, go };
}
