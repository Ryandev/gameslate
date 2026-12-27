import { useCallback, useEffect, useState } from 'react';
import { gameIdFromHash, hashOfGame, hashOfPlace } from '../settings/settings-route.js';

/**
 * The game Settings → Games shows, kept in the address bar's `#` beside the page's own place
 * (SETTINGS-220): the id as the address holds it, which the page compares with the PC's list and
 * never uses for anything else. Opening one adds a history step; `correct` drops an id that names
 * no game without one.
 */
export function useSettingsGame() {
    const [gameId, setGameId] = useState(() => gameIdFromHash(window.location.hash));
    useEffect(() => {
        /* Back, Forward, a crumb or a link: the address says which game */
        const onHash = () => setGameId(gameIdFromHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    const open = useCallback((id: string) => {
        setGameId(id);
        window.location.hash = hashOfGame(id);
    }, []);
    /** Back to the list, at once: the caller's own address change follows. */
    const close = useCallback(() => setGameId(null), []);
    const correct = useCallback(() => {
        setGameId(null);
        history.replaceState(
            null,
            '',
            window.location.pathname + window.location.search + hashOfPlace('games'),
        );
    }, []);
    return { gameId, open, close, correct };
}
