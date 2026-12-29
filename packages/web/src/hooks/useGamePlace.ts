import { useCallback, useEffect, useState } from 'react';
import { hashOfGamePlace, hashOfSystemPlace } from '../settings/game-hash.js';
import {
    gamePlaceFromHash,
    placeFromHash,
    systemPlaceFromHash,
} from '../settings/settings-route.js';

/** Where Settings → Games is: a game's page, a system's games, or the list (both null). */
export interface GamesPlace {
    game: string | null;
    system: string | null;
}

/** Where to go: a game, a system (a plugin's id), or the list with null. */
export type GamesTarget = { game: string } | { system: string } | null;

/** The place, and whether the address is off Games altogether (another page, as a game's
 * Permissions): `place` then reads as the list only because nothing names a game. */
interface Seen {
    place: GamesPlace;
    away: boolean;
}

export const seenOfHash = (hash: string): Seen => ({
    place: { game: gamePlaceFromHash(hash), system: systemPlaceFromHash(hash) },
    away: placeFromHash(hash) !== 'games',
});

const hashOfTarget = (to: GamesTarget): string => {
    if (to === null) return hashOfGamePlace(null);
    return 'game' in to ? hashOfGamePlace(to.game) : hashOfSystemPlace(to.system);
};

/**
 * Which game's page, or which system's games, Settings → Games is at, kept in the address bar's `#`
 * like the page itself (SETTINGS-374, 441): Back, a reload and a link return to it. Read from the
 * address and nothing else, so the page and its breadcrumbs always agree.
 */
export function useGamePlace() {
    const [seen, setSeen] = useState<Seen>(() => seenOfHash(window.location.hash));
    useEffect(() => {
        const onHash = () => setSeen(seenOfHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    /** Goes to a game's page, a system's games, or back to the list with null: a history step, or
     * in place of the address with `replace` (SETTINGS-379). */
    const go = useCallback((next: GamesTarget, how: 'step' | 'replace' = 'step') => {
        const hash = hashOfTarget(next);
        setSeen(seenOfHash(hash));
        if (how === 'replace') window.location.replace(hash);
        else window.location.hash = hash;
    }, []);
    return { place: seen.place, away: seen.away, go };
}
