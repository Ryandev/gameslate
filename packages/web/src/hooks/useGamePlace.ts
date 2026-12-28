import { useCallback, useEffect, useState } from 'react';
import { hashOfGamePlace } from '../settings/game-hash.js';
import { gamePlaceFromHash } from '../settings/settings-route.js';

/**
 * Which game's page Settings → Games is at, kept in the address bar's `#` like the page itself
 * (SETTINGS-374): Back, a reload and a link return to it. Read from the address and nothing else,
 * so the page and its breadcrumbs always agree.
 */
export function useGamePlace() {
    const [place, setPlace] = useState<string | null>(() =>
        gamePlaceFromHash(window.location.hash),
    );
    useEffect(() => {
        const onHash = () => setPlace(gamePlaceFromHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    /** Goes to a game's page, or back to the list with null: a history step, or in place of the
     * address with `replace` (SETTINGS-379). */
    const go = useCallback((next: string | null, how: 'step' | 'replace' = 'step') => {
        setPlace(next);
        if (how === 'replace') window.location.replace(hashOfGamePlace(next));
        else window.location.hash = hashOfGamePlace(next);
    }, []);
    return { place, go };
}
