import { useCallback, useEffect, useState } from 'react';
import { hashOfPluginPlace } from '../settings/plugin-hash.js';
import { pluginPlaceFromHash, type PluginPlace } from '../settings/settings-route.js';

/**
 * Which plugin's page Settings → Plugins is at, kept in the address bar's `#` like the page
 * itself (SETTINGS-313): Back, a reload and a link return to it. Read from the address and from
 * nothing else, so two readers (the page and its breadcrumbs) always agree.
 */
export function usePluginPlace() {
    const [place, setPlace] = useState<PluginPlace | null>(() =>
        pluginPlaceFromHash(window.location.hash),
    );
    useEffect(() => {
        const onHash = () => setPlace(pluginPlaceFromHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    /** Goes to a plugin's page, or back to the list with null: a history step, unless it is to
     * `replace` the address of a page the PC no longer lists (SETTINGS-325). */
    const go = useCallback((next: PluginPlace | null, how: 'step' | 'replace' = 'step') => {
        setPlace(next);
        if (how === 'replace') window.location.replace(hashOfPluginPlace(next));
        else window.location.hash = hashOfPluginPlace(next);
    }, []);
    return { place, go };
}
