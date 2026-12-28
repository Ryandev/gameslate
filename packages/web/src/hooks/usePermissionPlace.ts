import { useCallback, useEffect, useState } from 'react';
import { hashOfPermissionGame } from '../settings/permissions-state.js';
import { permissionGameFromHash } from '../settings/settings-route.js';

/**
 * Which game's page Settings → Permissions is at (a game id), kept in the address bar's `#`
 * like the page itself (SETTINGS-392): Back, a reload and a link return to it. Read from the
 * address and nothing else, so the page and its breadcrumbs always agree.
 */
export function usePermissionPlace() {
    const [gameId, setGameId] = useState<string | null>(() =>
        permissionGameFromHash(window.location.hash),
    );
    useEffect(() => {
        const onHash = () => setGameId(permissionGameFromHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    /** Goes to a game's page, or back to the list with null: a history step. */
    const go = useCallback((next: string | null) => {
        setGameId(next);
        window.location.hash = hashOfPermissionGame(next);
    }, []);
    return { gameId, go };
}
