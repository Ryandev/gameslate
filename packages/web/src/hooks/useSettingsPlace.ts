import { useCallback, useEffect, useState } from 'react';
import {
    hashOfPlace,
    isCanonicalHash,
    isSettingsHash,
    placeFromHash,
    settingsChangeOf,
    type SettingsPlace,
} from '../settings/settings-route.js';

/**
 * Where Settings is, kept in the address bar's `#` so Back, a reload and a link all return to
 * it (SETTINGS-158). Going to a place adds a history step. The hash is read here and written
 * here, never taken off here: the shell takes it off when Settings is left (a cleanup would run
 * too under StrictMode's trial unmount, and lose a page a link opened).
 */
export function useSettingsPlace(initial: SettingsPlace) {
    const [place, setPlace] = useState<SettingsPlace>(
        () => placeFromHash(window.location.hash) ?? initial,
    );
    useEffect(() => {
        /* Back or Forward: the address says where Settings is (the shell closes Settings when it goes
         * to none) */
        const onHash = (ev: HashChangeEvent) => {
            /* the address as it is now: an event can arrive after a later change */
            if (settingsChangeOf(ev) === 'other') return;
            const next = placeFromHash(window.location.hash);
            setPlace(next);
            /* an address that names no page (the old #settings/screen) is put right, in place */
            if (
                isSettingsHash(window.location.hash) &&
                !isCanonicalHash(window.location.hash, next)
            ) {
                history.replaceState(
                    null,
                    '',
                    window.location.pathname + window.location.search + hashOfPlace(next),
                );
            }
            /* any other (a pairing link) is not Settings' to read: the page stays where it is */
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    const go = useCallback((next: SettingsPlace) => {
        setPlace(next);
        window.location.hash = hashOfPlace(next);
    }, []);
    /** Corrects the place in the address without a history step: a page that isn't there. */
    const correct = useCallback((next: SettingsPlace) => {
        setPlace(next);
        history.replaceState(
            null,
            '',
            window.location.pathname + window.location.search + hashOfPlace(next),
        );
    }, []);
    return { place, go, correct };
}
