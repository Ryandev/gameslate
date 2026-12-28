import { useEffect, useRef } from 'react';
import { hashOfPlace, hashOfUrl, PERMISSIONS_PREFIX } from '../settings/settings-route.js';
import type { SettingsPlace } from '../settings/settings-route.js';

/** What the Games pages remember between visits (SETTINGS-486, 487, 675). */
export interface GamesKept {
    /** per view: the scroll position and the row opened from it */
    places: Map<string, { scrollTop: number; opened: string }>;
    /** what was typed in "Find a game" */
    query: string;
}

const forget = (kept: GamesKept) => {
    kept.places.clear();
    kept.query = '';
};

const isPermissionsAddress = (hash: string) =>
    hash === hashOfPlace('permissions') || hash.startsWith(PERMISSIONS_PREFIX);

/**
 * The Games pages' kept place, held where it survives their unmounting: opening a game's
 * Permissions page leaves Games, and Back must find the list as it was (SETTINGS-682). It is let go
 * once the player is on a page that is neither Games nor Permissions, and when the Games list is
 * reached straight from a Permissions page (a crumb or a link): Back goes through the game's own
 * page first.
 */
export function useGamesKept(place: SettingsPlace): GamesKept {
    const kept = useRef<GamesKept>({ places: new Map(), query: '' });
    useEffect(() => {
        if (place === 'games' || place === 'permissions') return;
        forget(kept.current);
    }, [place]);
    useEffect(() => {
        /* capturing, so it runs before the page's own listener shows the list and reads what is kept */
        const onChange = (ev: HashChangeEvent) => {
            if (
                isPermissionsAddress(hashOfUrl(ev.oldURL)) &&
                hashOfUrl(ev.newURL) === hashOfPlace('games')
            ) {
                forget(kept.current);
            }
        };
        window.addEventListener('hashchange', onChange, true);
        return () => window.removeEventListener('hashchange', onChange, true);
    }, []);
    return kept.current;
}
