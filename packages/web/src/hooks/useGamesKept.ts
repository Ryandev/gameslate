import { useEffect, useRef } from 'react';
import type { SettingsPlace } from '../settings/settings-route.js';

/** What the Games pages remember between visits (SETTINGS-486, 487, 675). */
export interface GamesKept {
    /** per view: the scroll position and the row opened from it */
    places: Map<string, { scrollTop: number; opened: string }>;
    /** what was typed in "Find a game" */
    query: string;
}

/**
 * The Games pages' kept place, held where it survives their unmounting: opening a game's
 * Permissions page leaves Games, and Back must find the list as it was (SETTINGS-675). It is let go
 * once the player is on a page that is neither Games nor Permissions.
 */
export function useGamesKept(place: SettingsPlace): GamesKept {
    const kept = useRef<GamesKept>({ places: new Map(), query: '' });
    useEffect(() => {
        if (place === 'games' || place === 'permissions') return;
        kept.current.places.clear();
        kept.current.query = '';
    }, [place]);
    return kept.current;
}
