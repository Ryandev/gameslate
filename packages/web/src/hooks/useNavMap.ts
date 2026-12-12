import { useEffect, useState } from 'react';
import { NavGraphSchema, type NavGraph } from '@gameslate/sdk';
import { NavMap } from '../nav/navMap.js';

/** A place's walk graphs, and what the player should hear when they can't be used. */
export interface NavLoad {
    /** routing over every floor's graph, joined by their stairs and doors; null routes straight */
    nav: NavMap | null;
    problem: string | null;
}

const NONE: NavLoad = { nav: null, problem: null };

/** What the player hears of walk graphs that don't fit together or can't be read (MAP-14). */
export const navProblem = (detail: string) =>
    `Walking routes are off on this map: ${detail}. Rebuild the maps in the cog (⚙).`;

async function fetchGraph(url: string, layerId: string): Promise<NavGraph> {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`floor "${layerId}"'s walk graph couldn't be loaded (${r.status})`);
    const parsed = NavGraphSchema.safeParse(await r.json().catch(() => undefined));
    if (!parsed.success) throw new Error(`floor "${layerId}"'s walk graph can't be read`);
    return parsed.data;
}

/* Every floor's graph or none: a floor left out would cut the stairs that lead to it. */
async function loadNavMap(gameId: string, layerIds: readonly string[], q: string): Promise<NavMap> {
    const graphs = await Promise.all(
        layerIds.map(id => fetchGraph(`/local-assets/${gameId}/navs/${id}.json${q}`, id)),
    );
    return new NavMap(Object.fromEntries(layerIds.map((id, i) => [id, graphs[i]])));
}

/**
 * The walk graphs for a place's floors, when the extractor wrote them (local-assets
 * navs/<layerId>.json): routes then follow walkable ground, up and down floors, instead of
 * straight lines.
 */
export function useNavMap(
    gameId: string | null | undefined,
    /** the place's floors that have a walk graph (memoised: a new array reloads them) */
    layerIds: readonly string[],
    assetRev: string,
): NavLoad {
    const [loaded, setLoaded] = useState<{ key: string; load: NavLoad } | null>(null);
    const key = `${gameId ?? ''}:${layerIds.join(',')}:${assetRev}`;
    useEffect(() => {
        if (!gameId || layerIds.length === 0) return;
        let cancelled = false;
        const q = assetRev ? `?r=${assetRev}` : '';
        void loadNavMap(gameId, layerIds, q).then(
            nav => !cancelled && setLoaded({ key, load: { nav, problem: null } }),
            (e: unknown) => {
                if (cancelled) return;
                console.error('walk graphs unusable', e);
                const detail = e instanceof Error ? e.message : String(e);
                setLoaded({ key, load: { nav: null, problem: navProblem(detail) } });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [gameId, layerIds, assetRev, key]);
    return layerIds.length > 0 && loaded?.key === key ? loaded.load : NONE;
}
