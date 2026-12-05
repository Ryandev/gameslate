import { useEffect, useState } from 'react';
import { NavGraphSchema } from '@gameslate/sdk';
import { NavMap } from '../nav/navMap.js';

/**
 * The navigation graph for a map floor, when the extractor wrote one (local-assets
 * navs/<layerId>.json): routes then follow walkable ground instead of straight lines.
 */
export function useNavMap(
    gameId: string | null | undefined,
    layerId: string,
    available: boolean,
    assetRev: string,
): NavMap | null {
    const [loaded, setLoaded] = useState<{ key: string; nav: NavMap | null } | null>(null);
    const key = `${gameId ?? ''}:${layerId}:${assetRev}`;
    useEffect(() => {
        if (!gameId || !available) return;
        let cancelled = false;
        const q = assetRev ? `?r=${assetRev}` : '';
        void fetch(`/local-assets/${gameId}/navs/${layerId}.json${q}`)
            .then(r => (r.ok ? r.json() : null))
            .then((raw: unknown) => {
                const parsed = NavGraphSchema.safeParse(raw);
                /* a bad file means no routing for this floor (straight lines), not a crash */
                if (!cancelled)
                    setLoaded({ key, nav: parsed.success ? new NavMap(parsed.data) : null });
            })
            .catch(() => {
                if (!cancelled) setLoaded({ key, nav: null });
            });
        return () => {
            cancelled = true;
        };
    }, [gameId, layerId, available, assetRev, key]);
    return available && loaded?.key === key ? loaded.nav : null;
}
